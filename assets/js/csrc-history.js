const csrcList = document.getElementById("csrcList");
const csrcDetail = document.getElementById("csrcDetail");
const csrcTimeline = document.getElementById("csrcTimeline");

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

function renderCard(item) {
  return `
    <article class="company-card" data-id="${item.id}">
      <div class="company-head">
        <strong>${item.name}</strong>
        <span class="badge">${item.tenure}</span>
      </div>
      <div>任期：${item.tenure}</div>
    </article>
  `;
}

function renderDetail(item) {
  const notes = (item.notes || []).map((n) => `<li>${n}</li>`).join("");
  csrcDetail.classList.remove("empty");
  csrcDetail.innerHTML = `
    <div class="quote-head">
      <strong>${item.name}</strong>
      <span>${item.tenure}</span>
    </div>
    <div><strong>任期：</strong>${item.tenure}</div>
    <div><strong>后续情况/结局：</strong>${item.outcome || "-"}</div>
    <div><strong>补充说明：</strong></div>
    <ul>${notes || "<li>-</li>"}</ul>
  `;
}

function renderTimeline(list) {
  const minYear = Math.min(...list.map((item) => Number(item.periodStart)));
  const maxYear = Math.max(...list.map((item) => Number(item.periodEnd)));
  const total = Math.max(1, maxYear - minYear + 1);
  const rows = list
    .map((item) => {
      const start = Number(item.periodStart);
      const end = Number(item.periodEnd);
      const left = ((start - minYear) / total) * 100;
      const width = (Math.max(1, end - start + 1) / total) * 100;
      return `
        <div class="csrc-row" data-id="${item.id}">
          <div class="csrc-name">${item.name}</div>
          <div class="csrc-track">
            <div class="csrc-bar" style="left:${left}%;width:${width}%;" title="${item.tenure}"></div>
          </div>
          <div class="csrc-tenure">${item.tenure}</div>
        </div>
      `;
    })
    .join("");

  csrcTimeline.innerHTML = `
    <div class="csrc-axis">时间范围：${minYear} - ${maxYear}</div>
    <div class="csrc-rows">${rows}</div>
  `;
}

async function initPage() {
  const list = await loadJson("../data/csrc-chairs.json");
  renderTimeline(list);
  csrcList.innerHTML = list.map(renderCard).join("");
  csrcTimeline.addEventListener("click", (event) => {
    const row = event.target.closest(".csrc-row");
    if (!row) return;
    const id = row.getAttribute("data-id");
    const item = list.find((one) => one.id === id);
    if (!item) return;
    renderDetail(item);
  });
  csrcList.addEventListener("click", (event) => {
    const card = event.target.closest(".company-card");
    if (!card) return;
    const id = card.getAttribute("data-id");
    const item = list.find((row) => row.id === id);
    if (!item) return;
    renderDetail(item);
  });
}

initPage().catch(() => {
  csrcDetail.classList.remove("empty");
  csrcDetail.textContent = "数据加载失败，请检查 data/csrc-chairs.json。";
});
