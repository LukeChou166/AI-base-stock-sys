#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Ai-base-stock-sys 本地服务：静态站点 + 实时行情 API（Python 标准库）。

替代 `python3 -m http.server 8000`，在静态服务基础上增加：
  - `GET /api/quotes?codes=600584.SH,usAAPL`  实时行情（不传 codes 时返回自选池）
  - `GET /api/watchlist`                      当前自选监控池
  - `GET /api/health`                         健康检查

用法：
  python3 backend/data/quote_server.py --port 8000
  # 浏览器访问 http://localhost:8000/ 或 http://localhost:8000/pages/home.html
"""

from __future__ import annotations

import argparse
import functools
import json
import logging
import os
import sys
import threading
import time
import urllib.parse
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import realtime_quote  # noqa: E402  （需要先插入模块搜索路径）

BACKEND_DATA_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(BACKEND_DATA_DIR, "..", ".."))
WATCHLIST_FILE = os.path.join(PROJECT_ROOT, "data", "realtime-watchlist.json")

logger = logging.getLogger("quote_server")

# ---------------------------------------------------------------------------
# 行情缓存：避免页面多次刷新把请求打爆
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


class QuoteRequestHandler(SimpleHTTPRequestHandler):
    """静态文件服务 + 行情 API。"""

    server_version = "AiStockQuote/1.0"

    def __init__(self, *args, directory: str = PROJECT_ROOT, cache_ttl: int = DEFAULT_CACHE_TTL, **kwargs):
        self.cache_ttl = cache_ttl
        super().__init__(*args, directory=directory, **kwargs)

    # ------------------------------------------------------------------ API
    def _send_json(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _api_quotes(self, query: dict) -> None:
        codes_raw = (query.get("codes") or [""])[0]
        refresh = (query.get("refresh") or [""])[0] == "1"
        ttl = 0 if refresh else self.cache_ttl

        if codes_raw.strip():
            entries = [c.strip() for c in codes_raw.split(",") if c.strip()]
        else:
            entries = realtime_quote.load_watchlist(WATCHLIST_FILE)

        snapshot = _cached(
            key="|".join(e if isinstance(e, str) else str(e.get("ticker", "")) for e in entries),
            ttl=ttl,
            builder=lambda: realtime_quote.build_snapshot(entries),
        )
        self._send_json(snapshot)

    def _api_watchlist(self) -> None:
        items = realtime_quote.load_watchlist(WATCHLIST_FILE)
        self._send_json({"count": len(items), "items": items})

    def _api_health(self) -> None:
        self._send_json({"status": "ok", "time": time.strftime("%Y-%m-%d %H:%M:%S")})

    def do_GET(self) -> None:  # noqa: N802（父类命名约定）
        parsed = urllib.parse.urlparse(self.path)
        route = parsed.path.rstrip("/") or "/"
        query = urllib.parse.parse_qs(parsed.query)

        try:
            if route == "/api/quotes":
                self._api_quotes(query)
                logger.info("服务已启动：/api/quotes query :%s ", query)
                return
            if route == "/api/watchlist":
                self._api_watchlist()
                return
            if route == "/api/health":
                self._api_health()
                return
        except Exception as exc:  # 网络/解析异常不应让服务退出
            logger.exception("接口异常：%s", exc)
            self._send_json(
                {"asOf": time.strftime("%Y-%m-%d %H:%M:%S"), "source": "error", "count": 0, "quotes": []},
                status=HTTPStatus.BAD_GATEWAY,
            )
            return

        # 根路径直接进主页，与 README 的访问方式保持一致
        if route == "/":
            self.path = "/pages/home.html"
        return super().do_GET()

    def log_message(self, fmt: str, *args) -> None:
        logger.debug("%s - %s", self.address_string(), fmt % args)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Ai-base-stock-sys 本地服务（静态 + 行情 API）")
    parser.add_argument("--host", default="0.0.0.0", help="监听地址")
    parser.add_argument("--port", type=int, default=8000, help="监听端口")
    parser.add_argument("--cache-ttl", type=int, default=DEFAULT_CACHE_TTL, help="行情缓存秒数")
    parser.add_argument("--verbose", action="store_true", help="输出访问日志")
    args = parser.parse_args(argv)

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
    )

    handler = functools.partial(QuoteRequestHandler, directory=PROJECT_ROOT, cache_ttl=args.cache_ttl)
    with ThreadingHTTPServer((args.host, args.port), handler) as httpd:
        logger.info(
            "服务已启动：http://localhost:%s/ （静态目录 %s，行情 API /api/quotes）",
            args.port,
            PROJECT_ROOT,
        )
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            logger.info("服务已停止")
    return 0


if __name__ == "__main__":
    sys.exit(main())
