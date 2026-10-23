"""pytest 配置：把 ai-stock-web 与 tests 加入模块搜索路径，并提供假上游 fixture。"""
import sys
from pathlib import Path

import httpx
import pytest

BASE_DIR = Path(__file__).resolve().parent.parent
TESTS_DIR = Path(__file__).resolve().parent
for path in (str(BASE_DIR), str(TESTS_DIR)):
    if path not in sys.path:
        sys.path.insert(0, path)

from helpers import Upstream  # noqa: E402


@pytest.fixture
def upstream(monkeypatch):
    """把 httpx.AsyncClient 换成假实现，测试期间不会发出真实网络请求。"""
    fake = Upstream()
    monkeypatch.setattr(httpx, "AsyncClient", fake.client_factory)
    return fake
