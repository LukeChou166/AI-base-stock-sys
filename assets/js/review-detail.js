const STORAGE_KEY = "daily_reviews_v1";
const detailEl = document.getElementById("reviewDetail");
const titleEl = document.getElementById("detailTitle");

function getDateParam() {
  const params = new URLSearchParams(window.location.search);
  return params.get("date") || "";
}

function loadReviews() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function render(item) {
  titleEl.textContent = `${item.date} 复盘详情`;
  detailEl.innerHTML = `
    <div><strong>日期：</strong>${item.date}</div>
    <div><strong>标签：</strong>${(item.tags || []).join(" / ") || "-"}</div>
    <div><strong>自评分：</strong>${item.score || "-"}</div>
    <hr />
    <div><strong>市场概览</strong><br/>${item.marketSummary || "-"}</div>
    <div><strong>策略收益与归因</strong><br/>${item.strategyPnl || "-"}</div>
    <div><strong>持仓变化</strong><br/>${item.positions || "-"}</div>
    <div><strong>错误复盘</strong><br/>${item.mistakes || "-"}</div>
    <div><strong>明日改进</strong><br/>${item.improvements || "-"}</div>
    <div><strong>AI 草稿</strong><br/>${item.aiDraft || "-"}</div>
    <div><strong>最终定稿</strong><br/>${item.finalText || "-"}</div>
  `;
}

const date = getDateParam();
const item = loadReviews().find((x) => x.date === date);
if (!item) {
  detailEl.classList.add("empty");
  detailEl.textContent = "未找到该日期复盘记录。";
} else {
  render(item);
}
