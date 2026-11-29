"""AI Stock Web — Ai-base-stock-sys 的统一本地服务。

- POST /api/chat        AI 对话（SSE 流式，支持按请求选择模型与推理档位）
- GET  /api/models      可用模型列表（来自 config.json 的 models 字段）
- GET  /api/quotes      实时行情（移植自 quote_server.py）
- GET  /api/watchlist   自选监控池
- GET  /api/gold        黄金实时价
- GET  /api/health      健康检查
- /chat-assets/*        聊天组件静态资源（chat.js / chat.css）
- /*                    Ai-base-stock-sys 静态站点（/ 跳转 pages/home.html）

运行: python main.py  或  uvicorn main:app --port 8000
"""
import json
import logging
import time
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from config import CONFIG
from llm_client import stream_chat
from notes import router as notes_router
from quotes import PROJECT_ROOT, router as quotes_router

# 统一日志：终端直接可见，便于排查
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("ai-stock-web.main")

BASE_DIR = Path(__file__).parent

app = FastAPI(title="AI Stock Web")
app.include_router(quotes_router)
app.include_router(notes_router)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    logger.info("请求: %s %s", request.method, request.url.path)
    response = await call_next(request)
    logger.info("响应: %s %s -> %s", request.method, request.url.path, response.status_code)
    return response


class ChatRequest(BaseModel):
    message: str
    history: list[dict] = []  # [{"role": "user"|"assistant", "content": "..."}]
    model: str = ""           # 前端选择的模型，空则用 config 默认
    reasoning: str = "off"    # 推理档位：off / low / high


@app.get("/api/models")
def api_models():
    logger.info("models： %s, current: %s", CONFIG["models"], CONFIG["model"])
    return {"models": CONFIG["models"], "current": CONFIG["model"]}


@app.post("/api/chat")
async def chat(req: ChatRequest):
    logger.info(
        "chat 请求: message=%r, history=%d 条, model=%r, reasoning=%r",
        req.message[:80], len(req.history), req.model, req.reasoning,
    )
    messages = [{"role": "system", "content": CONFIG["system_prompt"]}]
    # 只保留最近 20 条历史，避免超长
    for m in req.history[-20:]:
        if m.get("role") in ("user", "assistant") and m.get("content"):
            messages.append({"role": m["role"], "content": m["content"]})
    messages.append({"role": "user", "content": req.message})

    async def event_stream():
        async for event in stream_chat(messages, model=req.model, reasoning=req.reasoning):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(event_stream(), media_type="text/event-stream")


class NoCacheStaticFiles(StaticFiles):
    """聊天组件资源：禁用浏览器缓存。

    否则改完 chat.js / chat.css 后，浏览器可能同时用到“旧 JS + 新 CSS”
    （类名不匹配），页面会渲染成一堆没有样式的裸元素，看起来像聊天框消失。
    """

    async def get_response(self, path: str, scope):
        response = await super().get_response(path, scope)
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
        return response


# 聊天组件资源（供 Ai-base-stock-sys 页面引入）
_static_dir = BASE_DIR / "static"
logger.info("聊天组件静态目录: %s (存在=%s)", _static_dir, _static_dir.exists())
app.mount("/chat-assets", NoCacheStaticFiles(directory=_static_dir), name="chat-assets")


# 根路径进主页，与原 quote_server.py 行为一致。
# 带时间戳参数：绕开浏览器对 home.html 的强缓存（否则改完页面刷新也看不到）
@app.get("/")
def root():
    return RedirectResponse(f"/pages/home.html?t={int(time.time())}")


# Ai-base-stock-sys 静态站点兜底（同样禁用缓存）
logger.info("站点根目录(project_root): %s (存在=%s)", PROJECT_ROOT, Path(PROJECT_ROOT).exists())
app.mount("/", NoCacheStaticFiles(directory=str(PROJECT_ROOT), html=True), name="site")


if __name__ == "__main__":
    import uvicorn
    logger.info("启动服务: http://0.0.0.0:%s", CONFIG["port"])
    logger.info("cconfig: %s", CONFIG)
    uvicorn.run(app, host="0.0.0.0", port=CONFIG["port"])
