const dateRangeEl = document.getElementById("dateRange");
const companyFilterEl = document.getElementById("companyFilter");
const eventTypeFilterEl = document.getElementById("eventTypeFilter");
const calendarStatusEl = document.getElementById("calendarStatus");
const calendarBoardEl = document.getElementById("calendarBoard");
const calendarDetailEl = document.getElementById("calendarDetail");

let calendarData = { updatedAt: "", events: [] };
let calendarLog = { lastStatus: "-", lastRunAt: "-", message: "-" };

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Failed to load ${path}`);
  return response.json();
}

function normalizeDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00`);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function inRange(dateStr, range) {
  const target = normalizeDate(dateStr);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "all") return true;
  if (range === "today") return target.getTime() === today.getTime();
  if (range === "7d") {
    const end = new Date(today);
    end.setDate(end.getDate() + 7);
    return target >= today && target <= end;
  }
  if (range === "month") {
    return target.getFullYear() === today.getFullYear() && target.getMonth() === today.getMonth();
  }
  return true;
}

function populateCompanyFilter() {
  const companies = [...new Set((calendarData.events || []).map((e) => e.companyName).filter(Boolean))];
  companyFilterEl.innerHTML = '<option value="all">全部公司</option>';
  companies.forEach((companyName) => {
    const opt = document.createElement("option");
    opt.value = companyName;
    opt.textContent = companyName;
    companyFilterEl.appendChild(opt);
  });
}

function filterEvents() {
  return (calendarData.events || [])
    .filter((item) => inRange(item.date, dateRangeEl.value))
    .filter((item) => companyFilterEl.value === "all" || item.companyName === companyFilterEl.value)
    .filter((item) => eventTypeFilterEl.value === "all" || item.eventType === eventTypeFilterEl.value)
    .sort((a, b) => (a.date > b.date ? 1 : -1));
}

function renderDetail(item) {
  calendarDetailEl.classList.remove("empty");
  calendarDetailEl.innerHTML = `
    <div class="quote-head">
      <strong>${item.title || "-"}</strong>
      <span>${item.date || "-"}</span>
    </div>
    <div><strong>公司：</strong>${item.companyName || "-"} (${item.ticker || "-"})</div>
    <div><strong>市场：</strong>${item.market || "-"}</div>
    <div><strong>类型：</strong>${item.eventType || "-"}</div>
    <div><strong>重要度：</strong>${item.importance || "-"}</div>
    <div><strong>摘要：</strong>${item.summary || "-"}</div>
    <div><strong>标签：</strong>${(item.tags || []).join(" / ") || "-"}</div>
  `;
}

function groupEventsByDate(list) {
  return list.reduce((acc, item) => {
    if (!acc[item.date]) acc[item.date] = [];
    acc[item.date].push(item);
    return acc;
  }, {});
}

function renderDayDetail(date, items) {
  calendarDetailEl.classList.remove("empty");
  const rows = (items || [])
    .map(
      (item) => `
      <div class="calendar-day-event">
        <div class="quote-head">
          <strong>${item.title || "-"}</strong>
          <span>${item.eventType || "-"}</span>
        </div>
        <div><strong>公司：</strong>${item.companyName || "-"} (${item.ticker || "-"})</div>
        <div><strong>重要度：</strong>${item.importance || "-"}</div>
        <div><strong>摘要：</strong>${item.summary || "-"}</div>
      </div>
    `
    )
    .join("");
  calendarDetailEl.innerHTML = `<div><strong>${date}</strong> 当天事件（${items.length}）</div>${rows}`;
}

function renderBoard() {
  const list = filterEvents();
  if (!list.length) {
    calendarBoardEl.innerHTML = '<div class="details empty">当前筛选条件下无事件。</div>';
    return;
  }
  const grouped = groupEventsByDate(list);
  const days = Object.keys(grouped).sort((a, b) => (a > b ? 1 : -1));
  calendarBoardEl.innerHTML = days
    .map((date) => {
      const items = grouped[date];
      const eventsHtml = items
        .map((item) => `<div class="calendar-event-chip">${item.companyName}：${item.title}</div>`)
        .join("");
      return `
        <article class="calendar-day-card" data-date="${date}">
          <div class="calendar-day-head">
            <strong>${date}</strong>
            <span class="badge">${items.length}件</span>
          </div>
          <div class="calendar-day-list">${eventsHtml}</div>
        </article>
      `;
    })
    .join("");
}

function bindEvents() {
  [dateRangeEl, companyFilterEl, eventTypeFilterEl].forEach((el) => {
    el.addEventListener("change", renderBoard);
  });
  calendarBoardEl.addEventListener("click", (event) => {
    const card = event.target.closest(".calendar-day-card");
    if (!card) return;
    const date = card.getAttribute("data-date");
    const items = filterEvents().filter((e) => e.date === date);
    if (!items.length) return;
    renderDayDetail(date, items);
  });
}

async function initPage() {
  const [data, log] = await Promise.all([
    loadJson("../data/investment-calendar.json"),
    loadJson("../data/investment-calendar-log.json"),
  ]);
  calendarData = data;
  calendarLog = log;
  calendarStatusEl.textContent = `最近更新时间：${calendarData.updatedAt || "-"}；最近状态：${calendarLog.lastStatus || "-"}（${calendarLog.lastRunAt || "-"}）`;
  populateCompanyFilter();
  renderBoard();
  bindEvents();
}

initPage().catch(() => {
  calendarStatusEl.textContent = "加载失败，请检查 data/investment-calendar.json";
  calendarBoardEl.innerHTML = '<div class="details empty">日历数据加载失败。</div>';
});
