const reviewList = document.getElementById("reviewList");
const keywordInput = document.getElementById("keywordInput");
const tagInput = document.getElementById("tagInput");
const STORAGE_KEY = "daily_reviews_v1";

function loadReviews() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
  } catch (e) {
    return [];
  }
}

function downloadMarkdown(item) {
  const md = [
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
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `review-${item.date}.md`;
  a.click();
  URL.revokeObjectURL(url);
}

function matchFilter(item, keyword, tag) {
  const k = (keyword || "").trim().toLowerCase();
  const t = (tag || "").trim().toLowerCase();
  const content = [
    item.date,
    item.marketSummary,
    item.strategyPnl,
    item.positions,
    item.mistakes,
    item.improvements,
    item.aiDraft,
    item.finalText,
    (item.tags || []).join(" "),
  ]
    .join(" ")
    .toLowerCase();
  const keywordOk = !k || content.includes(k);
  const tagOk = !t || (item.tags || []).some((x) => `${x}`.toLowerCase().includes(t));
  return keywordOk && tagOk;
}

function renderList() {
  const list = loadReviews()
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .filter((item) => matchFilter(item, keywordInput.value, tagInput.value));
  if (!list.length) {
    reviewList.innerHTML = '<div class="details empty">暂无复盘记录，先新建一条今天的复盘。</div>';
    return;
  }
  reviewList.innerHTML = list
    .map(
      (item) => `
      <article class="company-card">
        <div class="company-head">
          <strong>${item.date}</strong>
          <span class="badge">评分 ${item.score || "-"}</span>
        </div>
        <div>标签：${(item.tags || []).join(" / ") || "-"}</div>
        <div>摘要：${item.marketSummary || "-"}</div>
        <div class="top-gap">
          <a class="flow-link" href="./review-detail.html?date=${encodeURIComponent(item.date)}">查看详情</a>
          <a class="flow-link" href="./review-editor.html?date=${encodeURIComponent(item.date)}">继续编辑</a>
          <button class="btn review-export-btn" data-date="${item.date}">导出MD</button>
        </div>
      </article>
    `
    )
    .join("");
}

reviewList.addEventListener("click", (event) => {
  const btn = event.target.closest(".review-export-btn");
  if (!btn) return;
  const date = btn.getAttribute("data-date");
  const item = loadReviews().find((x) => x.date === date);
  if (!item) return;
  downloadMarkdown(item);
});

keywordInput.addEventListener("input", renderList);
tagInput.addEventListener("input", renderList);

renderList();
