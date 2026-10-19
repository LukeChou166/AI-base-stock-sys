const segmentTitle = document.getElementById("segmentTitle");
const segmentDesc = document.getElementById("segmentDesc");
const segmentIntro = document.getElementById("segmentIntro");
const companyQuote = document.getElementById("companyQuote");
const companyProfile = document.getElementById("companyProfile");
const financialHistory = document.getElementById("financialHistory");
const financialTrendChart = document.getElementById("financialTrendChart");
const segmentCompanies = document.getElementById("segmentCompanies");
let currentCompanies = [];
let companyDetailsMap = {};
let companyFinancialHistoryMap = {};
let trendChartInstance = null;
let activeFinancialCompanyId = null;

function getSegmentParam() {
  const params = new URLSearchParams(window.location.search);
  return params.get("segment") || "";
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}`);
  }
  return response.json();
}

function getSegmentDisplay(segment) {
  if (segment === "EDA_IP") return "EDA/IP";
  return segment;
}

function renderCompanyCard(company) {
  const tags = Array.isArray(company.tags) ? company.tags.join(" / ") : "";
  return `
    <article class="company-card" data-company-id="${company.id}">
      <div class="company-head">
        <strong>${company.label}</strong>
        <span class="${company.leader ? "badge leader" : "badge"}">${company.leader ? "龙头" : "公司"}</span>
      </div>
      <div>交易代码：${company.ticker || "-"}</div>
      <div>市场：${company.market || "-"}</div>
      <div>标签：${tags || "-"}</div>
    </article>
  `;
}

function buildTencentSymbol(company) {
  const ticker = (company.ticker || "").toUpperCase();
  const market = (company.market || "").toUpperCase();
  if (!ticker) return "";

  if (ticker.endsWith(".SH")) return `sh${ticker.slice(0, 6)}`;
  if (ticker.endsWith(".SZ")) return `sz${ticker.slice(0, 6)}`;
  if (ticker.endsWith(".HK")) return `hk${ticker.slice(0, -3).padStart(5, "0")}`;

  if (market === "US") return `us${ticker}`;
  if (market === "CN" && /^\d{6}$/.test(ticker)) return `sh${ticker}`;
  if (market === "HK" && /^\d{1,5}$/.test(ticker)) return `hk${ticker.padStart(5, "0")}`;

  return "";
}

function renderQuoteLoading(company) {
  companyQuote.classList.remove("empty");
  companyQuote.innerHTML = `<strong>${company.label}</strong><div>正在加载股价...</div>`;
}

function renderQuoteError(company, message) {
  companyQuote.classList.remove("empty");
  companyQuote.innerHTML = `<strong>${company.label}</strong><div>${message}</div>`;
}

function renderQuoteData(company, quote) {
  const price = Number(quote.price);
  const change = Number(quote.change);
  const changePct = Number(quote.changePct);
  const currency = quote.currency || "";
  const marketTime = quote.marketTime || "未知";
  const signClass = change >= 0 ? "quote-up" : "quote-down";
  const signedChange = `${change >= 0 ? "+" : ""}${change.toFixed(2)}`;
  const signedPct = `${changePct >= 0 ? "+" : ""}${changePct.toFixed(2)}%`;

  companyQuote.classList.remove("empty");
  companyQuote.innerHTML = `
    <div class="quote-head">
      <strong>${company.label}</strong>
      <span>${company.ticker || "-"}</span>
    </div>
    <div class="quote-price">${Number.isFinite(price) ? price.toFixed(2) : "-" } ${currency}</div>
    <div class="${signClass}">涨跌：${signedChange} (${signedPct})</div>
    <div class="quote-time">行情时间：${marketTime}</div>
  `;
}

function fallbackCompanyProfile(company) {
  const tags = Array.isArray(company.tags) ? company.tags : [];
  return {
    period: "N/A",
    revenueComposition: [
      { name: "核心业务", ratio: 70 },
      { name: "配套业务", ratio: 20 },
      { name: "其他", ratio: 10 },
    ],
    profitComposition: [
      { name: "主业利润", ratio: 75 },
      { name: "其他利润", ratio: 25 },
    ],
    highlights: tags.length > 0 ? tags : ["行业龙头或关键参与者"],
    risks: ["行业景气波动", "价格竞争与库存周期"],
  };
}

function listToHtml(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return "<li>-</li>";
  }
  return items.map((item) => `<li>${item.name}：${item.ratio}%</li>`).join("");
}

function textListToHtml(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return "<li>-</li>";
  }
  return items.map((item) => `<li>${item}</li>`).join("");
}

function renderCompanyProfile(company) {
  const info = companyDetailsMap[company.id] || fallbackCompanyProfile(company);
  companyProfile.classList.remove("empty");
  companyProfile.innerHTML = `
    <div class="quote-head">
      <strong>${company.label}</strong>
      <span>口径：${info.period || "N/A"}</span>
    </div>
    <div class="profile-grid">
      <div>
        <div class="intro-title">营收成分</div>
        <ul>${listToHtml(info.revenueComposition)}</ul>
      </div>
      <div>
        <div class="intro-title">利润成分</div>
        <ul>${listToHtml(info.profitComposition)}</ul>
      </div>
    </div>
    <div class="profile-grid">
      <div>
        <div class="intro-title">业务亮点</div>
        <ul>${textListToHtml(info.highlights)}</ul>
      </div>
      <div>
        <div class="intro-title">主要风险</div>
        <ul>${textListToHtml(info.risks)}</ul>
      </div>
    </div>
  `;
}

function renderTrendChart(financialData, companyLabel) {
  if (!financialTrendChart || typeof Chart === "undefined") return;
  if (trendChartInstance) {
    trendChartInstance.destroy();
  }

  const labels = financialData.years.map((item) => item.year);
  const revenues = financialData.years.map((item) => item.revenue);
  const profits = financialData.years.map((item) => item.netProfit);
  const unit = financialData.currency || "";

  trendChartInstance = new Chart(financialTrendChart, {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: `营收 ${unit}`,
          data: revenues,
          borderColor: "#2563eb",
          backgroundColor: "rgba(37,99,235,0.15)",
          tension: 0.25,
          fill: false,
        },
        {
          label: `净利润 ${unit}`,
          data: profits,
          borderColor: "#d97706",
          backgroundColor: "rgba(217,119,6,0.15)",
          tension: 0.25,
          fill: false,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        title: {
          display: true,
          text: `${companyLabel} 近三年趋势`,
        },
      },
    },
  });
}

function renderFinancialYearDetail(financialData, yearItem, selectedYear) {
  const selectedIndex = financialData.years.findIndex((item) => item.year === selectedYear);
  const prev = selectedIndex > 0 ? financialData.years[selectedIndex - 1] : null;
  const revenueYoY =
    prev && Number(prev.revenue) !== 0
      ? ((Number(yearItem.revenue) - Number(prev.revenue)) / Math.abs(Number(prev.revenue))) * 100
      : null;
  const profitYoY =
    prev && Number(prev.netProfit) !== 0
      ? ((Number(yearItem.netProfit) - Number(prev.netProfit)) / Math.abs(Number(prev.netProfit))) * 100
      : null;
  const revenueDelta =
    prev ? Number(yearItem.revenue) - Number(prev.revenue) : null;
  const profitDelta =
    prev ? Number(yearItem.netProfit) - Number(prev.netProfit) : null;

  const tabs = financialData.years
    .map(
      (item) =>
        `<button class="year-tab ${item.year === selectedYear ? "active" : ""}" data-year="${item.year}">${item.year}</button>`
    )
    .join("");

  const links = (financialData.sources || [])
    .map((url, idx) => `<a href="${url}" target="_blank" rel="noreferrer">来源${idx + 1}</a>`)
    .join(" | ");

  financialHistory.classList.remove("empty");
  financialHistory.innerHTML = `
    <div class="year-tabs">${tabs}</div>
    <div><strong>${selectedYear}</strong> 年</div>
    <div>营收：${yearItem.revenue} ${financialData.currency || ""}</div>
    <div>净利润：${yearItem.netProfit} ${financialData.currency || ""}</div>
    <div>净利率：${((yearItem.netProfit / yearItem.revenue) * 100).toFixed(2)}%</div>
    <div>营收较上年：${
      prev
        ? `${revenueDelta >= 0 ? "+" : ""}${revenueDelta.toFixed(3)} ${financialData.currency || ""} (${revenueYoY >= 0 ? "+" : ""}${revenueYoY.toFixed(2)}%)`
        : "首年数据，无同比基数"
    }</div>
    <div>净利润较上年：${
      prev
        ? `${profitDelta >= 0 ? "+" : ""}${profitDelta.toFixed(3)} ${financialData.currency || ""} (${profitYoY >= 0 ? "+" : ""}${profitYoY.toFixed(2)}%)`
        : "首年数据，无同比基数"
    }</div>
    <div class="source-links">数据来源：${links || "-"}</div>
  `;
}

function renderFinancialHistory(company) {
  const financialData = companyFinancialHistoryMap[company.id];
  if (!financialData || !Array.isArray(financialData.years) || financialData.years.length === 0) {
    financialHistory.classList.remove("empty");
    financialHistory.textContent = "暂未检索到该公司近三年结构化财务数据。";
    if (trendChartInstance) {
      trendChartInstance.destroy();
      trendChartInstance = null;
    }
    return;
  }

  const years = [...financialData.years].sort((a, b) => Number(a.year) - Number(b.year));
  financialData.years = years;
  activeFinancialCompanyId = company.id;
  const latest = years[years.length - 1];
  renderFinancialYearDetail(financialData, latest, latest.year);
  renderTrendChart(financialData, company.label);
}

function bindFinancialYearEvents() {
  financialHistory.addEventListener("click", (event) => {
    const tab = event.target.closest(".year-tab");
    if (!tab || !activeFinancialCompanyId) return;
    const financialData = companyFinancialHistoryMap[activeFinancialCompanyId];
    if (!financialData || !Array.isArray(financialData.years)) return;
    const selectedYear = tab.getAttribute("data-year");
    const yearItem = financialData.years.find((item) => item.year === selectedYear);
    const company = currentCompanies.find((item) => item.id === activeFinancialCompanyId);
    if (!yearItem || !company) return;
    renderFinancialYearDetail(financialData, yearItem, selectedYear);
    renderTrendChart(financialData, company.label);
  });
}

function parseTencentQuote(rawText, company) {
  const match = rawText.match(/="([^"]*)"/);
  if (!match || !match[1]) {
    throw new Error("empty payload");
  }
  const fields = match[1].split("~");
  if (fields.length < 5) {
    throw new Error("invalid payload");
  }
  const name = fields[1] || company.label;
  const price = Number(fields[3]);
  const prevClose = Number(fields[4]);
  if (!Number.isFinite(price) || !Number.isFinite(prevClose) || prevClose === 0) {
    throw new Error("invalid quote values");
  }
  const change = price - prevClose;
  const changePct = (change / prevClose) * 100;
  return {
    name,
    price,
    change,
    changePct,
    currency: "",
    marketTime: new Date().toLocaleString(),
  };
}

async function fetchCompanyQuote(company) {
  const symbol = buildTencentSymbol(company);
  if (!symbol) {
    renderQuoteError(company, "该公司交易代码暂不支持腾讯行情格式。");
    return;
  }

  renderQuoteLoading(company);
  try {
    const url = `https://qt.gtimg.cn/q=${encodeURIComponent(symbol)}`;
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error("quote api failed");
    }
    const payload = await response.text();
    const quote = parseTencentQuote(payload, company);
    renderQuoteData(company, quote);
  } catch (error) {
    renderQuoteError(company, "股价接口暂不可用，请稍后重试。");
  }
}

function bindCompanyClick() {
  segmentCompanies.addEventListener("click", (event) => {
    const card = event.target.closest(".company-card");
    if (!card) return;
    const companyId = card.getAttribute("data-company-id");
    const company = currentCompanies.find((item) => item.id === companyId);
    if (!company) return;
    fetchCompanyQuote(company);
    renderCompanyProfile(company);
    renderFinancialHistory(company);
  });
}

function renderSegmentIntro(segmentKey, infoMap) {
  const info = infoMap[segmentKey];
  if (!info) {
    segmentIntro.innerHTML = "暂无该环节说明。";
    return;
  }
  const outputs = (info.outputs || []).map((item) => `<li>${item}</li>`).join("");
  const metrics = (info.metrics || []).map((item) => `<li>${item}</li>`).join("");

  segmentIntro.innerHTML = `
    <div><strong>这个环节做什么：</strong>${info.what || "-"}</div>
    <div class="intro-grid">
      <div>
        <div class="intro-title">核心产出</div>
        <ul>${outputs || "<li>-</li>"}</ul>
      </div>
      <div>
        <div class="intro-title">关键跟踪指标</div>
        <ul>${metrics || "<li>-</li>"}</ul>
      </div>
    </div>
    <div><strong>交易关注点：</strong>${info.tradingFocus || "-"}</div>
  `;
}

async function initSegmentPage() {
  const currentSegment = getSegmentParam();
  if (!currentSegment) {
    segmentTitle.textContent = "环节参数缺失";
    segmentDesc.textContent = "请从总览图谱点击环节箭头或环节节点进入。";
    return;
  }

  const [companies, segmentInfo, companyDetails, companyFinancialHistory] = await Promise.all([
    loadJson("../data/companies.json"),
    loadJson("../data/segment-info.json"),
    loadJson("../data/company-details.json"),
    loadJson("../data/company-financial-history.json"),
  ]);
  companyDetailsMap = companyDetails;
  companyFinancialHistoryMap = companyFinancialHistory;
  const filtered = companies.filter((company) => company.segment === currentSegment);
  currentCompanies = filtered;
  const segmentName = getSegmentDisplay(currentSegment);
  segmentTitle.textContent = `${segmentName} - 相关公司`;
  segmentDesc.textContent = `共 ${filtered.length} 家公司，按产业链环节筛选展示。`;
  renderSegmentIntro(currentSegment, segmentInfo);

  if (filtered.length === 0) {
    segmentCompanies.innerHTML = '<div class="details empty">当前环节暂无公司数据</div>';
    return;
  }
  segmentCompanies.innerHTML = filtered.map(renderCompanyCard).join("");
  bindCompanyClick();
  bindFinancialYearEvents();
}

initSegmentPage().catch(() => {
  segmentTitle.textContent = "加载失败";
  segmentDesc.textContent = "请使用本地静态服务器打开页面。";
  segmentIntro.textContent = "未能加载环节介绍信息。";
  companyQuote.textContent = "未能加载股价功能。";
  companyProfile.textContent = "未能加载公司经营结构信息。";
  financialHistory.textContent = "未能加载近三年财务数据。";
});
