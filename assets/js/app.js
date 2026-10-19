const SEGMENT_COLORS = {
  上游设备: "#3e6ff6",
  上游材料: "#4c8bff",
  EDA_IP: "#6c65ff",
  芯片设计: "#26a69a",
  晶圆制造: "#009688",
  封装测试: "#00acc1",
  下游应用: "#7e57c2",
};

const SEGMENT_NODES = [
  { id: "seg_equipment", label: "上游设备", type: "segment", segment: "上游设备" },
  { id: "seg_material", label: "上游材料", type: "segment", segment: "上游材料" },
  { id: "seg_eda", label: "EDA/IP", type: "segment", segment: "EDA_IP" },
  { id: "seg_design", label: "芯片设计", type: "segment", segment: "芯片设计" },
  { id: "seg_foundry", label: "晶圆制造", type: "segment", segment: "晶圆制造" },
  { id: "seg_osat", label: "封装测试", type: "segment", segment: "封装测试" },
  { id: "seg_downstream", label: "下游应用", type: "segment", segment: "下游应用" },
];

const SEGMENT_RELATIONS = [
  { from: "seg_equipment", to: "seg_foundry", label: "设备供给", relation: "SUPPLIES_TO", weight: 0.82 },
  { from: "seg_material", to: "seg_foundry", label: "材料供给", relation: "SUPPLIES_TO", weight: 0.76 },
  { from: "seg_eda", to: "seg_design", label: "工具支持", relation: "ENABLES", weight: 0.85 },
  { from: "seg_design", to: "seg_foundry", label: "流片委托", relation: "OUTSOURCES_TO", weight: 0.73 },
  { from: "seg_foundry", to: "seg_osat", label: "晶圆交付", relation: "SUPPLIES_TO", weight: 0.79 },
  { from: "seg_osat", to: "seg_downstream", label: "芯片交付", relation: "SUPPLIES_TO", weight: 0.69 },
];

const FALLBACK_COMPANIES = [
  { id: "naura", label: "北方华创", type: "company", segment: "上游设备", leader: true, market: "CN", ticker: "002371.SZ", tags: ["刻蚀", "薄膜沉积"] },
  { id: "amec", label: "中微公司", type: "company", segment: "上游设备", leader: true, market: "CN", ticker: "688012.SH", tags: ["刻蚀机"] },
  { id: "empyrean", label: "华大九天", type: "company", segment: "EDA_IP", leader: true, market: "CN", ticker: "301269.SZ", tags: ["国产EDA"] },
  { id: "nvidia", label: "英伟达", type: "company", segment: "芯片设计", leader: true, market: "US", ticker: "NVDA", tags: ["GPU", "AI算力"] },
  { id: "smic", label: "中芯国际", type: "company", segment: "晶圆制造", leader: true, market: "CN", ticker: "688981.SH", tags: ["大陆代工"] },
  { id: "jcet", label: "长电科技", type: "company", segment: "封装测试", leader: true, market: "CN", ticker: "600584.SH", tags: ["封测龙头"] },
  { id: "msft", label: "微软", type: "company", segment: "下游应用", leader: true, market: "US", ticker: "MSFT", tags: ["云Capex"] },
];

const segmentSelect = document.getElementById("segmentSelect");
const leadersOnly = document.getElementById("leadersOnly");
const showLegend = document.getElementById("showLegend");
const eventSelect = document.getElementById("eventSelect");
const resetViewBtn = document.getElementById("resetViewBtn");
const nodeDetails = document.getElementById("nodeDetails");
const legendEl = document.getElementById("legend");
const container = document.getElementById("network");
const sourceStatus = document.getElementById("sourceStatus");
const shockScore = document.getElementById("shockScore");
const leaderScore = document.getElementById("leaderScore");
const topCandidates = document.getElementById("topCandidates");
const keyFlowNav = document.getElementById("keyFlowNav");

let network;
let graphData = { nodes: [], edges: [], events: [] };
const KEY_FLOW_ORDER = ["上游设备", "上游材料", "EDA_IP", "芯片设计", "晶圆制造", "封装测试", "下游应用"];

function safeNumber(value) {
  return Number.isFinite(value) ? value : 0;
}

function getNodeStyle(node, eventImpactMap) {
  const isSegment = node.type === "segment";
  const color = isSegment
    ? SEGMENT_COLORS[node.segment] || "#607d8b"
    : SEGMENT_COLORS[node.segment] || "#90a4ae";
  const impact = safeNumber(eventImpactMap.get(node.id));
  const impactStrength = Math.min(Math.abs(impact), 1);
  const borderColor = node.leader ? "#ff8a00" : "#e2e8f0";
  const borderWidth = (node.leader ? 2.5 : 1.2) + impactStrength * 2;

  return {
    ...node,
    shape: isSegment ? "box" : "dot",
    size: isSegment ? 28 : 18 + Math.round(impactStrength * 4),
    font: { color: "#111827", size: isSegment ? 16 : 13, face: "Arial" },
    color: {
      background: color,
      border: borderColor,
      highlight: { background: color, border: "#111827" },
      hover: { background: color, border: "#111827" },
    },
    borderWidth,
  };
}

function buildLegend() {
  const entries = Object.entries(SEGMENT_COLORS)
    .map(([name, color]) => `<li><span class="dot" style="background:${color}"></span>${name}</li>`)
    .join("");
  legendEl.innerHTML = `<strong>图例</strong><ul>${entries}</ul><p>橙色边框=龙头公司</p><p>边粗=事件冲击强度</p>`;
}

function toSegmentUrl(segment) {
  return `./segment.html?segment=${encodeURIComponent(segment)}`;
}

function renderKeyFlowNav() {
  if (!keyFlowNav) return;
  const labelMap = new Map(SEGMENT_NODES.map((node) => [node.segment, node.label]));
  const html = KEY_FLOW_ORDER.map((segment, idx) => {
    const label = labelMap.get(segment) || segment;
    const link = `<a class="flow-link" data-segment="${segment}" href="${toSegmentUrl(segment)}">${label}</a>`;
    return idx === KEY_FLOW_ORDER.length - 1 ? link : `${link}<span class="flow-arrow">→</span>`;
  }).join("");
  keyFlowNav.innerHTML = html;
}

function populateSegments() {
  const segments = [...new Set(graphData.nodes.filter((n) => n.type === "company").map((n) => n.segment))];
  segmentSelect.innerHTML = '<option value="all">全部环节</option>';
  segments.forEach((segment) => {
    const opt = document.createElement("option");
    opt.value = segment;
    opt.textContent = segment;
    segmentSelect.appendChild(opt);
  });
}

function populateEvents() {
  eventSelect.innerHTML = "";
  graphData.events.forEach((event) => {
    const opt = document.createElement("option");
    opt.value = event.id;
    opt.textContent = event.name;
    eventSelect.appendChild(opt);
  });
}

function getSelectedEvent() {
  return (
    graphData.events.find((event) => event.id === eventSelect.value) ||
    graphData.events[0] ||
    { id: "none", name: "无事件冲击", impacts: [] }
  );
}

function getImpactMap(eventData) {
  const map = new Map();
  if (!eventData || !Array.isArray(eventData.impacts)) {
    return map;
  }
  eventData.impacts.forEach((item) => map.set(item.nodeId, safeNumber(item.shock)));
  return map;
}

function filterData() {
  const selectedSegment = segmentSelect.value;
  const leaderFlag = leadersOnly.checked;
  const eventData = getSelectedEvent();
  const impactMap = getImpactMap(eventData);

  const nodes = graphData.nodes.filter((node) => {
    if (node.type === "segment") {
      return selectedSegment === "all" || node.segment === selectedSegment;
    }
    const segmentOk = selectedSegment === "all" || node.segment === selectedSegment;
    const leaderOk = !leaderFlag || !!node.leader;
    return segmentOk && leaderOk;
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = graphData.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));

  return {
    eventData,
    impactMap,
    nodes: nodes.map((n) => getNodeStyle(n, impactMap)),
    edges: edges.map((edge) => ({
      ...edge,
      arrows: "to",
      width: 1 + safeNumber(edge.weight) * 2,
      smooth: { type: "cubicBezier", roundness: 0.3 },
      color: { color: "#94a3b8", highlight: "#334155", hover: "#334155" },
      font: { size: 10, align: "middle", color: "#475569" },
    })),
  };
}

function renderDetails(nodeId) {
  const node = graphData.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const eventImpact = getImpactMap(getSelectedEvent());
  const relationCount = graphData.edges.filter((edge) => edge.from === nodeId || edge.to === nodeId).length;
  const impact = safeNumber(eventImpact.get(nodeId));

  const html = [
    `<div><strong>${node.label}</strong></div>`,
    `<div>类型：${node.type === "segment" ? "产业环节" : "公司"}</div>`,
    `<div>所属环节：${node.segment || "-"}</div>`,
    node.ticker ? `<div>交易代码：${node.ticker}</div>` : "",
    node.market ? `<div>市场：${node.market}</div>` : "",
    `<div>龙头标记：${node.leader ? "是" : "否"}</div>`,
    `<div>关联关系数：${relationCount}</div>`,
    `<div>当前事件冲击：${impact.toFixed(2)}</div>`,
    node.tags ? `<div>标签：${node.tags.join(" / ")}</div>` : "",
    node.type === "segment"
      ? `<div><a class="flow-link" href="${toSegmentUrl(node.segment)}">进入该环节详情页</a></div>`
      : "",
  ]
    .filter(Boolean)
    .join("");

  nodeDetails.classList.remove("empty");
  nodeDetails.innerHTML = html;
}

function computeFactors(eventData) {
  const impactMap = getImpactMap(eventData);
  const nodeMap = new Map(graphData.nodes.map((node) => [node.id, node]));
  const companyNodes = graphData.nodes.filter((node) => node.type === "company");

  let totalShock = 0;
  let totalLeaderImpact = 0;
  let leaderCount = 0;
  const candidates = [];

  companyNodes.forEach((node) => {
    const ownImpact = safeNumber(impactMap.get(node.id));
    const incoming = graphData.edges.filter((edge) => edge.to === node.id);
    const transmission = incoming.reduce((sum, edge) => {
      const sourceImpact = safeNumber(impactMap.get(edge.from));
      return sum + sourceImpact * safeNumber(edge.weight);
    }, 0);

    const score = ownImpact + transmission * 0.7 + (node.leader ? 0.2 : 0);
    totalShock += Math.abs(score);
    if (node.leader) {
      totalLeaderImpact += score;
      leaderCount += 1;
    }
    candidates.push({ ...node, score });
  });

  const normalizedShock = Math.min(100, (totalShock / Math.max(companyNodes.length, 1)) * 120);
  const normalizedLeader = leaderCount === 0 ? 0 : Math.max(0, Math.min(100, ((totalLeaderImpact / leaderCount) + 1) * 50));
  candidates.sort((a, b) => b.score - a.score);

  return {
    shock: normalizedShock,
    leader: normalizedLeader,
    top: candidates.slice(0, 6),
  };
}

function renderFactors(eventData) {
  const factors = computeFactors(eventData);
  shockScore.textContent = `${factors.shock.toFixed(1)}`;
  leaderScore.textContent = `${factors.leader.toFixed(1)}`;

  if (eventData.id === "none") {
    topCandidates.classList.add("empty");
    topCandidates.textContent = "请选择事件场景后查看候选标的";
    return;
  }

  topCandidates.classList.remove("empty");
  topCandidates.innerHTML = factors.top
    .map((item) => `${item.label} (${item.ticker})：${item.score.toFixed(2)}`)
    .join("<br />");
}

function drawNetwork() {
  const filtered = filterData();
  const data = {
    nodes: new vis.DataSet(filtered.nodes),
    edges: new vis.DataSet(filtered.edges),
  };

  const options = {
    physics: {
      enabled: true,
      barnesHut: { gravitationalConstant: -5000, centralGravity: 0.2, springLength: 170, springConstant: 0.05 },
    },
    interaction: { hover: true, dragNodes: true },
    layout: { improvedLayout: true },
    nodes: { shadow: true },
    edges: { shadow: false },
  };

  if (network) {
    network.setData(data);
  } else {
    network = new vis.Network(container, data, options);
    network.on("selectNode", (params) => {
      if (params.nodes.length > 0) {
        renderDetails(params.nodes[0]);
      }
    });
    network.on("click", (params) => {
      if (params.nodes.length > 0) {
        renderDetails(params.nodes[0]);
      }
    });
    network.on("doubleClick", (params) => {
      if (params.nodes.length === 0) return;
      const clickedNode = graphData.nodes.find((node) => node.id === params.nodes[0]);
      if (clickedNode && clickedNode.type === "segment") {
        window.location.href = toSegmentUrl(clickedNode.segment);
      }
    });
  }
  renderFactors(filtered.eventData);
}

function setupEvents() {
  segmentSelect.addEventListener("change", drawNetwork);
  leadersOnly.addEventListener("change", drawNetwork);
  eventSelect.addEventListener("change", drawNetwork);

  showLegend.addEventListener("change", () => {
    legendEl.style.display = showLegend.checked ? "block" : "none";
  });

  resetViewBtn.addEventListener("click", () => {
    segmentSelect.value = "all";
    leadersOnly.checked = false;
    eventSelect.value = "none";
    showLegend.checked = true;
    legendEl.style.display = "block";
    nodeDetails.classList.add("empty");
    nodeDetails.textContent = "点击图中节点查看公司信息与交易标签";
    drawNetwork();
    if (network) {
      network.fit({ animation: true });
    }
  });

  keyFlowNav.addEventListener("click", (event) => {
    const link = event.target.closest("[data-segment]");
    if (!link) return;
    event.preventDefault();
    const segment = link.getAttribute("data-segment");
    if (!segment) return;
    segmentSelect.value = segment;
    drawNetwork();
    const segmentNode = graphData.nodes.find((node) => node.type === "segment" && node.segment === segment);
    if (segmentNode) {
      renderDetails(segmentNode.id);
    }
  });

  keyFlowNav.addEventListener("dblclick", (event) => {
    const link = event.target.closest("[data-segment]");
    if (!link) return;
    event.preventDefault();
    const href = link.getAttribute("href");
    if (href) {
      window.location.href = href;
    }
  });
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Failed to load ${path}`);
  }
  return response.json();
}

async function loadData() {
  // 优先使用本地 data/ 目录，后续可替换为后端 API 或 Neo4j 中间层。
  const [companies, relations, events] = await Promise.all([
    loadJson("../data/companies.json"),
    loadJson("../data/relations.json"),
    loadJson("../data/events.json"),
  ]);

  const companyNodes = companies.map((item) => ({ ...item, type: "company" }));
  graphData = {
    nodes: [...SEGMENT_NODES, ...companyNodes],
    edges: [...SEGMENT_RELATIONS, ...relations],
    events,
  };
}

function initApp() {
  populateSegments();
  populateEvents();
  buildLegend();
  renderKeyFlowNav();
  drawNetwork();
  setupEvents();
}

async function bootstrap() {
  try {
    await loadData();
    sourceStatus.textContent = "数据源：data/*.json（可替换为API/Neo4j）";
  } catch (error) {
    graphData = {
      nodes: [...SEGMENT_NODES, ...FALLBACK_COMPANIES],
      edges: [...SEGMENT_RELATIONS],
      events: [{ id: "none", name: "无事件冲击", impacts: [] }],
    };
    sourceStatus.textContent = "数据源：加载失败，已切换内置兜底数据（建议使用本地静态服务器）";
  }
  initApp();
}

bootstrap();
