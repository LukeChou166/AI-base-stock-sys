"""行情 API：从 Ai-base-stock-sys/backend/data/quote_server.py 移植到 FastAPI。

- GET /api/quotes?codes=600584.SH,usAAPL[&refresh=1]  实时行情（不传 codes 返回自选池）
- GET /api/watchlist                                  当前自选监控池
- GET /api/gold                                       黄金实时价（新浪 COMEX hf_GC 代理）
- GET /api/health                                     健康检查

路由使用同步 def（FastAPI 自动放线程池执行），不阻塞 SSE 事件循环。
缓存逻辑与原 quote_server.py 保持一致（行情默认 5s、黄金 15s TTL）。
"""
from __future__ import annotations

import logging
import re
import sys
import threading
import time
from pathlib import Path

from fastapi import APIRouter, Query

from config import CONFIG

logger = logging.getLogger("ai-stock-web.quotes")

PROJECT_ROOT = Path(CONFIG["project_root"]).resolve()
BACKEND_DATA_DIR = PROJECT_ROOT / "backend" / "data"
WATCHLIST_FILE = str(PROJECT_ROOT / "data" / "realtime-watchlist.json")

logger.info(
    "行情模块初始化: PROJECT_ROOT=%s (存在=%s), BACKEND_DATA_DIR=%s (存在=%s), "
    "WATCHLIST_FILE=%s (存在=%s)",
    PROJECT_ROOT, PROJECT_ROOT.exists(),
    BACKEND_DATA_DIR, BACKEND_DATA_DIR.exists(),
    WATCHLIST_FILE, Path(WATCHLIST_FILE).exists(),
)

# 导入 Ai-base-stock-sys 的行情抓取模块（零依赖标准库实现）
if str(BACKEND_DATA_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DATA_DIR))
try:
    import realtime_quote  # noqa: E402
except ImportError as e:
    logger.error("导入 realtime_quote 失败，请确认 %s/realtime_quote.py 存在: %s", BACKEND_DATA_DIR, e)
    raise

router = APIRouter()

# ---------------------------------------------------------------------------
# 行情缓存：避免页面多次刷新把请求打爆（与原 quote_server.py 一致）
# ---------------------------------------------------------------------------
_CACHE_LOCK = threading.Lock()
_CACHE: dict = {"key": "", "at": 0.0, "data": None}
DEFAULT_CACHE_TTL = 5


def _cached(key: str, ttl: int, builder):
    now = time.time()
    with _CACHE_LOCK:
        if _CACHE["data"] is not None and _CACHE["key"] == key and now - _CACHE["at"] < ttl:
            snapshot = dict(_CACHE["data"])
            snapshot["cached"] = True
            return snapshot

    snapshot = builder()
    snapshot["cached"] = False
    with _CACHE_LOCK:
        _CACHE["key"] = key
        _CACHE["at"] = time.time()
        _CACHE["data"] = {k: v for k, v in snapshot.items() if k != "cached"}
    return snapshot


# ---------------------------------------------------------------------------
# 黄金实时价（新浪）：hq.sinajs.cn 防盗链需服务端带 Referer 代理
# ---------------------------------------------------------------------------
SINA_HF_GC_URL = "https://hq.sinajs.cn/list=hf_GC"
GOLD_CACHE_TTL = 15


def _to_float(text: str) -> float | None:
    try:
        value = float(str(text).strip())
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def _fetch_sina_gold() -> dict:
    raw = realtime_quote._http_get(
        SINA_HF_GC_URL,
        timeout=8,
        referer="https://finance.sina.com.cn/",
        retries=1,
    )
    if not raw:
        raise RuntimeError("新浪黄金接口请求失败")

    text = raw.decode("gb18030", errors="replace")
    matched = re.search(r'hq_str_hf_GC="([^"]*)"', text)
    if not matched:
        raise ValueError(f"新浪黄金接口返回异常：{text[:120]!r}")

    fields = matched.group(1).split(",")
    price = _to_float(fields[0]) if fields else None
    if price is None:
        raise ValueError(f"新浪黄金接口无有效价格：{matched.group(1)!r}")

    prev_settle = _to_float(fields[8]) if len(fields) > 8 else None
    quote_date = (fields[12] if len(fields) > 12 else "").strip()
    quote_clock = (fields[6] if len(fields) > 6 else "").strip()
    return {
        "symbol": "hf_GC",
        "name": (fields[13] if len(fields) > 13 else "纽约黄金").strip() or "纽约黄金",
        "price": price,
        "prevSettle": prev_settle,
        "change": round(price - prev_settle, 2) if prev_settle else None,
        "changePct": round((price - prev_settle) / prev_settle * 100, 2) if prev_settle else None,
        "quoteTime": f"{quote_date} {quote_clock}".strip(),
        "asOf": time.strftime("%Y-%m-%d %H:%M:%S"),
        "source": "sina",
    }


# ---------------------------------------------------------------------------
# 路由
# ---------------------------------------------------------------------------
@router.get("/api/quotes")
def api_quotes(codes: str = Query(""), refresh: str = Query("")):
    codes_raw = codes.strip()
    ttl = 0 if refresh == "1" else DEFAULT_CACHE_TTL

    if codes_raw:
        entries = [c.strip() for c in codes_raw.split(",") if c.strip()]
    else:
        entries = realtime_quote.load_watchlist(WATCHLIST_FILE)

    return _cached(
        key="|".join(e if isinstance(e, str) else str(e.get("ticker", "")) for e in entries),
        ttl=ttl,
        builder=lambda: realtime_quote.build_snapshot(entries),
    )


@router.get("/api/watchlist")
def api_watchlist():
    items = realtime_quote.load_watchlist(WATCHLIST_FILE)
    return {"count": len(items), "items": items}


@router.get("/api/gold")
def api_gold():
    return _cached(key="gold:hf_GC", ttl=GOLD_CACHE_TTL, builder=_fetch_sina_gold)


@router.get("/api/health")
def api_health():
    return {"status": "ok", "time": time.strftime("%Y-%m-%d %H:%M:%S")}
