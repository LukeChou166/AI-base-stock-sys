"""测试辅助：假上游（OpenAI 兼容端点）、SSE 报文构造、异步事件收集。

目的：让 LLM 相关测试完全离线运行，不消耗真实 token。
"""
import asyncio
import json


class FakeResponse:
    """模拟 httpx 流式响应对象（仅实现 llm_client 用到的部分）。"""

    def __init__(self, status_code=200, lines=None, body=b""):
        self.status_code = status_code
        self._lines = list(lines or [])
        self._body = body

    async def aread(self):
        return self._body

    async def aiter_lines(self):
        for line in self._lines:
            yield line


class _FakeStreamContext:
    def __init__(self, response):
        self._response = response

    async def __aenter__(self):
        return self._response

    async def __aexit__(self, exc_type, exc, tb):
        return False


class FakeAsyncClient:
    """替换 httpx.AsyncClient：记录请求、回放预设响应或抛出预设异常。"""

    def __init__(self, recorder, state, **kwargs):
        self._recorder = recorder
        self._state = state

    async def __aenter__(self):
        return self

    async def __aexit__(self, exc_type, exc, tb):
        return False

    def stream(self, method, url, json=None, headers=None):
        self._recorder.append(
            {"method": method, "url": url, "json": json, "headers": headers}
        )
        if self._state["raise"] is not None:
            raise self._state["raise"]
        return _FakeStreamContext(self._state["response"])


class Upstream:
    """假上游控制器：reply() 设定响应、fail() 设定异常，requests 查看请求。"""

    def __init__(self):
        self.requests = []
        self._state = {"response": FakeResponse(), "raise": None}

    def client_factory(self, *args, **kwargs):
        return FakeAsyncClient(self.requests, self._state, **kwargs)

    def reply(self, lines=None, status_code=200, body=b""):
        self._state["response"] = FakeResponse(
            status_code=status_code, lines=lines, body=body
        )
        self._state["raise"] = None
        return self

    def fail(self, exc):
        self._state["raise"] = exc
        return self

    @property
    def last_request(self):
        assert self.requests, "上游没有收到任何请求"
        return self.requests[-1]


# ---------------------------------------------------------------------------
# SSE 报文构造
# ---------------------------------------------------------------------------
def sse(obj):
    """把对象序列化成一条 SSE 数据行。"""
    return "data: " + json.dumps(obj, ensure_ascii=False)


def text_event(text):
    """普通回答增量（DeepSeek / OpenAI 通用）。"""
    return sse({"choices": [{"delta": {"content": text}}]})


def reasoning_event(text, field="reasoning_content"):
    """推理增量：reasoning_content（DeepSeek 系）/ reasoning（OpenAI 系）。"""
    return sse({"choices": [{"delta": {field: text}}]})


def done_event():
    return "data: [DONE]"


def collect(async_gen):
    """在同步测试中收集异步生成器产出的全部事件。"""
    async def _run():
        return [event async for event in async_gen]

    return asyncio.run(_run())
