const pbocGoldStatusEl = document.getElementById("pbocGoldStatus");
const pbocGoldTableBodyEl = document.getElementById("pbocGoldTableBody");
const pbocGoldChartEl = document.getElementById("pbocGoldChart");
let pbocGoldChart = null;

function toYiCny(ton, cnyPerGram) {
  const cny = ton * 1000000 * cnyPerGram;
  return cny / 100000000;
}

function renderPbocTable(series) {
  const rows = series
    .map((item, idx) => {
      const prev = idx > 0 ? series[idx - 1].holdingsTon : null;
      const delta = prev == null ? "-" : (item.holdingsTon - prev).toFixed(1);
      const rmbYi = toYiCny(item.holdingsTon, item.goldRmbPerGram).toFixed(0);
      return `
        <tr>
          <td>${item.month}</td>
          <td>${item.holdingsTon.toFixed(1)}</td>
          <td>${delta === "-" ? "-" : `${Number(delta) >= 0 ? "+" : ""}${delta}`}</td>
          <td>${item.goldRmbPerGram.toFixed(1)}</td>
          <td>${rmbYi}</td>
        </tr>
      `;
    })
    .join("");
  pbocGoldTableBodyEl.innerHTML = rows;
}

function renderPbocChart(series) {
  if (typeof Chart === "undefined" || !pbocGoldChartEl) return;
  if (pbocGoldChart) pbocGoldChart.destroy();
  pbocGoldChart = new Chart(pbocGoldChartEl, {
    type: "line",
    data: {
      labels: series.map((item) => item.month),
      datasets: [
        {
          label: "黄金持仓(吨)",
          data: series.map((item) => item.holdingsTon),
          borderColor: "#2563eb",
          yAxisID: "y",
          tension: 0.2,
        },
        {
          label: "折算人民币(亿元)",
          data: series.map((item) => toYiCny(item.holdingsTon, item.goldRmbPerGram)),
          borderColor: "#d97706",
          yAxisID: "y1",
          tension: 0.2,
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        title: { display: true, text: "央行黄金持仓与人民币折算规模（月度）" },
      },
      scales: {
        y: { position: "left" },
        y1: { position: "right", grid: { drawOnChartArea: false } },
      },
    },
  });
}

async function loadPbocGoldPanel() {
  try {
    const response = await fetch("../data/pboc-gold-monthly.json");
    if (!response.ok) throw new Error("pboc gold data missing");
    const data = await response.json();
    const series = (data.series || []).slice(-36);
    renderPbocTable(series);
    renderPbocChart(series);
    const ref = data.officialReference ? ` 官方核对：${data.officialReference}` : "";
    pbocGoldStatusEl.textContent = `数据源：${data.source || "本地"}；${data.note || ""}${ref}`;
  } catch (error) {
    pbocGoldStatusEl.textContent = "数据源：加载失败，请检查 data/pboc-gold-monthly.json";
    pbocGoldTableBodyEl.innerHTML = '<tr><td colspan="5">未能加载央行黄金月度数据</td></tr>';
  }
}

loadPbocGoldPanel();
