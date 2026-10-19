const SEGMENT_COLORS = {
  量子芯片: "#3e6ff6",
  量子测控: "#4c8bff",
  量子软件: "#26a69a",
  量子通信: "#00acc1",
  量子安全: "#7e57c2",
  行业应用: "#ef6c00",
};

const SEGMENT_NODES = [
  { id: "seg_chip", label: "量子芯片", type: "segment", segment: "量子芯片" },
  { id: "seg_control", label: "量子测控", type: "segment", segment: "量子测控" },
  { id: "seg_software", label: "量子软件", type: "segment", segment: "量子软件" },
  { id: "seg_comm", label: "量子通信", type: "segment", segment: "量子通信" },
  { id: "seg_security", label: "量子安全", type: "segment", segment: "量子安全" },
  { id: "seg_app", label: "行业应用", type: "segment", segment: "行业应用" },
];

const segmentSelect = document.getElementById("segmentSelect");
const leadersOnly = document.getElementById("leadersOnly");
const showLegend = document.getElementById("showLegend");
const resetViewBtn = document.getElementById("resetViewBtn");
const nodeDetails = document.getElementById("nodeDetails");
const legendEl = document.getElementById("legend");
const container = document.getElementById("network");
const sourceStatus = document.getElementById("sourceStatus");
const keyFlowNav = document.getElementById("keyFlowNav");
const graphError = document.getElementById("graphError");

let network;
let graphData = { nodes: [], edges: [], events: [] };
let detailsMap = {};
let tradingSignalsMap = {};
const KEY_FLOW_ORDER = ["量子芯片", "量子测控", "量子软件", "量子通信", "量子安全", "行业应用"];

function safeNumber(value) {
  return Number.isFinite(value) ? value : 0;
}

function showGraphError(message) {
  if (!graphError) return;
  graphError.classList.remove("hidden");
  graphError.innerHTML = `<div><strong>图谱加载失败</strong></div><div>${message}</div>`;
}

function getNodeStyle(node) {
  const isSegment = node.type === "segment";
  const color = SEGMENT_COLORS[node.segment] || "#90a4ae";
  return {
    ...node,
    shape: isSegment ? "box" : "dot",
    size: isSegment ? 28 : 18,
    font: { color: "#111827", size: isSegment ? 16 : 13, face: "Arial" },
    color: {
      background: color,
      border: node.leader ? "#ff8a00" : "#e2e8f0",
      highlight: { background: color, border: "#111827" },
      hover: { background: color, border: "#111827" },
    },
    borderWidth: node.leader ? 3 : 1.5,
  };
}

function buildLegend() {
  const entries = Object.entries(SEGMENT_COLORS)
    .map(([name, color]) => `<li><span class="dot" style="background:${color}"></span>${name}</li>`)
    .join("");
  legendEl.innerHTML = `<strong>图例</strong><ul>${entries}</ul><p>橙色边框=关键主体</p><p>listed=false 表示未上市/机构</p>`;
}

function renderKeyFlowNav() {
  const html = KEY_FLOW_ORDER.map((segment, idx) => {
    const href = `./quantum-segment.html?segment=${encodeURIComponent(segment)}`;
    const link = `<a href="${href}" class="flow-link" data-segment="${segment}">${segment}</a>`;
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

function renderDetails(nodeId) {
  const node = graphData.nodes.find((n) => n.id === nodeId);
  if (!node) return;
  const relationCount = graphData.edges.filter((edge) => edge.from === nodeId || edge.to === nodeId).length;
  const detail = detailsMap[node.id] || {};
  const signal = tradingSignalsMap[node.id] || {};
  const html = [
    `<div><strong>${node.label}</strong></div>`,
    `<div>类型：${node.type === "segment" ? "产业环节" : "主体"}</div>`,
    `<div>所属环节：${node.segment || "-"}</div>`,
    node.type === "company" ? `<div>上市状态：${node.listed ? "已上市" : "未上市/机构"}</div>` : "",
    node.ticker ? `<div>交易代码：${node.ticker}</div>` : "",
    `<div>关联关系数：${relationCount}</div>`,
    detail.route ? `<div>技术路线：${detail.route}</div>` : "",
    detail.region ? `<div>地区：${detail.region}</div>` : "",
    signal.score ? `<div>交易评分：${signal.score}</div>` : "",
    signal.timing ? `<div>交易节奏：${signal.timing}</div>` : "",
    detail.note ? `<div>说明：${detail.note}</div>` : "",
    node.type === "company" ? `<div><a class="flow-link" href="./quantum-segment.html?segment=${encodeURIComponent(node.segment)}">进入该环节独立页</a></div>` : "",
  ]
    .filter(Boolean)
    .join("");
  nodeDetails.classList.remove("empty");
  nodeDetails.innerHTML = html;
}

function filterData() {
  const selectedSegment = segmentSelect.value;
  const leaderFlag = leadersOnly.checked;
  const nodes = graphData.nodes.filter((node) => {
    if (node.type === "segment") return selectedSegment === "all" || node.segment === selectedSegment;
    const segmentOk = selectedSegment === "all" || node.segment === selectedSegment;
    const leaderOk = !leaderFlag || !!node.leader;
    return segmentOk && leaderOk;
  });
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = graphData.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to));
  return {
    nodes: nodes.map(getNodeStyle),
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

function drawNetwork() {
  if (typeof vis === "undefined" || !vis.Network || !vis.DataSet) {
    showGraphError("vis-network 脚本未加载成功。");
    return;
  }
  const filtered = filterData();
  const data = { nodes: new vis.DataSet(filtered.nodes), edges: new vis.DataSet(filtered.edges) };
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
    network.on("click", (params) => {
      if (params.nodes.length === 0) return;
      const node = graphData.nodes.find((item) => item.id === params.nodes[0]);
      if (node && node.type === "segment") {
        window.location.href = `./quantum-segment.html?segment=${encodeURIComponent(node.segment)}`;
        return;
      }
      renderDetails(params.nodes[0]);
    });
  }
}

function setupEvents() {
  segmentSelect.addEventListener("change", drawNetwork);
  leadersOnly.addEventListener("change", drawNetwork);
  showLegend.addEventListener("change", () => {
    legendEl.style.display = showLegend.checked ? "block" : "none";
  });
  resetViewBtn.addEventListener("click", () => {
    segmentSelect.value = "all";
    leadersOnly.checked = false;
    showLegend.checked = true;
    legendEl.style.display = "block";
    nodeDetails.classList.add("empty");
    nodeDetails.textContent = "点击图中节点查看主体信息与标签";
    drawNetwork();
    if (network) network.fit({ animation: true });
  });
  keyFlowNav.addEventListener("click", (event) => {
    const target = event.target.closest("[data-segment]");
    if (!target) return;
    const href = target.getAttribute("href");
    if (href) {
      event.preventDefault();
      window.location.href = href;
    }
  });
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

async function loadData() {
  const [companies, relations, events, details, signals] = await Promise.all([
    loadJson("../data/quantum-companies.json"),
    loadJson("../data/quantum-relations.json"),
    loadJson("../data/quantum-events.json"),
    loadJson("../data/quantum-company-details.json"),
    loadJson("../data/quantum-trading-signals.json"),
  ]);
  graphData = {
    nodes: [...SEGMENT_NODES, ...companies.map((c) => ({ ...c, type: "company" }))],
    edges: relations,
    events,
  };
  detailsMap = details;
  tradingSignalsMap = signals;
}

async function bootstrap() {
  try {
    await loadData();
    sourceStatus.textContent = "数据源：data/quantum-*.json";
  } catch (error) {
    sourceStatus.textContent = "数据源：加载失败，请检查 data/quantum-*.json";
    showGraphError(`数据读取错误：${error.message || "未知错误"}`);
  }
  populateSegments();
  buildLegend();
  renderKeyFlowNav();
  drawNetwork();
  setupEvents();
}

bootstrap();
