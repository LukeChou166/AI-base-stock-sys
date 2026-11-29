# AI Stock Web（Ai-base-stock-sys 统一本地服务）

由原 `quote_server.py`（标准库静态+行情服务）与 ai 聊天服务合并而来，
一个端口同时提供：Ai-base-stock-sys 静态站点、行情 API、AI 流式对话。

## 启动

```bash
cd Ai-base-stock-sys/ai-stock-web
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt

cp config.example.json config.json   # 填入 api_key，按需改 models 列表
python main.py                       # 端口见 config.json 的 port
```

## 测试

```bash
cd Ai-base-stock-sys/ai-stock-web
.venv/bin/python -m pytest tests -q
```

覆盖：端点归一化、流式解析（回答 / 推理）、推理档位与通义 `enable_thinking`、
上游 4xx/5xx、SSE error 事件、未配置 Key、网络异常，以及 `/api/models`、
`/api/chat` 的消息组装与 SSE 输出。

测试通过替换 `httpx.AsyncClient` 为假上游实现，全程不发真实请求、不消耗 token。

## 知识分享 · 复盘（笔记）

飞书式富文本笔记（「知识分享 / 复盘」两个分类），编辑后保存为 Markdown。

**启动**（复用本服务，勿用旧的 `backend/data/quote_server.py`，否则保存会 501）：

```bash
cd Ai-base-stock-sys/ai-stock-web
.venv/bin/python -m uvicorn main:app --port 8787   # 或 python main.py（端口取 config.json 的 port）
```

浏览器打开：**http://localhost:8787/pages/notes.html**

数据落盘：`Ai-base-stock-sys/data/notes/{knowledge|review}/*.md`（id 可含 `/` 表示多级子目录）。

功能：三级目录树（根目录/文件夹/文档，可展开）、文档大纲侧栏、富文本编辑
（标题/引用/代码块/列表/链接/图片/字体颜色/背景高亮）、粘贴 Markdown 自动转换、
「源码」模式直接编辑原始 Markdown、重新打开自动恢复上次文档。

## 端点

| 路径 | 说明 |
|---|---|
| `/` | 跳转 `/pages/home.html`（Ai-base-stock-sys 主页，顶部已嵌入 AI 聊天框） |
| `/pages/*`、`/assets/*` | Ai-base-stock-sys 静态站点 |
| `/chat-assets/*` | 聊天组件（chat.js / chat.css，千问风格） |
| `POST /api/chat` | AI 对话（SSE 流式）。body: `{message, history, model, reasoning}` |
| `GET /api/models` | 可选模型列表（来自 config.json `models` 字段） |
| `GET /api/quotes?codes=600584.SH,usAAPL[&refresh=1]` | 实时行情（不传 codes 用自选池，TTL 缓存 5s） |
| `GET /api/watchlist` | 自选监控池 |
| `GET /api/gold` | 黄金实时价（新浪 hf_GC 服务端代理，TTL 15s） |
| `GET /api/health` | 健康检查 |
| `GET /api/notes?type=knowledge\|review` | 列出分类下文档与文件夹 |
| `GET /api/notes/{type}/{id}` | 读取单篇笔记（id 可含 `/` 表示多级目录） |
| `POST /api/notes` | 保存笔记（body: `{type,title,content,id?}`） |
| `POST /api/notes/folders` | 新建文件夹（body: `{type,path}`） |

## 聊天框参数

- **模型选择**：下拉框，选项由 `config.json` 的 `models` 数组控制
- **推理档位**：关闭 / 低 / 高 → 请求携带 `reasoning_effort`（OpenAI o 系 / OpenRouter / vLLM / 硅基流动通用）；通义系自动附带 `enable_thinking`
- 思考过程以折叠块展示（兼容 DeepSeek `reasoning_content` 与 OpenAI `reasoning` 字段）

## 结构

```
ai-stock-web/
├── main.py          # FastAPI 入口：chat(SSE) + models + 静态挂载
├── llm_client.py    # OpenAI 兼容客户端（SSE 解析，对应 Go 版 askAiInternal）
├── quotes.py        # 行情路由（移植自 quote_server.py，含缓存）
├── notes.py         # 笔记路由（知识分享 / 复盘，Markdown 文件存储）
├── config.py        # 配置加载（config.json > 环境变量 > 默认值）
├── static/          # 聊天组件资源（chat.js / chat.css）
├── tests/           # 单元测试（假上游，不消耗真实 token）
└── requirements.txt
```

## 配置项（config.json）

| 字段 | 说明 | 默认值 |
|---|---|---|
| base_url | OpenAI 兼容端点 | https://api.deepseek.com |
| api_key | API Key | 空 |
| model / models | 默认模型 / 下拉选项 | deepseek-chat |
| temperature / max_tokens | 生成参数 | 0.7 / 2048 |
| system_prompt | 系统提示词 | 量化研究助手 |
| port | 服务端口 | 8000 |
| project_root | Ai-base-stock-sys 目录 | 上一级目录（本服务位于 Ai-base-stock-sys/ai-stock-web/） |

注意：`quotes.py` 通过 `sys.path` 导入 `../backend/data/realtime_quote.py`（零依赖），二者存在代码级耦合；如需解耦可将该文件复制到本目录。
