const SEGMENT_COLORS = {
  减速器: "#3e6ff6",
  伺服控制: "#4c8bff",
  工业本体: "#26a69a",
  移动机器人: "#00acc1",
  服务机器人: "#7e57c2",
  人形机器人: "#ef6c00",
  下游应用: "#8d6e63",
};

const SEGMENT_NODES = [
  { id: "seg_reducer", label: "减速器", type: "segment", segment: "减速器" },
  { id: "seg_control", label: "伺服控制", type: "segment", segment: "伺服控制" },
  { id: "seg_body", label: "工业本体", type: "segment", segment: "工业本体" },
  { id: "seg_mobile", label: "移动机器人", type: "segment", segment: "移动机器人" },
  { id: "seg_service", label: "服务机器人", type: "segment", segment: "服务机器人" },
  { id: "seg_humanoid", label: "人形机器人", type: "segment", segment: "人形机器人" },
  { id: "seg_downstream", label: "下游应用", type: "segment", segment: "下游应用" },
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
let companyDetailsMap = {};
const KEY_FLOW_ORDER = ["减速器", "伺服控制", "工业本体", "移动机器人", "人形机器人", "下游应用"];

function safeNumber(value) {
  return Number.isFinite(value) ? value : 0;
}

function showGraphError(message) {
  if (!graphError) return;
  graphError.classList.remove("hidden");
  graphError.innerHTML = `
    <div><strong>图谱加载失败</strong></div>
    <div>${message}</div>
    <div>排查建议：</div>
    <div>1) 用静态服务启动项目（不要直接 file:// 打开）</div>
    <div>2) 检查 data/robot-*.json 是否存在</div>
    <div>3) 检查 vis-network CDN 是否可访问</div>
  `;
}

function toSegmentLabel(segment) {
  return segment;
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
  legendEl.innerHTML = `<strong>图例</strong><ul>${entries}</ul><p>橙色边框=龙头公司</p><p>listed=false 表示未上市</p>`;
}

function renderKeyFlowNav() {
  const html = KEY_FLOW_ORDER.map((segment, idx) => {
    const href = `./robot-segment.html?segment=${encodeURIComponent(segment)}`;
    const link = `<a href="${href}" class="flow-link" data-segment="${segment}">${toSegmentLabel(segment)}</a>`;
    return idx === KEY_FLOW_ORDER.length - 1 ? link : `${link}<span class="flow-arrow">→</span>`;
  }).join("");
  keyFlowNav.innerHTML = html;
}

function getInitialSegmentFromQuery() {
  const params = new URLSearchParams(window.location.search);
  return params.get("segment") || "all";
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
  if (node.type === "segment") {
    const companies = graphData.nodes.filter((n) => n.type === "company" && n.segment === node.segment);
    const companyRows = companies
      .map((company) => {
        const detail = companyDetailsMap[company.id] || {};
        return `<div><strong>${company.label}</strong>（${company.listed ? "上市" : "未上市"}）<br/>定位：${detail.positioning || "-"}<br/>主营：${(detail.products || []).join(" / ") || "-"}</div>`;
      })
      .join("<hr/>");
    nodeDetails.classList.remove("empty");
    nodeDetails.innerHTML = [
      `<div><strong>${node.label}</strong></div>`,
      `<div>类型：产业环节</div>`,
      `<div>该环节公司数：${companies.length}</div>`,
      `<div>关联关系数：${relationCount}</div>`,
      `<div><strong>公司信息</strong></div>`,
      companyRows || "<div>暂无公司数据</div>",
    ].join("");
    return;
  }

  const detail = companyDetailsMap[node.id] || {};
  const html = [
    `<div><strong>${node.label}</strong></div>`,
    `<div>类型：${node.type === "segment" ? "产业环节" : "公司"}</div>`,
    `<div>所属环节：${node.segment || "-"}</div>`,
    node.ticker ? `<div>交易代码：${node.ticker}</div>` : "",
    node.market ? `<div>市场：${node.market}</div>` : "",
    node.type === "company" ? `<div>上市状态：${node.listed ? "已上市" : "未上市"}</div>` : "",
    `<div>龙头标记：${node.leader ? "是" : "否"}</div>`,
    `<div>关联关系数：${relationCount}</div>`,
    node.tags ? `<div>标签：${node.tags.join(" / ")}</div>` : "",
    detail.positioning ? `<div>公司定位：${detail.positioning}</div>` : "",
    detail.products ? `<div>主营产品：${detail.products.join(" / ")}</div>` : "",
    detail.scenarios ? `<div>主要场景：${detail.scenarios.join(" / ")}</div>` : "",
    detail.note ? `<div>备注：${detail.note}</div>` : "",
    `<div><a class="flow-link" href="./robot-segment.html?segment=${encodeURIComponent(node.segment)}">进入该环节独立页面</a></div>`,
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
    sourceStatus.textContent = "数据源：图谱脚本加载失败";
    return;
  }
  if (!graphData.nodes || graphData.nodes.length === 0) {
    showGraphError("图谱节点为空，可能是数据文件加载失败。");
    return;
  }

  if (graphError) {
    graphError.classList.add("hidden");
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
    network.on("selectNode", (params) => {
      if (params.nodes.length === 0) return;
      const node = graphData.nodes.find((item) => item.id === params.nodes[0]);
      if (node && node.type === "segment") {
        window.location.href = `./robot-segment.html?segment=${encodeURIComponent(node.segment)}`;
        return;
      }
      renderDetails(params.nodes[0]);
    });
    network.on("click", (params) => {
      if (params.nodes.length === 0) return;
      const node = graphData.nodes.find((item) => item.id === params.nodes[0]);
      if (node && node.type === "segment") {
        window.location.href = `./robot-segment.html?segment=${encodeURIComponent(node.segment)}`;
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
    nodeDetails.textContent = "点击图中节点查看公司信息与标签";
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
  const [companies, relations, events, companyDetails] = await Promise.all([
    loadJson("../data/robot-companies.json"),
    loadJson("../data/robot-relations.json"),
    loadJson("../data/robot-events.json"),
    loadJson("../data/robot-company-details.json"),
  ]);
  companyDetailsMap = companyDetails;
  graphData = {
    nodes: [...SEGMENT_NODES, ...companies.map((c) => ({ ...c, type: "company" }))],
    edges: relations,
    events,
  };
}

async function bootstrap() {
  try {
    await loadData();
    sourceStatus.textContent = "数据源：data/robot-*.json";
  } catch (error) {
    sourceStatus.textContent = "数据源：加载失败，请检查 data/robot-*.json";
    showGraphError(`数据读取错误：${error.message || "未知错误"}`);
  }
  populateSegments();
  const initialSegment = getInitialSegmentFromQuery();
  if (initialSegment !== "all") {
    segmentSelect.value = initialSegment;
  }
  buildLegend();
  renderKeyFlowNav();
  drawNetwork();
  if (initialSegment !== "all") {
    const segmentNode = graphData.nodes.find((node) => node.type === "segment" && node.segment === initialSegment);
    if (segmentNode) {
      renderDetails(segmentNode.id);
    }
  }
  setupEvents();
}

bootstrap();
