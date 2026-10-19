const STORAGE_KEY = "daily_reviews_v1";
const statusEl = document.getElementById("editorStatus");
const fields = {
  date: document.getElementById("date"),
  marketSummary: document.getElementById("marketSummary"),
  strategyPnl: document.getElementById("strategyPnl"),
  positions: document.getElementById("positions"),
  mistakes: document.getElementById("mistakes"),
  improvements: document.getElementById("improvements"),
  aiDraft: document.getElementById("aiDraft"),
  finalText: document.getElementById("finalText"),
  tags: document.getElementById("tags"),
  score: document.getElementById("score"),
};

function todayStr() {
  const d = new Date();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

function getQueryDate() {
  const params = new URLSearchParams(window.location.search);
  return params.get("date");
}

function loadReviews() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function saveReviews(list) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

function fillForm(item) {
  fields.date.value = item.date || todayStr();
  fields.marketSummary.value = item.marketSummary || "";
  fields.strategyPnl.value = item.strategyPnl || "";
  fields.positions.value = item.positions || "";
  fields.mistakes.value = item.mistakes || "";
  fields.improvements.value = item.improvements || "";
  fields.aiDraft.value = item.aiDraft || "";
  fields.finalText.value = item.finalText || "";
  fields.tags.value = (item.tags || []).join(", ");
  fields.score.value = item.score || "";
}

function collectForm() {
  return {
    date: fields.date.value,
    marketSummary: fields.marketSummary.value,
    strategyPnl: fields.strategyPnl.value,
    positions: fields.positions.value,
    mistakes: fields.mistakes.value,
    improvements: fields.improvements.value,
    aiDraft: fields.aiDraft.value,
    finalText: fields.finalText.value,
    tags: fields.tags.value
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    score: Number(fields.score.value) || null,
    updatedAt: new Date().toISOString(),
  };
}

function toMarkdown(item) {
  return [
    `# ${item.date} 每日复盘`,
    "",
    `- 标签：${(item.tags || []).join(", ") || "-"}`,
    `- 自评分：${item.score || "-"}`,
    "",
    "## 市场概览",
    item.marketSummary || "-",
    "",
    "## 策略收益与归因",
    item.strategyPnl || "-",
    "",
    "## 持仓变化",
    item.positions || "-",
    "",
    "## 错误复盘",
    item.mistakes || "-",
    "",
    "## 明日改进",
    item.improvements || "-",
    "",
    "## AI 草稿",
    item.aiDraft || "-",
    "",
    "## 最终定稿",
    item.finalText || "-",
    "",
  ].join("\n");
}

function saveCurrent() {
  const item = collectForm();
  if (!item.date) {
    statusEl.textContent = "请先选择日期。";
    return;
  }
  const list = loadReviews();
  const idx = list.findIndex((x) => x.date === item.date);
  if (idx >= 0) list[idx] = item;
  else list.push(item);
  saveReviews(list);
  statusEl.textContent = `已保存：${item.date}`;
}

function buildAiDraft() {
  const text = [
    `【${fields.date.value || todayStr()} 复盘草稿】`,
    "",
    "1) 市场概览：今天指数/板块表现如何？主线是什么？",
    "2) 交易结果：策略收益、超额来源、是否符合预期。",
    "3) 持仓变化：增减仓逻辑、风险暴露变化。",
    "4) 错误复盘：执行偏差/风控失误/认知偏差。",
    "5) 明日计划：观察信号、候选标的、触发条件。",
  ].join("\n");
  fields.aiDraft.value = text;
  statusEl.textContent = "已生成 AI 草稿模板，可继续人工修改。";
}

function exportCurrentMarkdown() {
  const item = collectForm();
  if (!item.date) {
    statusEl.textContent = "请先选择日期，再导出。";
    return;
  }
  const blob = new Blob([toMarkdown(item)], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `review-${item.date}.md`;
  a.click();
  URL.revokeObjectURL(url);
  statusEl.textContent = `已导出 Markdown：review-${item.date}.md`;
}

document.getElementById("saveBtn").addEventListener("click", saveCurrent);
document.getElementById("fillAiDraftBtn").addEventListener("click", buildAiDraft);
document.getElementById("exportBtn").addEventListener("click", exportCurrentMarkdown);

const d = getQueryDate() || todayStr();
const record = loadReviews().find((x) => x.date === d) || { date: d };
fillForm(record);
