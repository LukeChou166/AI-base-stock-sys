const goldValueEl = document.getElementById("goldValue");
const debtValueEl = document.getElementById("debtValue");
const yieldValueEl = document.getElementById("yieldValue");
const macroStatusEl = document.getElementById("macroStatus");

async function fetchFredLatest(seriesId) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(seriesId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const response = await fetch(url, { signal: controller.signal }).finally(() => clearTimeout(timer));
  if (!response.ok) {
    throw new Error(`Failed to fetch ${seriesId}`);
  }
  const csv = await response.text();
  const lines = csv.trim().split("\n").slice(1);
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const parts = lines[i].split(",");
    if (parts.length < 2) continue;
    const value = Number(parts[1]);
    if (Number.isFinite(value)) {
      return value;
    }
  }
  throw new Error(`No valid value for ${seriesId}`);
}

function formatTrillion(valueBillionOrMillion) {
  return (valueBillionOrMillion / 1000).toFixed(2);
}

async function loadMacroData() {
  try {
    const [gold, debt, yield10y] = await Promise.all([
      fetchFredLatest("GOLDAMGBD228NLBM"),
      fetchFredLatest("GFDEBTN"),
      fetchFredLatest("DGS10"),
    ]);

    goldValueEl.textContent = gold.toFixed(2);
    debtValueEl.textContent = formatTrillion(debt);
    yieldValueEl.textContent = `${yield10y.toFixed(2)}%`;
    macroStatusEl.textContent =
      "数据源：黄金/FRED实时；10Y收益率与美债规模同时接入 MacroMicro 页面";
  } catch (error) {
    console.warn("loadMacroData failed, use fallback:", error);
    await loadMacroFallback();
  }
}

async function loadMacroFallback() {
  try {
    const response = await fetch("../data/macro-fallback.json");
    if (!response.ok) {
      throw new Error("fallback unavailable");
    }
    const data = await response.json();
    goldValueEl.textContent = Number(data.goldUsdPerOz).toFixed(2);
    debtValueEl.textContent = Number(data.usDebtTrillion).toFixed(2);
    yieldValueEl.textContent = `${Number(data.us10yYieldPct).toFixed(2)}%`;
    macroStatusEl.textContent = `数据源：本地快照 ${data.asOf || ""}（在线数值接口不可达）；10Y与美债规模实时图仍来自 MacroMicro`;
  } catch (fallbackError) {
    goldValueEl.textContent = "N/A";
    debtValueEl.textContent = "N/A";
    yieldValueEl.textContent = "见下方图表";
    macroStatusEl.textContent = "数据源：数值接口不可用，请查看下方 MacroMicro 实时图";
  }
}

loadMacroData();
