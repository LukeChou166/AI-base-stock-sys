#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ai-base-stock-sys 实时行情抓取（Python / 仅依赖标准库）。

设计借鉴 go-stock（`backend/data/stock_data_api.go`）的多源聚合思路：
  - 主源：腾讯行情 `https://qt.gtimg.cn/q=<symbol>`（与本项目 `assets/js/segment.js` 同源，支持 A/HK/US）
  - 备源 1：东方财富 push2 `https://push2.eastmoney.com/api/qt/stock/get`（借鉴 `assets/js/quant-metrics.js`）
  - 备源 2：新浪行情 `https://hq.sinajs.cn/list=<symbol>`（go-stock 中用于美股/指数的同源思路）
  - 代码归一化：支持 `600584.SH` / `0700.HK` / `AAPL` / `sh600584` / `usAAPL` 等写法
  - 批量请求 + 并发兜底 + 快照落盘（前端可直接读取快照兜底）

用法：
  python3 backend/data/realtime_quote.py                          # 抓取自选池并写入快照
  python3 backend/data/realtime_quote.py --codes 600584.SH,usAAPL  # 临时抓取指定代码
  python3 backend/data/realtime_quote.py --print --codes sh000001  # 只打印不落盘
  python3 backend/data/realtime_quote.py --loop --interval 60      # 常驻轮询刷新快照
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import logging
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

# ---------------------------------------------------------------------------
# 路径：backend/data/ -> 项目根目录
# ---------------------------------------------------------------------------
BACKEND_DATA_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BACKEND_DATA_DIR, "..", ".."))
DATA_DIR = os.path.join(PROJECT_ROOT, "data")
WATCHLIST_FILE = os.path.join(DATA_DIR, "realtime-watchlist.json")
SNAPSHOT_FILE = os.path.join(DATA_DIR, "realtime-quotes.json")

# ---------------------------------------------------------------------------
# 数据源
# ---------------------------------------------------------------------------
TENCENT_QUOTE_URL = "https://qt.gtimg.cn/q="
EASTMONEY_QUOTE_URL = "https://push2.eastmoney.com/api/qt/stock/get"
EASTMONEY_FIELDS = (
    "f43,f44,f45,f46,f47,f48,f50,f51,f52,f57,f58,f60,"
    "f116,f117,f168,f169,f170"
)

DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept": "*/*",
    "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
}
REFERERS = {
    "tencent": "https://gu.qq.com/",
    "eastmoney": "https://quote.eastmoney.com/",
    "sina": "https://finance.sina.com.cn/",
}

# 单次批量查询的 symbol 数量上限，避免 URL 过长
BATCH_SIZE = 30
DEFAULT_TIMEOUT = 8
DEFAULT_RETRIES = 1

logger = logging.getLogger("realtime_quote")


# ---------------------------------------------------------------------------
# 工具函数
# ---------------------------------------------------------------------------
def _http_get(
    url: str,
    timeout: int = DEFAULT_TIMEOUT,
    referer: Optional[str] = None,
    retries: int = DEFAULT_RETRIES,
) -> Optional[bytes]:
    """带重试的 GET，失败返回 None（不抛异常，保证上层可继续兜底）。"""
    headers = dict(DEFAULT_HEADERS)
    if referer:
        headers["Referer"] = referer
    for attempt in range(retries + 1):
        request = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                return response.read()
        except (urllib.error.URLError, urllib.error.HTTPError, OSError) as exc:
            logger.debug("请求失败(%s/%s) %s: %s", attempt + 1, retries + 1, url, exc)
            if attempt < retries:
                time.sleep(0.3 * (attempt + 1))
    return None


def _to_float(value: Any) -> Optional[float]:
    """字符串转 float，空值/非法值返回 None。"""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "")
    if not text or text in {"-", "--", ""}:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _round(value: Optional[float], digits: int = 4) -> Optional[float]:
    return None if value is None else round(value, digits)


def _chunks(items: Sequence[str], size: int) -> Iterable[Sequence[str]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


# ---------------------------------------------------------------------------
# 代码归一化
# ---------------------------------------------------------------------------
def _a_share_prefix(code: str) -> str:
    """6 位 A 股代码 -> 腾讯市场前缀。"""
    if code.startswith(("6", "9")):
        return "sh"
    if code.startswith(("0", "2", "3")):
        return "sz"
    if code.startswith(("4", "8")):
        return "bj"
    return "sh"


def to_tencent_symbol(code: str, market: Optional[str] = None) -> Optional[str]:
    """把各种写法统一成腾讯 symbol（sh600584 / sz002371 / hk00700 / usAAPL / bj830799）。

    支持输入：
      - 600584.SH / 002371.SZ / 830799.BJ / 0700.HK / AAPL.O / AAPL.US
      - 600584（纯 6 位 A 股代码）、0700（纯港股代码）、AAPL（纯美股代码）
      - 已带前缀的 sh600584 / usAAPL / hkHSI
      - 配合 market 字段（CN / HK / US），与 `data/calendar_companies.json` 的 {ticker, market} 兼容
    """
    raw = (code or "").strip().upper().replace(" ", "")
    if not raw:
        return None
    if raw.startswith("V_"):
        raw = raw[2:]

    # 1) 已是腾讯格式（含指数：sh000001 / hkHSI / usIXIC）
    matched = re.fullmatch(r"(SH|SZ|BJ|HK|US)([0-9A-Z]{3,10})", raw)
    if matched:
        prefix, body = matched.group(1), matched.group(2)
        body = re.sub(r"\.(OQ|O|N)$", "", body)
        return prefix.lower() + (body.upper() if prefix == "US" else body)

    # 2) 带交易所后缀
    matched = re.fullmatch(r"([0-9A-Z]{1,10})\.(SH|SZ|BJ|SS|HK|US|O|OQ|N)", raw)
    if matched:
        body, suffix = matched.group(1), matched.group(2)
        if suffix in ("SH", "SS"):
            return "sh" + body
        if suffix == "SZ":
            return "sz" + body
        if suffix == "BJ":
            return "bj" + body
        if suffix == "HK":
            return "hk" + body.zfill(5)
        return "us" + body

    # 3) 纯数字代码
    if re.fullmatch(r"[0-9]{6}", raw):
        return _a_share_prefix(raw) + raw
    if re.fullmatch(r"[0-9]{1,5}", raw):
        return "hk" + raw.zfill(5)

    # 4) 纯字母代码
    if re.fullmatch(r"[A-Z.]{1,8}", raw):
        return "us" + raw

    # 5) 依赖 market 字段兜底
    market_key = (market or "").strip().upper()
    if market_key == "US":
        return "us" + raw
    if market_key == "HK":
        return "hk" + raw.zfill(5)
    if market_key in ("CN", "SH", "SZ", "BJ", "SS"):
        return _a_share_prefix(raw) + raw
    return None


def to_display_code(symbol: str) -> str:
    """腾讯 symbol -> 展示代码（600584.SH / 00700.HK / AAPL / 830799.BJ / IXIC / HSI）。"""
    if not symbol:
        return ""
    if is_index(symbol):
        # 指数直接展示代码本身：usIXIC -> IXIC、hkHSI -> HSI、sh000001 -> 000001
        return symbol[2:] if symbol[:2].upper() in ("US", "HK") else symbol
    prefix, body = symbol[:2].lower(), symbol[2:]
    if prefix in ("sh", "sz", "bj"):
        return f"{body}.{prefix.upper()}"
    if prefix == "hk":
        return f"{body}.HK"
    if prefix == "us":
        return body
    return symbol


def to_eastmoney_secid(symbol: str) -> Optional[str]:
    """腾讯 symbol -> 东方财富 secid（A 股 1./0.，港股 116.，美股 105/106/107 需枚举）。"""
    if not symbol:
        return None
    prefix, body = symbol[:2].lower(), symbol[2:]
    if prefix == "sh":
        return f"1.{body}"
    if prefix in ("sz", "bj"):
        return f"0.{body}"
    if prefix == "hk":
        return f"116.{body}"
    return None


# 指数代码：成交量/成交额口径与个股不同，不做单位换算
INDEX_CODES = {
    "sh000001", "sh000300", "sh000905", "sh000688",
    "sz399001", "sz399006", "sz399005",
    "hkHSI", "usIXIC", "usDJI", "usINX",
}


def market_of(symbol: str) -> str:
    prefix = symbol[:2].lower()
    if prefix in ("sh", "sz", "bj"):
        return "CN"
    if prefix == "hk":
        return "HK"
    if prefix == "us":
        return "US"
    return "OTHER"


def is_index(symbol: str) -> bool:
    return symbol in INDEX_CODES


def _normalize_units(quote: Dict[str, Any], source: str) -> Dict[str, Any]:
    """统一单位：成交量->股，成交额->元。

    腾讯 A 股返回「手 / 万元」，需要换算；新浪与东方财富直接返回「股 / 元」，无需换算。
    """
    if is_index(quote.get("symbol", "")):
        # 指数的成交量/成交额/换手率/量比/市值口径在不同市场不统一（腾讯的港股、美股指数返回值
        # 甚至会把成交量当成成交额），除 A 股指数外一律置空，避免展示误导性数字
        raw_amount = quote.get("amount")
        quote["volume"] = None
        quote["amount"] = None
        quote["turnoverRate"] = None
        quote["volumeRatio"] = None
        quote["circulatingMarketCap"] = None
        quote["totalMarketCap"] = None
        if source == "tencent" and quote.get("market") == "CN" and raw_amount is not None:
            # 腾讯 A 股指数成交额单位为万元
            quote["amount"] = _round(raw_amount * 1e4, 2)
        return quote

    if source == "tencent" and quote.get("market") == "CN":
        if quote.get("volume") is not None:
            quote["volume"] = _round(quote["volume"] * 100, 2)
        if quote.get("amount") is not None:
            quote["amount"] = _round(quote["amount"] * 1e4, 2)
    return quote


def currency_of(symbol: str) -> str:
    return {"CN": "CNY", "HK": "HKD", "US": "USD"}.get(market_of(symbol), "")


# ---------------------------------------------------------------------------
# 腾讯行情解析
# ---------------------------------------------------------------------------
def _pick_quote_time(fields: Sequence[str]) -> Optional[str]:
    """腾讯行情时间字段在不同市场位置略有差异，这里按格式识别。"""
    for index in range(28, min(len(fields), 34)):
        text = (fields[index] or "").strip()
        if re.fullmatch(r"\d{14}", text):
            return f"{text[0:4]}-{text[4:6]}-{text[6:8]} {text[8:10]}:{text[10:12]}:{text[12:14]}"
        if re.fullmatch(r"\d{4}/\d{2}/\d{2} \d{2}:\d{2}:\d{2}", text):
            return text.replace("/", "-")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}", text):
            return text
    return None


def parse_tencent_quote(payload: str, fallback_symbol: str = "") -> Optional[Dict[str, Any]]:
    """解析腾讯行情 `~` 分隔串。

    关键下标（与 go-stock `ParseTxStockData` 注释一致，原始 split 未丢弃空字段）：
      1 名称 / 2 代码 / 3 现价 / 4 昨收 / 5 今开 / 33 最高 / 34 最低
      36 成交量 / 37 成交额 / 38 换手率 / 44 流通市值 / 45 总市值 / 49 量比
    """
    if not payload:
        return None
    fields = payload.split("~")
    if len(fields) < 6:
        return None

    name = (fields[1] or "").strip()
    code_body = (fields[2] or "").strip()
    price = _to_float(fields[3])
    if price is None or price <= 0:
        return None

    prev_close = _to_float(fields[4]) or price
    open_price = _to_float(fields[5])
    change = price - prev_close
    change_pct = (change / prev_close * 100) if prev_close else 0.0

    # 代码：优先用返回体里的纯代码 + 前缀推导市场
    if fallback_symbol:
        symbol = fallback_symbol
    elif re.fullmatch(r"\d{6}", code_body):
        symbol = _a_share_prefix(code_body) + code_body
    elif re.fullmatch(r"[A-Z]{1,8}", code_body):
        symbol = "us" + code_body
    else:
        symbol = "hk" + code_body.zfill(5)

    quote = {
        "code": to_display_code(symbol),
        "symbol": symbol,
        "name": name or to_display_code(symbol),
        "market": market_of(symbol),
        "currency": currency_of(symbol),
        "isIndex": is_index(symbol),
        "price": _round(price, 4),
        "prevClose": _round(prev_close, 4),
        "open": _round(open_price, 4),
        "high": _round(_to_float(fields[33]) if len(fields) > 33 else None, 4),
        "low": _round(_to_float(fields[34]) if len(fields) > 34 else None, 4),
        "change": _round(change, 4),
        "changePct": _round(change_pct, 4),
        "volume": _round(_to_float(fields[36]) if len(fields) > 36 else None, 2),
        "amount": _round(_to_float(fields[37]) if len(fields) > 37 else None, 2),
        "turnoverRate": _round(_to_float(fields[38]) if len(fields) > 38 else None, 4),
        "circulatingMarketCap": _round(_to_float(fields[44]) if len(fields) > 44 else None, 2),
        "totalMarketCap": _round(_to_float(fields[45]) if len(fields) > 45 else None, 2),
        "volumeRatio": _round(_to_float(fields[49]) if len(fields) > 49 else None, 4),
        "quoteTime": _pick_quote_time(fields),
        "source": "tencent",
    }
    return _normalize_units(quote, "tencent")


def fetch_tencent_quotes(
    symbols: Sequence[str],
    timeout: int = DEFAULT_TIMEOUT,
    retries: int = DEFAULT_RETRIES,
) -> Dict[str, Dict[str, Any]]:
    """批量请求腾讯行情，返回 {symbol: quote}。"""
    symbols = [s for s in symbols if s]
    if not symbols:
        return {}

    result: Dict[str, Dict[str, Any]] = {}
    for chunk in _chunks(symbols, BATCH_SIZE):
        url = TENCENT_QUOTE_URL + urllib.parse.quote(",".join(chunk))
        logger.info(f"fetch_tencent_quotes url: {url}")
        raw = _http_get(url, timeout=timeout, referer=REFERERS["tencent"], retries=retries)
        if not raw:
            continue
        text = raw.decode("gb18030", errors="replace")
        for line in text.split(";"):
            line = line.strip()
            if "=" not in line:
                continue
            key, payload = line.split("=", 1)
            payload = payload.strip().strip('"').strip("'")
            if not payload:
                continue
            # key 形如 v_sh600584 / v_r_hk00700 / v_usAAPL（美股代码大小写有意义，不能统一小写）
            fallback_symbol = re.sub(r"^v_(r_)?", "", key.strip())
            quote = parse_tencent_quote(payload, fallback_symbol)
            if quote:
                result[quote["symbol"]] = quote
    return result


# ---------------------------------------------------------------------------
# 东方财富兜底
# ---------------------------------------------------------------------------
# push2 接口在 fltt=2 下已直接返回常规小数（实测 56.34 / 343.46），无需再放大或缩小


def fetch_eastmoney_quote(
    symbol: str,
    timeout: int = DEFAULT_TIMEOUT,
    retries: int = DEFAULT_RETRIES,
) -> Optional[Dict[str, Any]]:
    """单个 symbol 的东方财富兜底查询（美股会依次尝试 105/106/107 市场前缀）。"""
    secids: List[str] = []
    secid = to_eastmoney_secid(symbol)
    if secid:
        secids.append(secid)
    elif symbol.startswith("us"):
        # 105 纽交所 / 106 纳斯达克 / 107 美交所：无法确定交易所时依次尝试
        secids = [f"{market}.{symbol[2:]}" for market in (105, 106, 107)]
    if not secids:
        return None

    for candidate in secids:
        params = urllib.parse.urlencode(
            {
                "secid": candidate,
                "fields": EASTMONEY_FIELDS,
                "fltt": "2",
                "invt": "2",
                "ut": "fa5fd1943c7b386f172d6893dbfba10b",
            }
        )
        raw = _http_get(
            f"{EASTMONEY_QUOTE_URL}?{params}",
            timeout=timeout,
            referer=REFERERS["eastmoney"],
            retries=retries,
        )
        if not raw:
            continue
        try:
            payload = json.loads(raw.decode("utf-8", errors="replace"))
        except (ValueError, UnicodeDecodeError):
            continue
        data = payload.get("data") if isinstance(payload, dict) else None
        if not isinstance(data, dict):
            continue

        price = _to_float(data.get("f43"))
        if price is None or price <= 0:
            continue
        prev_close = _to_float(data.get("f60")) or price
        change = price - prev_close
        quote = {
            "code": to_display_code(symbol),
            "symbol": symbol,
            "name": (data.get("f58") or "").strip() or to_display_code(symbol),
            "market": market_of(symbol),
            "currency": currency_of(symbol),
            "isIndex": is_index(symbol),
            "price": _round(price, 4),
            "prevClose": _round(prev_close, 4),
            "open": _round(_to_float(data.get("f46")), 4),
            "high": _round(_to_float(data.get("f44")), 4),
            "low": _round(_to_float(data.get("f45")), 4),
            "change": _round(change, 4),
            "changePct": _round(change / prev_close * 100, 4) if prev_close else 0.0,
            "volume": _round(_to_float(data.get("f47")), 2),
            "amount": _round(_to_float(data.get("f48")), 2),
            "turnoverRate": _round(_to_float(data.get("f168")), 4),
            "circulatingMarketCap": _round((_to_float(data.get("f117")) or 0) / 1e8, 2)
            if data.get("f117") is not None
            else None,
            "totalMarketCap": _round((_to_float(data.get("f116")) or 0) / 1e8, 2)
            if data.get("f116") is not None
            else None,
            "volumeRatio": _round(_to_float(data.get("f50")), 4),
            "quoteTime": None,
            "source": "eastmoney",
        }
        return _normalize_units(quote, "eastmoney")
    return None


# ---------------------------------------------------------------------------
# 新浪兜底（腾讯与东方财富都取不到时的最后手段，单位已是 股 / 元）
# ---------------------------------------------------------------------------
def _sina_list_name(symbol: str) -> Optional[str]:
    prefix, body = symbol[:2].lower(), symbol[2:]
    if prefix == "us":
        return "gb_" + body.lower()
    if prefix == "hk":
        return "rt_hk" + body
    if prefix in ("sh", "sz", "bj"):
        return symbol.lower()
    return None


def fetch_sina_quote(
    symbol: str,
    timeout: int = DEFAULT_TIMEOUT,
    retries: int = DEFAULT_RETRIES,
) -> Optional[Dict[str, Any]]:
    """单个 symbol 的新浪行情查询。

    A 股：名称,今开,昨收,现价,最高,最低,买一,卖一,成交量(股),成交额(元),...,日期,时间
    港股：英文名,中文名,今开,昨收,最高,最低,现价,涨跌,涨跌幅,...,成交额,成交量,...,日期,时间
    美股：名称,现价,涨跌幅,时间,涨跌额,开盘,最高,最低,52周高,52周低,成交量,平均成交量,总市值,...
    """
    list_name = _sina_list_name(symbol)
    if not list_name:
        return None

    url = "https://hq.sinajs.cn/list=" + urllib.parse.quote(list_name)
    raw = _http_get(url, timeout=timeout, referer=REFERERS["sina"], retries=retries)
    if not raw:
        return None

    text = raw.decode("gb18030", errors="replace")
    matched = re.search(r'"([^"]*)"', text)
    if not matched:
        return None
    payload = matched.group(1).strip()
    if not payload:
        return None
    fields = payload.split(",")
    if len(fields) < 10:
        return None

    market = market_of(symbol)
    if market == "US":
        if len(fields) < 13:
            return None
        price = _to_float(fields[1])
        if price is None or price <= 0:
            return None
        change = _to_float(fields[4]) or 0.0
        prev_close = price - change
        quote = {
            "price": price,
            "prevClose": _round(prev_close, 4),
            "open": _round(_to_float(fields[5]), 4),
            "high": _round(_to_float(fields[6]), 4),
            "low": _round(_to_float(fields[7]), 4),
            "change": _round(change, 4),
            "changePct": _round(_to_float(fields[2]), 4),
            "volume": _round(_to_float(fields[10]), 2),
            "amount": None,
            "turnoverRate": None,
            "circulatingMarketCap": None,
            "totalMarketCap": _round((_to_float(fields[12]) or 0) / 1e8, 2),
            "volumeRatio": None,
            "quoteTime": (fields[3] or "").strip() or None,
        }
        name = (fields[0] or "").strip()
    elif market == "HK":
        if len(fields) < 19:
            return None
        price = _to_float(fields[6])
        if price is None or price <= 0:
            return None
        prev_close = _to_float(fields[3]) or price
        change = price - prev_close
        quote = {
            "price": _round(price, 4),
            "prevClose": _round(prev_close, 4),
            "open": _round(_to_float(fields[2]), 4),
            "high": _round(_to_float(fields[4]), 4),
            "low": _round(_to_float(fields[5]), 4),
            "change": _round(change, 4),
            "changePct": _round(_to_float(fields[8]), 4),
            "volume": _round(_to_float(fields[12]), 2),
            "amount": _round(_to_float(fields[11]), 2),
            "turnoverRate": None,
            "circulatingMarketCap": None,
            "totalMarketCap": None,
            "volumeRatio": None,
            "quoteTime": f"{fields[17].replace('/', '-')} {fields[18]}".strip(),
        }
        name = (fields[1] or "").strip()
    else:
        if len(fields) < 32:
            return None
        price = _to_float(fields[3])
        if price is None or price <= 0:
            return None
        prev_close = _to_float(fields[2]) or price
        change = price - prev_close
        quote = {
            "price": _round(price, 4),
            "prevClose": _round(prev_close, 4),
            "open": _round(_to_float(fields[1]), 4),
            "high": _round(_to_float(fields[4]), 4),
            "low": _round(_to_float(fields[5]), 4),
            "change": _round(change, 4),
            "changePct": _round(change / prev_close * 100, 4) if prev_close else 0.0,
            "volume": _round(_to_float(fields[8]), 2),
            "amount": _round(_to_float(fields[9]), 2),
            "turnoverRate": None,
            "circulatingMarketCap": None,
            "totalMarketCap": None,
            "volumeRatio": None,
            "quoteTime": f"{fields[30]} {fields[31]}".strip(),
        }
        name = (fields[0] or "").strip()

    quote.update(
        {
            "code": to_display_code(symbol),
            "symbol": symbol,
            "name": name or to_display_code(symbol),
            "market": market,
            "currency": currency_of(symbol),
            "isIndex": is_index(symbol),
            "source": "sina",
        }
    )
    return _normalize_units(quote, "sina")


# ---------------------------------------------------------------------------
# 对外主入口
# ---------------------------------------------------------------------------
def load_watchlist(path: str = WATCHLIST_FILE) -> List[Dict[str, Any]]:
    """读取自选监控池，兼容 {items:[...]} 与直接数组两种结构。"""
    try:
        with open(path, "r", encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError) as exc:
        logger.warning("自选池读取失败，使用默认池：%s", exc)
        return list(DEFAULT_WATCHLIST)

    items = data.get("items") if isinstance(data, dict) else data
    if not isinstance(items, list) or not items:
        logger.info("load_watchlist items length :%d ", len(items))
        return list(DEFAULT_WATCHLIST)

    cleaned: List[Dict[str, Any]] = []
    for item in items:
        if isinstance(item, str):
            cleaned.append({"ticker": item})
            continue
        if isinstance(item, dict) and item.get("ticker"):
            cleaned.append(item)
    logger.info("load_watchlist items length :%d ", len(items))
    return cleaned or list(DEFAULT_WATCHLIST)


def _resolve_targets(entries: Sequence[Any]) -> List[Tuple[str, Dict[str, Any]]]:
    """把输入条目解析成 [(symbol, meta)]，并保持入参顺序。"""
    targets: List[Tuple[str, Dict[str, Any]]] = []
    seen = set()
    for entry in entries:
        if isinstance(entry, str):
            ticker, market, name = entry, None, None
        elif isinstance(entry, dict):
            ticker = entry.get("ticker") or entry.get("code") or ""
            market = entry.get("market")
            name = entry.get("name")
        else:
            continue
        symbol = to_tencent_symbol(ticker, market)
        if not symbol or symbol in seen:
            continue
        seen.add(symbol)
        targets.append((symbol, {"name": name}))
    return targets


def fetch_quotes(
    codes: Sequence[Any],
    use_fallback: bool = True,
    timeout: int = DEFAULT_TIMEOUT,
    max_workers: int = 8,
) -> List[Dict[str, Any]]:
    """抓取行情：腾讯批量优先，缺失的再依次走东方财富、新浪并发兜底。"""
    targets = _resolve_targets(codes)
    if not targets:
        return []

    symbols = [symbol for symbol, _ in targets]
    resolved = fetch_tencent_quotes(symbols, timeout=timeout)

    if use_fallback:
        # 兜底链：东方财富 -> 新浪；每轮只处理仍未取到的代码
        for provider in (fetch_eastmoney_quote, fetch_sina_quote):
            missing = [symbol for symbol in symbols if symbol not in resolved]
            if not missing:
                break
            with concurrent.futures.ThreadPoolExecutor(max_workers=max_workers) as pool:
                futures = {
                    pool.submit(provider, symbol, timeout): symbol for symbol in missing
                }
                for future in concurrent.futures.as_completed(futures):
                    result = future.result()
                    if result:
                        resolved[result["symbol"]] = result

    # 按入参顺序输出，缺失的直接跳过（前端按序展示自选池）
    quotes: List[Dict[str, Any]] = []
    for symbol, meta in targets:
        quote = resolved.get(symbol)
        if not quote:
            continue
        if meta.get("name"):
            quote["name"] = meta["name"]
        quotes.append(quote)
    return quotes


def build_snapshot(
    codes: Sequence[Any],
    use_fallback: bool = True,
    timeout: int = DEFAULT_TIMEOUT,
) -> Dict[str, Any]:
    """构造可落盘 / 可返回的快照结构。"""
    started = time.time()
    quotes = fetch_quotes(codes, use_fallback=use_fallback, timeout=timeout)
    sources = sorted({q.get("source", "") for q in quotes if q.get("source")})
    return {
        "asOf": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "elapsedMs": int((time.time() - started) * 1000),
        "source": "+".join(sources) if sources else "unavailable",
        "count": len(quotes),
        "requested": len(list(codes)),
        "quotes": quotes,
    }


def write_snapshot(snapshot: Dict[str, Any], path: str = SNAPSHOT_FILE) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp_path = f"{path}.tmp"
    with open(tmp_path, "w", encoding="utf-8") as handle:
        json.dump(snapshot, handle, ensure_ascii=False, indent=2)
    os.replace(tmp_path, path)


# 默认自选池：与本项目的产业链 / 投资日历关注标的保持一致
DEFAULT_WATCHLIST: List[Dict[str, str]] = [
    {"id": "sh000001", "name": "上证指数", "ticker": "sh000001", "market": "CN", "group": "指数"},
    {"id": "sz399006", "name": "创业板指", "ticker": "sz399006", "market": "CN", "group": "指数"},
    {"id": "sh000300", "name": "沪深300", "ticker": "sh000300", "market": "CN", "group": "指数"},
    {"id": "hkHSI", "name": "恒生指数", "ticker": "hkHSI", "market": "HK", "group": "指数"},
    {"id": "usIXIC", "name": "纳斯达克指数", "ticker": "usIXIC", "market": "US", "group": "指数"},
    {"id": "smic", "name": "中芯国际", "ticker": "688981.SH", "market": "CN", "group": "芯片"},
    {"id": "jcet", "name": "长电科技", "ticker": "600584.SH", "market": "CN", "group": "芯片"},
    {"id": "naura", "name": "北方华创", "ticker": "002371.SZ", "market": "CN", "group": "芯片"},
    {"id": "fii", "name": "工业富联", "ticker": "601138.SH", "market": "CN", "group": "芯片"},
    {"id": "nvidia", "name": "英伟达", "ticker": "NVDA", "market": "US", "group": "海外"},
    {"id": "msft", "name": "微软", "ticker": "MSFT", "market": "US", "group": "海外"},
    {"id": "amzn", "name": "亚马逊", "ticker": "AMZN", "market": "US", "group": "海外"},
    {"id": "tencent-hk", "name": "腾讯控股", "ticker": "0700.HK", "market": "HK", "group": "海外"},
]


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Ai-base-stock-sys 实时行情抓取")
    parser.add_argument(
        "--codes",
        default="",
        help="逗号分隔的代码，支持 600584.SH / 0700.HK / AAPL / sh600584；为空时使用自选池",
    )
    parser.add_argument("--watchlist", default=WATCHLIST_FILE, help="自选池 JSON 路径")
    parser.add_argument("--output", default=SNAPSHOT_FILE, help="快照输出路径")
    parser.add_argument("--timeout", type=int, default=DEFAULT_TIMEOUT, help="单次请求超时秒数")
    parser.add_argument("--no-fallback", action="store_true", help="只走腾讯主源")
    parser.add_argument("--print", dest="do_print", action="store_true", help="打印结果且不落盘")
    parser.add_argument("--loop", action="store_true", help="常驻轮询")
    parser.add_argument("--interval", type=int, default=60, help="--loop 的轮询间隔秒数")
    parser.add_argument("--verbose", action="store_true", help="输出调试日志")
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )

    if args.codes:
        entries: List[Any] = [c for c in args.codes.split(",") if c.strip()]
    else:
        entries = load_watchlist(args.watchlist)

    if not entries:
        logger.error("没有可抓取的代码")
        return 1

    while True:
        snapshot = build_snapshot(
            entries, use_fallback=not args.no_fallback, timeout=args.timeout
        )
        if args.do_print:
            print(json.dumps(snapshot, ensure_ascii=False, indent=2))
        else:
            write_snapshot(snapshot, args.output)
            logger.info(
                "已写入快照 %s：%s/%s 条，来源 %s，耗时 %sms",
                args.output,
                snapshot["count"],
                snapshot["requested"],
                snapshot["source"],
                snapshot["elapsedMs"],
            )
        if not args.loop:
            break
        time.sleep(max(args.interval, 5))

    return 0


if __name__ == "__main__":
    sys.exit(main())
