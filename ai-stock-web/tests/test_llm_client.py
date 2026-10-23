"""llm_client 单元测试：端点归一化 + 访问模型的各种流式场景（不发起真实请求）。"""
import httpx
import pytest

import llm_client
from config import CONFIG
from helpers import collect, done_event, reasoning_event, sse, text_event

MESSAGES = [{"role": "user", "content": "你好"}]


@pytest.fixture
def fixed_config(monkeypatch):
    """固定配置，避免测试依赖真实的 config.json。"""
    monkeypatch.setitem(CONFIG, "base_url", "https://api.deepseek.com")
    monkeypatch.setitem(CONFIG, "api_key", "sk-test-key-123456")
    monkeypatch.setitem(CONFIG, "model", "deepseek-chat")
    monkeypatch.setitem(CONFIG, "temperature", 0.5)
    monkeypatch.setitem(CONFIG, "max_tokens", 1024)


# ---------------------------------------------------------------------------
# 端点归一化
# ---------------------------------------------------------------------------
@pytest.mark.parametrize(
    "base_url, expected",
    [
        ("https://api.deepseek.com", "https://api.deepseek.com/v1/chat/completions"),
        ("https://api.deepseek.com/", "https://api.deepseek.com/v1/chat/completions"),
        ("https://api.deepseek.com/v1", "https://api.deepseek.com/v1/chat/completions"),
        ("https://api.deepseek.com/v1/", "https://api.deepseek.com/v1/chat/completions"),
        (
            "https://api.deepseek.com/v1/chat/completions",
            "https://api.deepseek.com/v1/chat/completions",
        ),
        (
            "https://dashscope.aliyuncs.com/compatible-mode/v1",
            "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        ),
    ],
)
def test_build_chat_endpoint(base_url, expected):
    assert llm_client.build_chat_endpoint(base_url) == expected


# ---------------------------------------------------------------------------
# 正常流式访问
# ---------------------------------------------------------------------------
def test_stream_chat_emits_text_and_done(upstream, fixed_config):
    upstream.reply([text_event("你好"), text_event("，世界"), done_event()])

    events = collect(llm_client.stream_chat(MESSAGES))

    assert events == [
        {"type": "delta", "content": "你好"},
        {"type": "delta", "content": "，世界"},
        {"type": "done"},
    ]

    request = upstream.last_request
    assert request["method"] == "POST"
    assert request["url"] == "https://api.deepseek.com/v1/chat/completions"
    assert request["headers"]["Authorization"] == "Bearer sk-test-key-123456"
    assert request["headers"]["Accept"] == "text/event-stream"
    payload = request["json"]
    assert payload["stream"] is True
    assert payload["model"] == "deepseek-chat"
    assert payload["temperature"] == 0.5
    assert payload["max_tokens"] == 1024
    assert payload["messages"] == MESSAGES


def test_stream_chat_splits_reasoning_and_answer(upstream, fixed_config):
    upstream.reply(
        [reasoning_event("先算一下"), text_event("答案是 42"), done_event()]
    )

    events = collect(llm_client.stream_chat(MESSAGES))

    assert events == [
        {"type": "reasoning", "content": "先算一下"},
        {"type": "delta", "content": "答案是 42"},
        {"type": "done"},
    ]


def test_stream_chat_reads_openai_reasoning_field(upstream, fixed_config):
    """OpenAI 系用 delta.reasoning，应与 DeepSeek 的 reasoning_content 同样处理。"""
    upstream.reply([reasoning_event("thinking", field="reasoning"), done_event()])

    events = collect(llm_client.stream_chat(MESSAGES))

    assert events == [
        {"type": "reasoning", "content": "thinking"},
        {"type": "done"},
    ]


def test_stream_chat_ignores_noise_and_stops_at_done(upstream, fixed_config):
    """空行、注释行、坏 JSON、空 delta 都要跳过，[DONE] 之后不再产出。"""
    upstream.reply(
        [
            "",
            ": keep-alive",
            "data: {bad json",
            sse({"choices": []}),
            sse({"choices": [{"delta": {}}]}),
            text_event("正文"),
            done_event(),
            text_event("结束后的内容不应出现"),
        ]
    )

    events = collect(llm_client.stream_chat(MESSAGES))

    assert events == [{"type": "delta", "content": "正文"}, {"type": "done"}]


# ---------------------------------------------------------------------------
# 请求参数：模型与推理档位
# ---------------------------------------------------------------------------
def test_request_model_overrides_config(upstream, fixed_config):
    upstream.reply([done_event()])

    collect(llm_client.stream_chat(MESSAGES, model="qwen3.5-plus"))

    assert upstream.last_request["json"]["model"] == "qwen3.5-plus"


def test_stream_chat_sends_reasoning_effort(upstream, fixed_config):
    upstream.reply([done_event()])

    collect(llm_client.stream_chat(MESSAGES, reasoning="high"))

    assert upstream.last_request["json"]["reasoning_effort"] == "high"


def test_stream_chat_omits_reasoning_when_off(upstream, fixed_config):
    upstream.reply([done_event()])

    collect(llm_client.stream_chat(MESSAGES, reasoning="off"))

    assert "reasoning_effort" not in upstream.last_request["json"]
    assert "enable_thinking" not in upstream.last_request["json"]


def test_stream_chat_enables_thinking_for_dashscope(upstream, fixed_config, monkeypatch):
    """通义/DashScope 系需要 enable_thinking 开关。"""
    monkeypatch.setitem(
        CONFIG, "base_url", "https://dashscope.aliyuncs.com/compatible-mode/v1"
    )
    upstream.reply([done_event()])

    collect(llm_client.stream_chat(MESSAGES, model="qwen-plus", reasoning="low"))

    payload = upstream.last_request["json"]
    assert payload["reasoning_effort"] == "low"
    assert payload["enable_thinking"] is True
    # 端点不应把 /v1/chat/completions 重复拼接
    assert upstream.last_request["url"] == (
        "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions"
    )


def test_stream_chat_skips_thinking_switch_for_non_qwen(upstream, fixed_config):
    upstream.reply([done_event()])

    collect(llm_client.stream_chat(MESSAGES, reasoning="high"))

    assert "enable_thinking" not in upstream.last_request["json"]


# ---------------------------------------------------------------------------
# 异常与错误
# ---------------------------------------------------------------------------
def test_stream_chat_reports_http_error(upstream, fixed_config):
    upstream.reply(status_code=401, body=b'{"error":"invalid api key"}')

    events = collect(llm_client.stream_chat(MESSAGES))

    assert events == [
        {"type": "error", "content": 'HTTP 401: {"error":"invalid api key"}'}
    ]


def test_stream_chat_reports_upstream_error_event(upstream, fixed_config):
    upstream.reply([sse({"error": {"message": "rate limited", "code": 429}})])

    events = collect(llm_client.stream_chat(MESSAGES))

    assert len(events) == 1
    assert events[0]["type"] == "error"
    assert "rate limited" in events[0]["content"]


def test_stream_chat_requires_api_key(upstream, fixed_config, monkeypatch):
    monkeypatch.setitem(CONFIG, "api_key", "")

    events = collect(llm_client.stream_chat(MESSAGES))

    assert len(events) == 1
    assert events[0]["type"] == "error"
    assert "API Key" in events[0]["content"]
    assert upstream.requests == []


def test_stream_chat_handles_transport_error(upstream, fixed_config):
    upstream.fail(httpx.ConnectError("connection refused"))

    events = collect(llm_client.stream_chat(MESSAGES))

    assert len(events) == 1
    assert events[0]["type"] == "error"
    assert "请求失败" in events[0]["content"]
    assert "connection refused" in events[0]["content"]


def test_stream_chat_handles_timeout(upstream, fixed_config):
    upstream.fail(httpx.ReadTimeout("read timeout"))

    events = collect(llm_client.stream_chat(MESSAGES))

    assert len(events) == 1
    assert events[0]["type"] == "error"
    assert "请求失败" in events[0]["content"]


def test_stream_chat_handles_unexpected_error(upstream, fixed_config):
    upstream.fail(RuntimeError("boom"))

    events = collect(llm_client.stream_chat(MESSAGES))

    assert len(events) == 1
    assert events[0]["type"] == "error"
    assert "内部错误" in events[0]["content"]


def test_stream_chat_never_leaks_full_api_key(upstream, fixed_config, caplog):
    """日志里只允许出现掩码后的 Key。"""
    upstream.reply([text_event("ok"), done_event()])

    with caplog.at_level("INFO"):
        collect(llm_client.stream_chat(MESSAGES))

    assert "sk-test-key-123456" not in caplog.text
