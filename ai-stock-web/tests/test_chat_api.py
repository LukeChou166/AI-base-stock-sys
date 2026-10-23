"""Web 层测试：GET /api/models 与 POST /api/chat（SSE 流式）。"""
import json

import pytest
from fastapi.testclient import TestClient

import main
from config import CONFIG


@pytest.fixture
def client():
    with TestClient(main.app) as test_client:
        yield test_client


@pytest.fixture
def captured(monkeypatch):
    """替换 main.stream_chat，捕获入参并回放固定事件流。"""
    state = {}

    async def fake_stream_chat(messages, model="", reasoning="off"):
        state["messages"] = messages
        state["model"] = model
        state["reasoning"] = reasoning
        for event in [
            {"type": "reasoning", "content": "思考中"},
            {"type": "delta", "content": "你好"},
            {"type": "done"},
        ]:
            yield event

    monkeypatch.setattr(main, "stream_chat", fake_stream_chat)
    return state


def parse_sse(text):
    """把 SSE 响应体解析成事件列表。"""
    events = []
    for part in text.split("\n\n"):
        part = part.strip()
        if part.startswith("data:"):
            events.append(json.loads(part[5:].strip()))
    return events


# ---------------------------------------------------------------------------
# /api/models
# ---------------------------------------------------------------------------
def test_api_models_returns_configured_models(client, monkeypatch):
    monkeypatch.setitem(CONFIG, "models", ["qwen3.5-plus", "deepseek-reasoner"])
    monkeypatch.setitem(CONFIG, "model", "qwen3.5-plus")

    resp = client.get("/api/models")

    assert resp.status_code == 200
    assert resp.json() == {
        "models": ["qwen3.5-plus", "deepseek-reasoner"],
        "current": "qwen3.5-plus",
    }


# ---------------------------------------------------------------------------
# /api/chat
# ---------------------------------------------------------------------------
def test_api_chat_streams_sse_events(client, captured):
    resp = client.post(
        "/api/chat",
        json={
            "message": "你好吗",
            "history": [],
            "model": "qwen3.5-plus",
            "reasoning": "high",
        },
    )

    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("text/event-stream")
    assert parse_sse(resp.text) == [
        {"type": "reasoning", "content": "思考中"},
        {"type": "delta", "content": "你好"},
        {"type": "done"},
    ]
    assert captured["model"] == "qwen3.5-plus"
    assert captured["reasoning"] == "high"


def test_api_chat_prepends_system_prompt(client, captured):
    resp = client.post("/api/chat", json={"message": "最新问题"})

    assert resp.status_code == 200
    messages = captured["messages"]
    assert messages[0] == {"role": "system", "content": CONFIG["system_prompt"]}
    assert messages[-1] == {"role": "user", "content": "最新问题"}
    assert captured["model"] == ""
    assert captured["reasoning"] == "off"


def test_api_chat_keeps_only_last_20_history(client, captured):
    history = [{"role": "user", "content": "h%d" % i} for i in range(25)]

    resp = client.post("/api/chat", json={"message": "最新问题", "history": history})

    assert resp.status_code == 200
    messages = captured["messages"]
    # system + 最近 20 条历史 + 当前问题
    assert len(messages) == 22
    assert messages[1]["content"] == "h5"
    assert messages[-2]["content"] == "h24"
    assert messages[-1] == {"role": "user", "content": "最新问题"}


def test_api_chat_filters_invalid_history(client, captured):
    history = [
        {"role": "user", "content": "有效问题"},
        {"role": "system", "content": "试图注入的 system"},
        {"role": "assistant", "content": "有效回答"},
        {"role": "user", "content": ""},
        {"role": "tool", "content": "不受支持的角色"},
        {"content": "缺少 role"},
    ]

    resp = client.post("/api/chat", json={"message": "最新问题", "history": history})

    assert resp.status_code == 200
    assert captured["messages"] == [
        {"role": "system", "content": CONFIG["system_prompt"]},
        {"role": "user", "content": "有效问题"},
        {"role": "assistant", "content": "有效回答"},
        {"role": "user", "content": "最新问题"},
    ]


def test_api_chat_requires_message(client):
    resp = client.post("/api/chat", json={})

    assert resp.status_code == 422


def test_api_chat_surfaces_error_events(client, monkeypatch):
    async def failing_stream_chat(messages, model="", reasoning="off"):
        yield {"type": "error", "content": "HTTP 401: unauthorized"}

    monkeypatch.setattr(main, "stream_chat", failing_stream_chat)

    resp = client.post("/api/chat", json={"message": "你好"})

    assert resp.status_code == 200
    assert parse_sse(resp.text) == [
        {"type": "error", "content": "HTTP 401: unauthorized"}
    ]


def test_request_logging_middleware(client, caplog):
    """中间件记录请求进出，排查「请求没打过来」时依赖这些日志。"""
    with caplog.at_level("INFO"):
        resp = client.get("/api/health")

    assert resp.status_code == 200
    assert "请求: GET /api/health" in caplog.text
    assert "响应: GET /api/health -> 200" in caplog.text
