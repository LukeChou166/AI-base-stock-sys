const EASTMONEY_LIST_URL = "https://push2.eastmoney.com/api/qt/clist/get";
const A_SHARE_FS = "m:0+t:6,m:0+t:80,m:1+t:2,m:1+t:23";
const LIST_FIELDS = "f12,f14,f2,f3,f6,f25";

const gainersBodyEl = document.getElementById("gainersBody");
const losersBodyEl = document.getElementById("losersBody");
const quantStatusEl = document.getElementById("quantStatus");
const limitSelectEl = document.getElementById("limitSelect");
const excludeStEl = document.getElementById("excludeSt");
const excludeSuspendedEl = document.getElementById("excludeSuspended");
const refreshBtnEl = document.getElementById("refreshBtn");

function marketSuffix(code) {
  if (!code) return "";
  if (code.startsWith("6") || code.startsWith("9")) return ".SH";
  if (code.startsWith("0") || code.startsWith("3")) return ".SZ";
  if (code.startsWith("8") || code.startsWith("4")) return ".BJ";
  return "";
}

function formatTicker(code) {
  return `${code}${marketSuffix(code)}`;
}

function toNumber(value) {
  if (value === "-" || value === null || value === undefined || value === "") {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function formatPrice(value) {
  const num = toNumber(value);
  if (num === null) return "--";
  return (num / 100).toFixed(2);
}

function formatPct(value, digits = 2) {
  const num = toNumber(value);
  if (num === null) return "--";
  const sign = num > 0 ? "+" : "";
  return `${sign}${num.toFixed(digits)}%`;
}

function formatAmount(value) {
  const num = toNumber(value);
  if (num === null) return "--";
  if (num >= 1e8) return `${(num / 1e8).toFixed(2)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(2)}万`;
  return num.toFixed(0);
}

function pctClass(value) {
  const num = toNumber(value);
  if (num === null) return "";
  if (num > 0) return "text-up";
  if (num < 0) return "text-down";
  return "";
}

function isStStock(name) {
  if (!name) return false;
  return /ST/i.test(name);
}

function isSuspended(row) {
  return row.f2 === "-" || toNumber(row.f2) === null;
}

function filterRows(rows) {
  return rows.filter((row) => {
    if (excludeStEl.checked && isStStock(row.f14)) return false;
    if (excludeSuspendedEl.checked && isSuspended(row)) return false;
    return true;
  });
}

async function fetchYtdRank(sortOrder, fetchSize) {
  const params = new URLSearchParams({
    pn: "1",
    pz: String(fetchSize),
    po: String(sortOrder),
    np: "1",
    fltt: "2",
    invt: "2",
    fid: "f25",
    fs: A_SHARE_FS,
    fields: LIST_FIELDS,
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  const response = await fetch(`${EASTMONEY_LIST_URL}?${params}`, {
    signal: controller.signal,
  }).finally(() => clearTimeout(timer));

  if (!response.ok) {
    throw new Error("eastmoney api failed");
  }
  const payload = await response.json();
  if (!payload || payload.rc !== 0 || !payload.data || !Array.isArray(payload.data.diff)) {
    throw new Error("invalid eastmoney payload");
  }
  return payload.data.diff;
}

function mapRow(row) {
  return {
    code: row.f12 || "",
    name: row.f14 || "",
    price: row.f2,
    dayPct: row.f3,
    amount: row.f6,
    ytdPct: row.f25,
  };
}

function renderTable(tbodyEl, rows, emptyHint) {
  if (!rows.length) {
    tbodyEl.innerHTML = `<tr><td colspan="7" class="quant-empty">${emptyHint}</td></tr>`;
    return;
  }

  tbodyEl.innerHTML = rows
    .map((row, index) => {
      const ticker = formatTicker(row.code);
      const eastUrl = `https://quote.eastmoney.com/${row.code.startsWith("6") ? "sh" : "sz"}${row.code}.html`;
      return `
        <tr>
          <td>${index + 1}</td>
          <td><a href="${eastUrl}" target="_blank" rel="noreferrer">${ticker}</a></td>
          <td>${row.name}</td>
          <td>${formatPrice(row.price)}</td>
          <td class="${pctClass(row.dayPct)}">${formatPct(row.dayPct)}</td>
          <td class="${pctClass(row.ytdPct)}">${formatPct(row.ytdPct)}</td>
          <td>${formatAmount(row.amount)}</td>
        </tr>
      `;
    })
    .join("");
}

function setLoadingState() {
  const loadingRow = '<tr><td colspan="7" class="quant-empty">加载中…</td></tr>';
  gainersBodyEl.innerHTML = loadingRow;
  losersBodyEl.innerHTML = loadingRow;
  quantStatusEl.textContent = "数据源：正在请求东方财富行情…";
}

async function loadRankings() {
  const limit = Number(limitSelectEl.value) || 30;
  const fetchSize = Math.min(Math.max(limit * 5, limit), 200);

  setLoadingState();
  refreshBtnEl.disabled = true;

  try {
    const [gainersRaw, losersRaw] = await Promise.all([
      fetchYtdRank(1, fetchSize),
      fetchYtdRank(0, fetchSize),
    ]);

    const gainers = filterRows(gainersRaw).slice(0, limit).map(mapRow);
    const losers = filterRows(losersRaw).slice(0, limit).map(mapRow);

    renderTable(gainersBodyEl, gainers, "暂无符合条件的涨幅标的");
    renderTable(losersBodyEl, losers, "暂无符合条件的跌幅标的");

    const now = new Date();
    const timeText = now.toLocaleString("zh-CN", { hour12: false });
    quantStatusEl.textContent = `数据源：东方财富 push2 实时行情 · 更新于 ${timeText} · 全市场 A 股约 ${gainersRaw.length ? "5500+" : "--"} 只`;
  } catch (error) {
    console.warn("loadRankings failed, try fallback:", error);
    await loadFallback(limit);
  } finally {
    refreshBtnEl.disabled = false;
  }
}

async function loadFallback(limit) {
  try {
    const response = await fetch("../data/quant-metrics-fallback.json");
    if (!response.ok) throw new Error("fallback unavailable");
    const data = await response.json();
    const gainers = (data.topGainers || []).slice(0, limit);
    const losers = (data.topLosers || []).slice(0, limit);
    renderTable(gainersBodyEl, gainers, "暂无数据");
    renderTable(losersBodyEl, losers, "暂无数据");
    quantStatusEl.textContent = `数据源：本地快照 ${data.asOf || ""}（在线接口不可达，数据仅供演示）`;
  } catch (fallbackError) {
    gainersBodyEl.innerHTML =
      '<tr><td colspan="7" class="quant-empty">加载失败，请检查网络后重试</td></tr>';
    losersBodyEl.innerHTML =
      '<tr><td colspan="7" class="quant-empty">加载失败，请检查网络后重试</td></tr>';
    quantStatusEl.textContent = "数据源：在线接口与本地快照均不可用";
  }
}

refreshBtnEl.addEventListener("click", () => loadRankings());
limitSelectEl.addEventListener("change", () => loadRankings());
excludeStEl.addEventListener("change", () => loadRankings());
excludeSuspendedEl.addEventListener("change", () => loadRankings());

loadRankings();
