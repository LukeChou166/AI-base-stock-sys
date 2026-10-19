const segmentTitle = document.getElementById("segmentTitle");
const segmentDesc = document.getElementById("segmentDesc");
const segmentCompanies = document.getElementById("segmentCompanies");
const companyInsights = document.getElementById("companyInsights");
const companyCompare = document.getElementById("companyCompare");
const segmentNarrative = document.getElementById("segmentNarrative");
const segmentFlowGraphic = document.getElementById("segmentFlowGraphic");
const robotTrendChart = document.getElementById("robotTrendChart");
const robotStructureChart = document.getElementById("robotStructureChart");
const robotMaturityChart = document.getElementById("robotMaturityChart");

let currentList = [];
let currentDetails = {};
let selectedCompareIds = [];
let segmentContentMap = {};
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
    data: {
      labels: c.structureLabels || [],
      datasets: [{ data: c.structureValues || [], backgroundColor: ["#3e6ff6", "#26a69a", "#ef6c00", "#7e57c2"] }],
    },
    options: { plugins: { title: { display: true, text: "需求结构占比(%)" } } },
  }));

  chartInstances.push(new Chart(robotMaturityChart, {
    type: "radar",
    data: {
      labels: c.maturityLabels || [],
      datasets: [{ label: "成熟度评分", data: c.maturityValues || [], backgroundColor: "rgba(37,99,235,0.2)", borderColor: "#1d4ed8" }],
    },
    options: { plugins: { title: { display: true, text: "环节成熟度评估" } }, scales: { r: { min: 0, max: 100 } } },
  }));
}

function renderCompanyCard(company, detailsMap) {
  const detail = detailsMap[company.id] || {};
  return `
    <article class="company-card" data-company-id="${company.id}">
      <label class="compare-check-line">
        <input type="checkbox" class="compare-checkbox" data-company-id="${company.id}" />
        加入对比
      </label>
      <div class="company-head">
        <strong>${company.label}</strong>
        <span class="${company.leader ? "badge leader" : "badge"}">${company.listed ? "上市" : "未上市"}</span>
      </div>
      <div>交易代码：${company.ticker || "-"}</div>
      <div>市场：${company.market || "-"}</div>
      <div>公司地点：${detail.location || "-"}</div>
      <div>公司定位：${detail.positioning || "-"}</div>
      <div>主营产品：${(detail.products || []).join(" / ") || "-"}</div>
      <div>应用场景：${(detail.scenarios || []).join(" / ") || "-"}</div>
    </article>
  `;
}

function getCompanyById(companyId) {
  return currentList.find((item) => item.id === companyId);
}

function renderCompareBoard() {
  if (!selectedCompareIds.length) {
    companyCompare.classList.add("empty");
    companyCompare.textContent = "勾选公司卡片左上角“加入对比”以生成横向对比";
    return;
  }
  companyCompare.classList.remove("empty");
  const cards = selectedCompareIds.map((companyId) => {
    const company = getCompanyById(companyId);
    const detail = currentDetails[companyId] || {};
    const revenue = detail.revenue || {};
    const mp = detail.marketPotential || {};
    if (!company) return "";
    return `<div class="compare-col">
      <div><strong>${company.label}</strong></div>
      <div>上市状态：${company.listed ? "上市" : "未上市"}</div>
      <div>创始人：${detail.founder || "-"}</div>
      <div>公司地点：${detail.location || "-"}</div>
      <div>创立时间：${detail.founded || "-"}</div>
      <div>最近营收：${revenue.latest || "-"}</div>
      <div>技术路线：${detail.theory || "-"}</div>
      <div>潜力评分：${mp.score || "-"}</div>
      <div>主要风险：${(mp.risks || []).join(" / ") || "-"}</div>
    </div>`;
  }).join("");
  companyCompare.innerHTML = `<div class="compare-grid">${cards}</div>`;
}

function renderCompanyInsights(company, detail) {
  const revenue = detail.revenue || {};
  const analysis = detail.marketPotential || {};
  companyInsights.classList.remove("empty");
  companyInsights.innerHTML = `
    <div class="quote-head"><strong>${company.label}</strong><span>${company.listed ? "上市公司" : "未上市公司"}</span></div>
    <div><strong>创始人：</strong>${detail.founder || "-"}</div>
    <div><strong>公司地点：</strong>${detail.location || "-"}</div>
    <div><strong>创立时间：</strong>${detail.founded || "-"}</div>
    <div><strong>最近营收：</strong>${revenue.latest || "-"}（${revenue.period || "-" }）</div>
    <div><strong>核心理论/技术路线：</strong>${detail.theory || "-"}</div>
    <div><strong>市场潜力分析：</strong>${analysis.summary || "-"}</div>
    <div><strong>潜力评分：</strong>${analysis.score || "-"}</div>
    <div><strong>驱动因素：</strong>${(analysis.drivers || []).join(" / ") || "-"}</div>
    <div><strong>主要约束：</strong>${(analysis.risks || []).join(" / ") || "-"}</div>
  `;
}

function bindCompanyClick() {
  segmentCompanies.addEventListener("click", (event) => {
    if (event.target.closest(".compare-check-line")) return;
    const card = event.target.closest(".company-card");
    if (!card) return;
    const companyId = card.getAttribute("data-company-id");
    const company = getCompanyById(companyId);
    if (!company) return;
    renderCompanyInsights(company, currentDetails[company.id] || {});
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

async function initRobotSegmentPage() {
  const segment = getSegmentParam();
  if (!segment) {
    segmentTitle.textContent = "环节参数缺失";
    segmentDesc.textContent = "请从机器人图谱页面点击环节进入。";
    return;
  }

  const [segmentContent, companies, details] = await Promise.all([
    loadJson("../data/robot-segment-content.json"),
    loadJson("../data/robot-companies.json"),
    loadJson("../data/robot-company-details.json"),
  ]);

  segmentContentMap = segmentContent;
  const list = companies.filter((item) => item.segment === segment);
  currentList = list;
  currentDetails = details;
  selectedCompareIds = [];

  segmentTitle.textContent = `${segment} - 环节详情`;
  segmentDesc.textContent = `共 ${list.length} 家公司（含未上市公司）。`;
  renderSegmentNarrative(segment, segmentContentMap[segment]);
  renderSegmentCharts(segment, segmentContentMap[segment]);

  if (!list.length) {
    segmentCompanies.innerHTML = '<div class="details empty">当前环节暂无公司数据</div>';
    return;
  }
  segmentCompanies.innerHTML = list.map((company) => renderCompanyCard(company, details)).join("");
  bindCompanyClick();
  renderCompareBoard();
}

initRobotSegmentPage().catch(() => {
  segmentTitle.textContent = "加载失败";
  segmentDesc.textContent = "请检查数据文件或静态服务。";
});
