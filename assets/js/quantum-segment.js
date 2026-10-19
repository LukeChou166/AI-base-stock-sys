const segmentTitle = document.getElementById("segmentTitle");
const segmentDesc = document.getElementById("segmentDesc");
const segmentCompanies = document.getElementById("segmentCompanies");
const quantumQuote = document.getElementById("quantumQuote");
const quantumSignal = document.getElementById("quantumSignal");
const quantumInsights = document.getElementById("quantumInsights");
const quantumCompare = document.getElementById("quantumCompare");
const segmentNarrative = document.getElementById("segmentNarrative");
const segmentFlowGraphic = document.getElementById("segmentFlowGraphic");
const robotTrendChart = document.getElementById("robotTrendChart");
const robotStructureChart = document.getElementById("robotStructureChart");
const robotMaturityChart = document.getElementById("robotMaturityChart");

let currentList = [];
let currentDetails = {};
let selectedCompareIds = [];
let segmentContentMap = {};
let tradingSignalsMap = {};
let chartInstances = [];

function getSegmentParam() {
  const params = new URLSearchParams(window.location.search);
  return params.get("segment") || "";
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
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

function parseTencentQuote(rawText, company) {
  const match = rawText.match(/="([^"]*)"/);
  if (!match || !match[1]) throw new Error("empty payload");
  const fields = match[1].split("~");
  if (fields.length < 5) throw new Error("invalid payload");
  const price = Number(fields[3]);
  const prevClose = Number(fields[4]);
  if (!Number.isFinite(price) || !Number.isFinite(prevClose) || prevClose === 0) throw new Error("invalid quote values");
  const change = price - prevClose;
  return {
    price,
    change,
    changePct: (change / prevClose) * 100,
    marketTime: new Date().toLocaleString(),
  };
}

function renderQuoteLoading(company) {
  quantumQuote.classList.remove("empty");
  quantumQuote.innerHTML = `<strong>${company.label}</strong><div>正在加载股价...</div>`;
}

function renderQuoteError(company, message) {
  quantumQuote.classList.remove("empty");
  quantumQuote.innerHTML = `<strong>${company.label}</strong><div>${message}</div>`;
}

function renderQuoteData(company, quote) {
  const signClass = quote.change >= 0 ? "quote-up" : "quote-down";
  quantumQuote.classList.remove("empty");
  quantumQuote.innerHTML = `
    <div class="quote-head"><strong>${company.label}</strong><span>${company.ticker || "-"}</span></div>
    <div class="quote-price">${quote.price.toFixed(2)}</div>
    <div class="${signClass}">涨跌：${quote.change >= 0 ? "+" : ""}${quote.change.toFixed(2)} (${quote.changePct >= 0 ? "+" : ""}${quote.changePct.toFixed(2)}%)</div>
    <div class="quote-time">行情时间：${quote.marketTime}</div>
  `;
}

async function fetchCompanyQuote(company) {
  const symbol = buildTencentSymbol(company);
  if (!symbol) {
    renderQuoteError(company, "该主体交易代码暂不支持腾讯行情格式。");
    return;
  }
  renderQuoteLoading(company);
  try {
    const response = await fetch(`https://qt.gtimg.cn/q=${encodeURIComponent(symbol)}`);
    if (!response.ok) throw new Error("quote api failed");
    const payload = await response.text();
    const quote = parseTencentQuote(payload, company);
    renderQuoteData(company, quote);
  } catch (error) {
    renderQuoteError(company, "股价接口暂不可用，请稍后重试。");
  }
}

function renderTradingSignal(companyId) {
  const signal = tradingSignalsMap[companyId];
  if (!signal) {
    quantumSignal.classList.remove("empty");
    quantumSignal.innerHTML = "暂无该主体交易打分数据。";
    return;
  }
  quantumSignal.classList.remove("empty");
  quantumSignal.innerHTML = `
    <div class="quote-head"><strong>综合交易评分</strong><span>${signal.score}</span></div>
    <div><strong>节奏：</strong>${signal.timing}</div>
    <div><strong>估值敏感度：</strong>${signal.valuationSensitivity}</div>
    <div><strong>订单弹性：</strong>${signal.orderElasticity}</div>
    <div><strong>政策敏感度：</strong>${signal.policySensitivity}</div>
    <div><strong>催化：</strong>${(signal.catalysts || []).join(" / ") || "-"}</div>
    <div><strong>风险：</strong>${(signal.risks || []).join(" / ") || "-"}</div>
  `;
}

function destroyCharts() {
  chartInstances.forEach((chart) => chart.destroy());
  chartInstances = [];
}

function renderSegmentNarrative(segment, content) {
  const c = content || {};
  const points = (c.keyPoints || []).map((item) => `<li>${item}</li>`).join("");
  segmentNarrative.innerHTML = `<div><strong>${segment}</strong></div><div>${c.summary || "暂无环节说明。"}</div><ul>${points || "<li>-</li>"}</ul>`;
  const flow = (c.flow || []).map((item) => `<div class="flow-step">${item}</div>`).join('<span class="flow-arrow">→</span>');
  segmentFlowGraphic.innerHTML = flow || '<div class="details empty">暂无流程图示</div>';
}

function renderSegmentCharts(segment, content) {
  if (typeof Chart === "undefined") return;
  destroyCharts();
  const c = content || {};
  chartInstances.push(new Chart(robotTrendChart, {
    type: "line",
    data: { labels: c.trendLabels || [], datasets: [{ label: `${segment} 景气指数`, data: c.trendValues || [], borderColor: "#2563eb", tension: 0.25 }] },
    options: { plugins: { title: { display: true, text: "规模/景气趋势" } } },
  }));
  chartInstances.push(new Chart(robotStructureChart, {
    type: "doughnut",
    data: { labels: c.structureLabels || [], datasets: [{ data: c.structureValues || [], backgroundColor: ["#3e6ff6", "#26a69a", "#ef6c00", "#7e57c2"] }] },
    options: { plugins: { title: { display: true, text: "需求结构占比(%)" } } },
  }));
  chartInstances.push(new Chart(robotMaturityChart, {
    type: "radar",
    data: { labels: c.maturityLabels || [], datasets: [{ label: "成熟度评分", data: c.maturityValues || [], backgroundColor: "rgba(37,99,235,0.2)", borderColor: "#1d4ed8" }] },
    options: { plugins: { title: { display: true, text: "环节成熟度评估" } }, scales: { r: { min: 0, max: 100 } } },
  }));
}

function renderCard(company, detailsMap) {
  const detail = detailsMap[company.id] || {};
  return `
    <article class="company-card" data-company-id="${company.id}">
      <label class="compare-check-line">
        <input type="checkbox" class="compare-checkbox" data-company-id="${company.id}" />
        加入对比
      </label>
      <div class="company-head">
        <strong>${company.label}</strong>
        <span class="${company.leader ? "badge leader" : "badge"}">${company.listed ? "上市" : "未上市/机构"}</span>
      </div>
      <div>市场：${company.market || "-"}</div>
      <div>交易代码：${company.ticker || "-"}</div>
      <div>成立时间：${detail.founded || "-"}</div>
      <div>最近营收：${(detail.revenue || {}).latest || "-"}</div>
      <div>技术路线：${detail.route || "-"}</div>
      <div>地区：${detail.region || "-"}</div>
      <div>说明：${detail.note || "-"}</div>
    </article>
  `;
}

function getCompanyById(companyId) {
  return currentList.find((item) => item.id === companyId);
}

function renderInsights(company, detail) {
  const revenue = detail.revenue || {};
  const mp = detail.marketPotential || {};
  quantumInsights.classList.remove("empty");
  quantumInsights.innerHTML = `
    <div class="quote-head">
      <strong>${company.label}</strong>
      <span>${company.listed ? "上市" : "未上市/机构"}</span>
    </div>
    <div><strong>创始团队/机构：</strong>${detail.founder || "-"}</div>
    <div><strong>成立时间：</strong>${detail.founded || "-"}</div>
    <div><strong>地区：</strong>${detail.region || "-"}</div>
    <div><strong>最近营收：</strong>${revenue.latest || "-"}（${revenue.period || "-" }）</div>
    <div><strong>技术理论/路线：</strong>${detail.theory || detail.route || "-"}</div>
    <div><strong>市场潜力分析：</strong>${mp.summary || "-"}</div>
    <div><strong>潜力评分：</strong>${mp.score || "-"}</div>
    <div><strong>驱动因素：</strong>${(mp.drivers || []).join(" / ") || "-"}</div>
    <div><strong>主要风险：</strong>${(mp.risks || []).join(" / ") || "-"}</div>
  `;
}

function renderCompareBoard() {
  if (!selectedCompareIds.length) {
    quantumCompare.classList.add("empty");
    quantumCompare.textContent = "勾选主体卡片左上角“加入对比”以生成横向对比";
    return;
  }
  quantumCompare.classList.remove("empty");
  const cols = selectedCompareIds
    .map((companyId) => {
      const company = getCompanyById(companyId);
      const detail = currentDetails[companyId] || {};
      const revenue = detail.revenue || {};
      const mp = detail.marketPotential || {};
      if (!company) return "";
      return `
        <div class="compare-col">
          <div><strong>${company.label}</strong></div>
          <div>上市状态：${company.listed ? "上市" : "未上市/机构"}</div>
          <div>成立时间：${detail.founded || "-"}</div>
          <div>地区：${detail.region || "-"}</div>
          <div>最近营收：${revenue.latest || "-"}</div>
          <div>技术路线：${detail.theory || detail.route || "-"}</div>
          <div>潜力评分：${mp.score || "-"}</div>
          <div>主要风险：${(mp.risks || []).join(" / ") || "-"}</div>
        </div>
      `;
    })
    .join("");
  quantumCompare.innerHTML = `<div class="compare-grid">${cols}</div>`;
}

function bindEvents() {
  segmentCompanies.addEventListener("click", (event) => {
    if (event.target.closest(".compare-check-line")) return;
    const card = event.target.closest(".company-card");
    if (!card) return;
    const companyId = card.getAttribute("data-company-id");
    const company = getCompanyById(companyId);
    if (!company) return;
    const detail = currentDetails[company.id] || {};
    fetchCompanyQuote(company);
    renderTradingSignal(company.id);
    renderInsights(company, detail);
  });

  segmentCompanies.addEventListener("change", (event) => {
    const check = event.target.closest(".compare-checkbox");
    if (!check) return;
    const companyId = check.getAttribute("data-company-id");
    if (!companyId) return;
    if (check.checked) {
      if (selectedCompareIds.length >= 3) {
        check.checked = false;
        return;
      }
      if (!selectedCompareIds.includes(companyId)) selectedCompareIds.push(companyId);
    } else {
      selectedCompareIds = selectedCompareIds.filter((id) => id !== companyId);
    }
    renderCompareBoard();
  });
}

async function initPage() {
  const segment = getSegmentParam();
  if (!segment) {
    segmentTitle.textContent = "环节参数缺失";
    segmentDesc.textContent = "请从量子计算图谱点击环节进入。";
    return;
  }
  const [segmentContent, companies, details, signals] = await Promise.all([
    loadJson("../data/quantum-segment-content.json"),
    loadJson("../data/quantum-companies.json"),
    loadJson("../data/quantum-company-details.json"),
    loadJson("../data/quantum-trading-signals.json"),
  ]);
  segmentContentMap = segmentContent;
  tradingSignalsMap = signals;
  const list = companies.filter((item) => item.segment === segment);
  currentList = list;
  currentDetails = details;
  selectedCompareIds = [];
  segmentTitle.textContent = `${segment} - 环节详情`;
  segmentDesc.textContent = `共 ${list.length} 个主体（含未上市公司与科研机构）。`;
  renderSegmentNarrative(segment, segmentContentMap[segment]);
  renderSegmentCharts(segment, segmentContentMap[segment]);
  if (!list.length) {
    segmentCompanies.innerHTML = '<div class="details empty">当前环节暂无数据</div>';
    return;
  }
  segmentCompanies.innerHTML = list.map((company) => renderCard(company, details)).join("");
  bindEvents();
  renderCompareBoard();
}

initPage().catch(() => {
  segmentTitle.textContent = "加载失败";
  segmentDesc.textContent = "请检查数据文件或静态服务。";
});
