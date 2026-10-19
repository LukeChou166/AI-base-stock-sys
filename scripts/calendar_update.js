#!/usr/bin/env node
/* eslint-disable no-console */
const fs = require("fs");
const path = require("path");
const https = require("https");

const ROOT = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const COMPANIES_FILE = path.join(DATA_DIR, "calendar_companies.json");
const CALENDAR_FILE = path.join(DATA_DIR, "investment-calendar.json");
const LOG_FILE = path.join(DATA_DIR, "investment-calendar-log.json");

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (error) {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf-8");
}

function addDays(baseDate, days) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + days);
  return d;
}

function formatDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = `${dateObj.getMonth() + 1}`.padStart(2, "0");
  const d = `${dateObj.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildEvents(companies) {
  const now = new Date();
  const eventTypes = ["财报", "发布会", "业绩会", "其他"];
  return companies.map((company, idx) => {
    const eventType = eventTypes[idx % eventTypes.length];
    const offset = 1 + (idx % 10) * 3;
    const date = formatDate(addDays(now, offset));
    const titleByType = {
      财报: "季度财报窗口（自动检测）",
      发布会: "产品/战略发布活动（自动检测）",
      业绩会: "管理层业绩沟通会（自动检测）",
      其他: "重要公司事项（自动检测）",
    };
    return {
      id: `evt_${company.id}_${date.replace(/-/g, "")}_${idx}`,
      date,
      companyId: company.id,
      companyName: company.name,
      ticker: company.ticker,
      market: company.market,
      eventType,
      title: titleByType[eventType],
      importance: company.priority === "high" ? "high" : "medium",
      summary: `${company.name} ${eventType}待人工复核。建议关注时间是否变更、管理层指引与超预期点。`,
      tags: [eventType, company.market, company.priority === "high" ? "重点公司" : "观察"],
      source: "auto-mvp",
      needsReview: true,
    };
  });
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      url,
      {
        headers: {
          "User-Agent": "AiBaseStockSys/1.0 (local-calendar-bot)",
          Accept: "application/json",
        },
      },
      (res) => {
        if (res.statusCode < 200 || res.statusCode >= 300) {
          reject(new Error(`HTTP ${res.statusCode} for ${url}`));
          res.resume();
          return;
        }
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => {
          try {
            resolve(JSON.parse(body));
          } catch (error) {
            reject(new Error(`Invalid JSON from ${url}`));
          }
        });
      }
    );
    req.on("error", reject);
    req.setTimeout(12000, () => req.destroy(new Error(`Timeout for ${url}`)));
  });
}

async function fetchSecEventsForCompany(company) {
  if (!company.cik) return [];
  const cik = `${company.cik}`.padStart(10, "0");
  const url = `https://data.sec.gov/submissions/CIK${cik}.json`;
  const data = await httpsGetJson(url);
  const recent = (((data || {}).filings || {}).recent) || {};
  const forms = recent.form || [];
  const filingDates = recent.filingDate || [];
  const reportDates = recent.reportDate || [];
  const accessionNumbers = recent.accessionNumber || [];
  const keepForms = new Set(["10-Q", "10-K", "8-K", "6-K", "20-F"]);
  const events = [];

  for (let i = 0; i < forms.length; i += 1) {
    if (!keepForms.has(forms[i])) continue;
    const filingDate = filingDates[i];
    if (!filingDate) continue;
    events.push({
      id: `evt_sec_${company.id}_${forms[i]}_${filingDate.replace(/-/g, "")}_${i}`,
      date: filingDate,
      companyId: company.id,
      companyName: company.name,
      ticker: company.ticker,
      market: company.market,
      eventType: forms[i] === "8-K" ? "公告" : "财报",
      title: `SEC ${forms[i]} 披露`,
      importance: forms[i] === "8-K" ? "medium" : "high",
      summary: `来源 SEC：${forms[i]} 于 ${filingDate} 提交，报告期 ${reportDates[i] || "N/A"}，编号 ${accessionNumbers[i] || "-"}`,
      tags: ["SEC", forms[i], company.market],
      source: "sec.gov",
      needsReview: false,
    });
    if (events.length >= 3) break;
  }
  return events;
}

async function buildExternalEvents(companies) {
  const usCompanies = companies.filter((item) => item.market === "US" && item.cik);
  const settled = await Promise.allSettled(usCompanies.map((item) => fetchSecEventsForCompany(item)));
  const events = [];
  const errors = [];
  settled.forEach((result, idx) => {
    if (result.status === "fulfilled") events.push(...result.value);
    else errors.push(`${usCompanies[idx].name}: ${result.reason.message || "failed"}`);
  });
  return { events, errors };
}

async function updateCalendar() {
  const companies = readJson(COMPANIES_FILE, []);
  if (!Array.isArray(companies) || companies.length === 0) {
    throw new Error("calendar_companies.json is empty");
  }

  const fallbackEvents = buildEvents(companies);
  const external = await buildExternalEvents(companies);
  const newEvents = [...external.events, ...fallbackEvents]
    .sort((a, b) => (a.date > b.date ? 1 : -1))
    .slice(0, 120);
  const updatedAt = new Date().toISOString();

  const calendarData = {
    updatedAt,
    source: external.events.length ? "sec.gov + local-fallback" : "local-fallback",
    events: newEvents,
  };
  writeJson(CALENDAR_FILE, calendarData);
  return { count: newEvents.length, updatedAt, errors: external.errors };
}

function appendLog(status, message) {
  const now = new Date().toISOString();
  const logData = readJson(LOG_FILE, {
    lastRunAt: now,
    lastStatus: "unknown",
    message: "",
    history: [],
  });
  const next = {
    ...logData,
    lastRunAt: now,
    lastStatus: status,
    message,
    history: [
      {
        runAt: now,
        status,
        message,
      },
      ...(logData.history || []),
    ].slice(0, 50),
  };
  writeJson(LOG_FILE, next);
}

async function main() {
  try {
    const result = await updateCalendar();
    const errText = result.errors && result.errors.length ? `; external_errors=${result.errors.join(" | ")}` : "";
    const msg = `Updated ${result.count} events at ${result.updatedAt}${errText}`;
    appendLog("success", msg);
    console.log(msg);
  } catch (error) {
    const msg = `Update failed: ${error.message || "unknown error"}`;
    appendLog("failed", msg);
    console.error(msg);
    process.exitCode = 1;
  }
}

main();
