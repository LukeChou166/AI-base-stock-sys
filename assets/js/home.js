const goldValueEl = document.getElementById("goldValue");
const debtValueEl = document.getElementById("debtValue");
const yieldValueEl = document.getElementById("yieldValue");
const macroStatusEl = document.getElementById("macroStatus");

async function fetchFredLatest(seriesId) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const response = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
  if (!response.ok) {
    throw new Error(`Failed to fetch ${seriesId}`);
  }
  const csv = await response.text();
  const lines = csv.trim().split("\n").slice(1);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const parts = lines[i].split(",");
    if (parts.length < 2) continue;
    const value = Number(parts[1]);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  throw new Error(`No valid value for ${seriesId}`);
}

function formatTrillion(valueBillionOrMillion) {
  return (valueBillionOrMillion / 1000).toFixed(2);
}

async function loadMacroData() {
  try {
    const [gold, debt, yield10y] = await Promise.all([
      fetchFredLatest("GOLDAMGBD228NLBM"),
      fetchFredLatest("GFDEBTN"),
      fetchFredLatest("DGS10"),
    ]);

    goldValueEl.textContent = gold.toFixed(2);
    debtValueEl.textContent = formatTrillion(debt);
    yieldValueEl.textContent = `${yield10y.toFixed(2)}%`;
    macroStatusEl.textContent =
      "数据源：黄金/FRED实时；10Y收益率与美债规模同时接入 MacroMicro 页面";
  } catch (error) {
    console.warn("loadMacroData failed, use fallback:", error);
    await loadMacroFallback();
  }
}

async function loadMacroFallback() {
  try {
    const response = await fetch("../data/macro-fallback.json");
    if (!response.ok) {
      throw new Error("fallback unavailable");
    }
    const data = await response.json();
    goldValueEl.textContent = Number(data.goldUsdPerOz).toFixed(2);
    debtValueEl.textContent = Number(data.usDebtTrillion).toFixed(2);
    yieldValueEl.textContent = `${Number(data.us10yYieldPct).toFixed(2)}%`;
    macroStatusEl.textContent = `数据源：本地快照 ${data.asOf || ""}（在线数值接口不可达）；10Y与美债规模实时图仍来自 MacroMicro`;
  } catch (fallbackError) {
    goldValueEl.textContent = "N/A";
    debtValueEl.textContent = "N/A";
    yieldValueEl.textContent = "见下方图表";
    macroStatusEl.textContent = "数据源：数值接口不可用，请查看下方 MacroMicro 实时图";
  }
}

loadMacroData();

// ---------------------------------------------------------------------------
// 实时行情：Python 后端 /api/quotes -> 腾讯行情页面直连(JSONP) -> 本地快照兜底
//
// 为什么需要第二级兜底：直接用 file:// 打开页面时，浏览器既不允许访问 /api/quotes，
// 也不允许 fetch 同目录的 data/realtime-quotes.json（CORS 限制），看板会一片空白。
// 腾讯行情返回的是 `v_xxx="..."` 形式的脚本，用 <script> 加载不受 CORS 限制，
// 因此在没有后端时页面仍能拿到实时行情。
// ---------------------------------------------------------------------------
const quoteBoardBodyEl = document.getElementById("quoteBoardBody");
const quoteStatusEl = document.getElementById("quoteStatus");
const refreshQuotesBtnEl = document.getElementById("refreshQuotesBtn");
const quoteAutoRefreshEl = document.getElementById("quoteAutoRefresh");

const QUOTE_API_TIMEOUT_MS = 12000;
const QUOTE_JSONP_TIMEOUT_MS = 8000;
const QUOTE_AUTO_REFRESH_MS = 30000;
const QUOTE_SOURCE_LABELS = {
  tencent: "腾讯行情",
  eastmoney: "东方财富",
  sina: "新浪财经",
};

// 内置自选监控池（与 data/realtime-watchlist.json 一致）：后端与本地 JSON 都取不到时使用
const BUILTIN_WATCHLIST = [
  { name: "上证指数", ticker: "sh000001", market: "CN", group: "指数" },
  { name: "创业板指", ticker: "sz399006", market: "CN", group: "指数" },
  { name: "沪深300", ticker: "sh000300", market: "CN", group: "指数" },
  { name: "恒生指数", ticker: "hkHSI", market: "HK", group: "指数" },
  { name: "纳斯达克指数", ticker: "usIXIC", market: "US", group: "指数" },
  { name: "中芯国际", ticker: "688981.SH", market: "CN", group: "芯片" },
  { name: "北方华创", ticker: "002371.SZ", market: "CN", group: "芯片" },
  { name: "长电科技", ticker: "600584.SH", market: "CN", group: "芯片" },
  { name: "工业富联", ticker: "601138.SH", market: "CN", group: "芯片" },
  { name: "英伟达", ticker: "NVDA", market: "US", group: "海外" },
  { name: "微软", ticker: "MSFT", market: "US", group: "海外" },
  { name: "亚马逊", ticker: "AMZN", market: "US", group: "海外" },
  { name: "腾讯控股", ticker: "0700.HK", market: "HK", group: "海外" },
];

// 指数代码的成交量/成交额口径与个股不同，不做换算（与后端 realtime_quote.py 保持一致）
const INDEX_SYMBOLS = new Set([
  "sh000001", "sh000300", "sh000905", "sh000688",
  "sz399001", "sz399006", "sz399005",
  "hkHSI", "usIXIC", "usDJI", "usINX",
]);

function quoteEnabled() {
  return Boolean(quoteBoardBodyEl && quoteStatusEl);
}

function quoteCodesFromUrl() {
  const raw = new URLSearchParams(window.location.search).get("codes");
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatQuoteNumber(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "--";
  return Number(value).toFixed(digits);
}

function formatSigned(value, digits = 2) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return "--";
  const num = Number(value);
  return `${num > 0 ? "+" : ""}${num.toFixed(digits)}`;
}

function formatSignedPct(value) {
  return `${formatSigned(value)}%`;
}

function quoteTrendClass(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return "";
  return num > 0 ? "text-up" : "text-down";
}

function formatQuoteAmount(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return "--";
  if (num >= 1e8) return `${(num / 1e8).toFixed(2)}亿`;
  if (num >= 1e4) return `${(num / 1e4).toFixed(2)}万`;
  return num.toFixed(0);
}

function describeSource(sourceText) {
  if (!sourceText) return "未知来源";
  return sourceText
    .split("+")
    .map((key) => QUOTE_SOURCE_LABELS[key.trim()] || key.trim())
    .join(" + ");
}

// ---------------------------------------------------------------------------
// 代码归一化 + 腾讯行情解析（与后端 backend/data/realtime_quote.py 同口径）
// ---------------------------------------------------------------------------
function toFiniteNumber(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(/,/g, "");
  if (!text || text === "-" || text === "--") return null;
  const num = Number(text);
  return Number.isFinite(num) ? num : null;
}

function roundTo(value, digits) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  return Number(Number(value).toFixed(digits));
}

function aSharePrefix(code) {
  if (/^[69]/.test(code)) return "sh";
  if (/^[023]/.test(code)) return "sz";
  if (/^[48]/.test(code)) return "bj";
  return "sh";
}

/** 600584.SH / 0700.HK / AAPL / sh000001 / usIXIC -> 腾讯 symbol */
function toTencentSymbol(code, market) {
  let raw = String(code || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!raw) return "";
  if (raw.startsWith("V_")) raw = raw.slice(2);

  let matched = /^(SH|SZ|BJ|HK|US)([0-9A-Z]{3,10})$/.exec(raw);
  if (matched) {
    const prefix = matched[1];
    const body = matched[2].replace(/\.(OQ|O|N)$/, "");
    return prefix.toLowerCase() + (prefix === "US" ? body.toUpperCase() : body);
  }

  matched = /^([0-9A-Z]{1,10})\.(SH|SZ|BJ|SS|HK|US|O|OQ|N)$/.exec(raw);
  if (matched) {
    const body = matched[1];
    const suffix = matched[2];
    if (suffix === "SH" || suffix === "SS") return `sh${body}`;
    if (suffix === "SZ") return `sz${body}`;
    if (suffix === "BJ") return `bj${body}`;
    if (suffix === "HK") return `hk${body.padStart(5, "0")}`;
    return `us${body}`;
  }

  if (/^[0-9]{6}$/.test(raw)) return aSharePrefix(raw) + raw;
  if (/^[0-9]{1,5}$/.test(raw)) return `hk${raw.padStart(5, "0")}`;
  if (/^[A-Z.]{1,8}$/.test(raw)) return `us${raw}`;

  const marketKey = String(market || "").trim().toUpperCase();
  if (marketKey === "US") return `us${raw}`;
  if (marketKey === "HK") return `hk${raw.padStart(5, "0")}`;
  if (["CN", "SH", "SZ", "BJ", "SS"].includes(marketKey)) return aSharePrefix(raw) + raw;
  return "";
}

function marketOf(symbol) {
  const prefix = String(symbol || "").slice(0, 2).toLowerCase();
  if (prefix === "sh" || prefix === "sz" || prefix === "bj") return "CN";
  if (prefix === "hk") return "HK";
  if (prefix === "us") return "US";
  return "OTHER";
}

function currencyOf(symbol) {
  const market = marketOf(symbol);
  if (market === "CN") return "CNY";
  if (market === "HK") return "HKD";
  if (market === "US") return "USD";
  return "";
}

function isIndexSymbol(symbol) {
  return INDEX_SYMBOLS.has(symbol);
}

/** 腾讯 symbol -> 展示代码（600584.SH / 00700.HK / AAPL / IXIC / HSI） */
function toDisplayCode(symbol) {
  if (!symbol) return "";
  if (isIndexSymbol(symbol)) {
    const prefix = symbol.slice(0, 2).toUpperCase();
    return prefix === "US" || prefix === "HK" ? symbol.slice(2) : symbol;
  }
  const prefix = symbol.slice(0, 2).toLowerCase();
  const body = symbol.slice(2);
  if (prefix === "sh" || prefix === "sz" || prefix === "bj") return `${body}.${prefix.toUpperCase()}`;
  if (prefix === "hk") return `${body}.HK`;
  if (prefix === "us") return body;
  return symbol;
}

/** 腾讯行情时间字段在不同市场位置略有差异，这里按格式识别 */
function pickQuoteTime(fields) {
  for (let i = 28; i < Math.min(fields.length, 34); i += 1) {
    const text = (fields[i] || "").trim();
    if (/^\d{14}$/.test(text)) {
      return `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)} ${text.slice(8, 10)}:${text.slice(10, 12)}:${text.slice(12, 14)}`;
    }
    if (/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) return text.replace(/\//g, "-");
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(text)) return text;
  }
  return "";
}

/** 统一单位：成交量 -> 股，成交额 -> 元（腾讯 A 股返回的是 手 / 万元） */
function normalizeTencentUnits(quote) {
  if (quote.isIndex) {
    const rawAmount = quote.amount;
    quote.volume = null;
    quote.amount = null;
    quote.turnoverRate = null;
    quote.volumeRatio = null;
    quote.circulatingMarketCap = null;
    quote.totalMarketCap = null;
    if (quote.market === "CN" && rawAmount !== null) {
      quote.amount = Math.round(rawAmount * 1e4 * 100) / 100;
    }
    return quote;
  }
  if (quote.market === "CN") {
    if (quote.volume !== null) quote.volume = Math.round(quote.volume * 100 * 100) / 100;
    if (quote.amount !== null) quote.amount = Math.round(quote.amount * 1e4 * 100) / 100;
  }
  return quote;
}

/** 解析腾讯行情 `~` 分隔串（关键下标与后端 realtime_quote.py 注释一致） */
function parseTencentPayload(payload, fallbackSymbol) {
  if (!payload) return null;
  const fields = payload.split("~");
  if (fields.length < 6) return null;

  const name = (fields[1] || "").trim();
  const codeBody = (fields[2] || "").trim();
  const price = toFiniteNumber(fields[3]);
  if (price === null || price <= 0) return null;

  let symbol = fallbackSymbol;
  if (!symbol) {
    if (/^\d{6}$/.test(codeBody)) symbol = aSharePrefix(codeBody) + codeBody;
    else if (/^[A-Z]{1,8}$/.test(codeBody)) symbol = `us${codeBody}`;
    else symbol = `hk${codeBody.padStart(5, "0")}`;
  }

  const prevClose = toFiniteNumber(fields[4]) || price;
  const change = price - prevClose;
  const quote = {
    code: toDisplayCode(symbol),
    symbol,
    name: name || toDisplayCode(symbol),
    market: marketOf(symbol),
    currency: currencyOf(symbol),
    isIndex: isIndexSymbol(symbol),
    price: roundTo(price, 4),
    prevClose: roundTo(prevClose, 4),
    open: roundTo(toFiniteNumber(fields[5]), 4),
    high: roundTo(fields.length > 33 ? toFiniteNumber(fields[33]) : null, 4),
    low: roundTo(fields.length > 34 ? toFiniteNumber(fields[34]) : null, 4),
    change: roundTo(change, 4),
    changePct: roundTo(prevClose ? (change / prevClose) * 100 : 0, 4),
    volume: roundTo(fields.length > 36 ? toFiniteNumber(fields[36]) : null, 2),
    amount: roundTo(fields.length > 37 ? toFiniteNumber(fields[37]) : null, 2),
    turnoverRate: roundTo(fields.length > 38 ? toFiniteNumber(fields[38]) : null, 4),
    circulatingMarketCap: roundTo(fields.length > 44 ? toFiniteNumber(fields[44]) : null, 2),
    totalMarketCap: roundTo(fields.length > 45 ? toFiniteNumber(fields[45]) : null, 2),
    volumeRatio: roundTo(fields.length > 49 ? toFiniteNumber(fields[49]) : null, 4),
    quoteTime: pickQuoteTime(fields),
    source: "tencent",
  };
  return normalizeTencentUnits(quote);
}

/** 用 <script> 加载腾讯行情（返回 `v_xxx="..."` 脚本），不受 CORS 限制 */
function fetchTencentJsonp(symbols) {
  return new Promise((resolve, reject) => {
    const wanted = symbols.filter(Boolean);
    if (!wanted.length) {
      resolve([]);
      return;
    }

    const script = document.createElement("script");
    let settled = false;

    function finish(error) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      script.onload = null;
      script.onerror = null;
      if (script.parentNode) script.parentNode.removeChild(script);
      if (error) {
        reject(error);
        return;
      }
      const quotes = [];
      wanted.forEach((symbol) => {
        const payload = window[`v_${symbol}`] || window[`v_r_${symbol}`];
        const quote = parseTencentPayload(payload, symbol);
        if (quote) quotes.push(quote);
      });
      resolve(quotes);
    }

    const timer = setTimeout(() => finish(new Error("腾讯行情 JSONP 超时")), QUOTE_JSONP_TIMEOUT_MS);
    script.onload = () => finish(null);
    script.onerror = () => finish(new Error("腾讯行情脚本加载失败"));
    // 追加时间戳绕过浏览器缓存（腾讯会忽略未知查询参数）
    script.src = `https://qt.gtimg.cn/q=${encodeURIComponent(wanted.join(","))}&_=${Date.now()}`;
    document.head.appendChild(script);
  });
}

/** 自选池：后端接口 -> 本地 JSON -> 内置默认池 */
async function loadWatchlist() {
  try {
    const response = await fetch("/api/watchlist");
    if (response.ok) {
      const data = await response.json();
      if (Array.isArray(data.items) && data.items.length) return data.items;
    }
  } catch (error) {
    console.warn("loadWatchlist api failed:", error);
  }

  try {
    const response = await fetch("../data/realtime-watchlist.json");
    if (response.ok) {
      const data = await response.json();
      const items = Array.isArray(data) ? data : data.items;
      if (Array.isArray(items) && items.length) return items;
    }
  } catch (error) {
    console.warn("loadWatchlist json failed:", error);
  }

  return BUILTIN_WATCHLIST;
}

/** URL ?codes= 或自选池 -> 去重后的腾讯 symbol 列表 */
async function resolveSymbols(codes) {
  const entries = codes.length ? codes : await loadWatchlist();
  const symbols = [];
  const seen = new Set();
  entries.forEach((entry) => {
    const isString = typeof entry === "string";
    const ticker = isString ? entry : entry.ticker || entry.code || "";
    const symbol = toTencentSymbol(ticker, isString ? "" : entry.market);
    if (symbol && !seen.has(symbol)) {
      seen.add(symbol);
      symbols.push(symbol);
    }
  });
  return symbols;
}

function quoteExternalUrl(item) {
  if (!item.symbol) return "";
  return `https://gu.qq.com/${item.symbol}`;
}

function renderQuoteRows(quotes) {
  if (!quotes.length) {
    quoteBoardBodyEl.innerHTML =
      '<tr><td colspan="7" class="quant-empty">暂无行情数据</td></tr>';
    return;
  }

  quoteBoardBodyEl.innerHTML = quotes
    .map((item) => {
      const url = quoteExternalUrl(item);
      const codeCell = url
        ? `<a href="${url}" target="_blank" rel="noreferrer">${item.code || "--"}</a>`
        : item.code || "--";
      return `
        <tr>
          <td>${codeCell}</td>
          <td>${item.name || "--"}</td>
          <td>${formatQuoteNumber(item.price)}</td>
          <td class="${quoteTrendClass(item.change)}">${formatSigned(item.change)}</td>
          <td class="${quoteTrendClass(item.changePct)}">${formatSignedPct(item.changePct)}</td>
          <td>${formatQuoteAmount(item.amount)}</td>
          <td>${item.quoteTime || "--"}</td>
        </tr>
      `;
    })
    .join("");
}

async function fetchQuoteApi(codes) {
  const query = codes.length ? `?codes=${encodeURIComponent(codes.join(","))}` : "";
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), QUOTE_API_TIMEOUT_MS);
  const response = await fetch(`/api/quotes${query}`, { signal: controller.signal }).finally(() =>
    clearTimeout(timer)
  );
  if (!response.ok) {
    throw new Error(`quote api ${response.status}`);
  }
  return response.json();
}

async function fetchQuoteSnapshot() {
  const response = await fetch("../data/realtime-quotes.json");
  if (!response.ok) {
    throw new Error("snapshot unavailable");
  }
  return response.json();
}

async function loadQuotes() {
  if (!quoteEnabled()) return;
  if (refreshQuotesBtnEl) refreshQuotesBtnEl.disabled = true;

  try {
    const codes = quoteCodesFromUrl();

    // 1) Python 后端（支持东方财富 / 新浪兜底，数据最全）
    try {
      const payload = await fetchQuoteApi(codes);
      renderQuoteRows(payload.quotes || []);
      quoteStatusEl.textContent = `数据源：${describeSource(payload.source)}（Python 后端 /api/quotes） · 更新于 ${payload.asOf || "--"} · 共 ${payload.count || 0} 条`;
      return;
    } catch (apiError) {
      console.warn("loadQuotes api failed, try tencent jsonp:", apiError);
    }

    // 2) 页面直连腾讯行情（无后端 / file:// 打开时的主要数据来源）
    try {
      const quotes = await fetchTencentJsonp(await resolveSymbols(codes));
      if (quotes.length) {
        renderQuoteRows(quotes);
        quoteStatusEl.textContent = `数据源：腾讯行情（页面直连） · 更新于 ${quotes[0].quoteTime || "--"} · 共 ${quotes.length} 条`;
        return;
      }
    } catch (jsonpError) {
      console.warn("loadQuotes jsonp failed, use snapshot:", jsonpError);
    }

    // 3) 本地快照（离线兜底）
    try {
      const snapshot = await fetchQuoteSnapshot();
      renderQuoteRows(snapshot.quotes || []);
      quoteStatusEl.textContent = `数据源：本地快照 ${snapshot.asOf || ""}（实时接口不可达，运行 backend/data/quote_server.py 获取实时数据）`;
    } catch (snapshotError) {
      console.warn("loadQuotes snapshot failed:", snapshotError);
      renderQuoteRows([]);
      quoteStatusEl.textContent = "数据源：行情暂不可用，请检查网络或启动 backend/data/quote_server.py";
    }
  } finally {
    if (refreshQuotesBtnEl) refreshQuotesBtnEl.disabled = false;
  }
}

if (quoteEnabled()) {
  if (refreshQuotesBtnEl) {
    refreshQuotesBtnEl.addEventListener("click", () => loadQuotes());
  }
  if (quoteAutoRefreshEl) {
    quoteAutoRefreshEl.addEventListener("change", () => {
      if (quoteAutoRefreshEl.checked) {
        loadQuotes();
      }
    });
  }
  setInterval(() => {
    if (!quoteAutoRefreshEl || quoteAutoRefreshEl.checked) {
      loadQuotes();
    }
  }, QUOTE_AUTO_REFRESH_MS);
  loadQuotes();
}
