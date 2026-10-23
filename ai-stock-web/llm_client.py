"""OpenAI 兼容 API 客户端：手写 SSE 流式解析（对应 Go 版 backend/data/openai_tools.go 的 askAiInternal）。

兼容两种推理字段：delta.reasoning_content（DeepSeek 系）与 delta.reasoning（OpenAI 系）。
支持按请求指定模型与推理档位（reasoning_effort: off/low/high）。
"""
import json
import logging
import os
import time
from typing import AsyncGenerator

import httpx

from config import CONFIG

logger = logging.getLogger("ai-stock-web.llm")


def _mask(key: str) -> str:
    if not key:
        return "(空)"
    if len(key) <= 8:
        return key[:2] + "***"
    return key[:6] + "***" + key[-4:]

def build_chat_endpoint(base_url: str) -> str:
    """归一化 BaseUrl，剥掉多余的 /chat/completions 或结尾 /v1 重复。"""
    url = base_url.rstrip("/")
    if url.endswith("/chat/completions"):
        return url
    if not url.endswith("/v1"):
        url += "/v1"
    return url + "/chat/completions"


def _is_qwen_style() -> bool:
    """通义/DashScope 系需要 enable_thinking 开关。"""
    base = CONFIG["base_url"].lower()
    return "dashscope" in base or "qwen" in CONFIG["model"].lower()


async def stream_chat(
    messages: list[dict],
    model: str = "",
    reasoning: str = "off",
) -> AsyncGenerator[dict, None]:
    """流式调用模型。产出事件：
    {"type": "reasoning", "content": str}   推理内容
    {"type": "delta", "content": str}       回答增量
    {"type": "done"}                        结束
    {"type": "error", "content": str}       错误
    """
    logger.info(
        "stream_chat 开始: model=%s(请求) / %s(配置), reasoning=%s, api_key=%s, "
        "AI_API_KEY env=%s, base_url=%s",
        model, CONFIG["model"], reasoning, _mask(CONFIG["api_key"]),
        "已设置" if os.environ.get("AI_API_KEY") else "未设置",
        CONFIG["base_url"],
    )
    if not CONFIG["api_key"]:
        logger.error(
            "API Key 未配置！加载的 config.json=%s 中 api_key 为空，"
            "且未设置环境变量 AI_API_KEY",
            CONFIG.get("__config_path__", "config.json"),
        )
        yield {"type": "error", "content": "未配置 API Key，请编辑 Ai-base-stock-sys/ai-stock-web/config.json 或设置环境变量 AI_API_KEY"}
        return

    payload = {
        "model": model or CONFIG["model"],
        "stream": True,
        "messages": messages,
        "temperature": CONFIG["temperature"],
        "max_tokens": CONFIG["max_tokens"],
    }
    if reasoning and reasoning != "off":
        # OpenAI o 系 / OpenRouter / vLLM / 硅基流动等通用推理档位参数
        payload["reasoning_effort"] = reasoning
        if _is_qwen_style():
            payload["enable_thinking"] = True

    headers = {
        "Authorization": f"Bearer {CONFIG['api_key']}",
        "Content-Type": "application/json",
        "Accept": "text/event-stream",
    }
    endpoint = build_chat_endpoint(CONFIG["base_url"])
    logger.info("请求端点: %s, 消息条数=%d", endpoint, len(messages))

    start = time.time()
    try:
        async with httpx.AsyncClient(timeout=CONFIG["timeout"]) as client:
            async with client.stream("POST", endpoint, json=payload, headers=headers) as resp:
                logger.info("上游响应: HTTP %s (耗时 %.2fs)", resp.status_code, time.time() - start)
                if resp.status_code != 200:
                    body = (await resp.aread()).decode("utf-8", errors="replace")
                    logger.error("上游返回非 200: HTTP %s, body=%s", resp.status_code, body[:500])
                    yield {"type": "error", "content": f"HTTP {resp.status_code}: {body[:500]}"}
                    return

                async for line in resp.aiter_lines():
                    line = line.strip()
                    if not line.startswith("data:"):
                        continue
                    data = line[5:].strip()
                    if data == "[DONE]":
                        break
                    try:
                        chunk = json.loads(data)
                    except json.JSONDecodeError:
                        continue
                    if chunk.get("error"):
                        logger.error("上游 SSE 返回 error 事件: %s", chunk["error"])
                        yield {"type": "error", "content": json.dumps(chunk["error"], ensure_ascii=False)}
                        return
                    choices = chunk.get("choices") or []
                    if not choices:
                        continue
                    delta = choices[0].get("delta") or {}
                    reasoning_text = delta.get("reasoning_content") or delta.get("reasoning")
                    if reasoning_text:
                        yield {"type": "reasoning", "content": reasoning_text}
                    content = delta.get("content")
                    if content:
                        yield {"type": "delta", "content": content}
        logger.info("流式对话完成，总耗时 %.2fs", time.time() - start)
        yield {"type": "done"}
    except httpx.HTTPError as e:
        logger.exception("请求上游失败（httpx.HTTPError）: %s", e)
        yield {"type": "error", "content": f"请求失败: {e}"}
    except Exception as e:
        logger.exception("流式对话发生未预期异常: %r", e)
        yield {"type": "error", "content": f"内部错误: {e!r}"}
