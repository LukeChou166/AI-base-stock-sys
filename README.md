# 可交易版产业链图谱

一个轻量前端项目，用于展示芯片产业链上下游关系，并支持事件冲击、龙头传导与候选标的筛选。

> **AI / 协作者**：全局规则见根目录 [`CLAUDE.md`](./CLAUDE.md)（含「每次改动须同步更新本 README」等约定）。

## 功能

- 芯片产业链主要环节可视化（上游设备/材料/EDA，中游设计/制造/封测，下游应用）
- 机器人产业链可视化（减速器/伺服控制/本体/移动/人形/下游应用）
- 可控核聚变产业链可视化（路线/超导磁体/真空低温/电源控制/工程/应用）
- 量子计算产业链可视化（芯片/测控/软件/通信/安全/行业应用）
- 龙头公司高亮显示（橙色边框）
- 按环节筛选、仅看龙头筛选
- 事件场景切换（云Capex上修、出口管制、补库等）
- 事件冲击扩散分数、龙头传导分数自动计算
- 当前场景下的候选标的 Top 列表
- 点击节点查看交易代码、市场、标签、关系数量
- 在环节页点击公司卡片可查看实时股价
- 在环节页点击公司卡片可查看营收成分、利润成分、业务亮点与风险
- 数据与关系从 `data/*.json` 加载，便于后续替换为 API/Neo4j
- A 股量化指标：年初至今涨幅榜 / 跌幅榜（`pages/quant-metrics.html`，东方财富实时行情）
- 实时行情：主页「实时行情（自选监控池）」面板，由 Python 后端抓取 A 股 / 港股 / 美股 / 主要指数（腾讯行情为主，东方财富、新浪兜底）

## 使用方式

1. 启动服务（直接用 `file://` 打开也有行情，启动服务只是为了让数据更完整，二选一）：
   - 需要东方财富 / 新浪兜底（推荐）：`python3 backend/data/quote_server.py --port 8000`（在**项目根目录**执行，静态服务 + 行情 API）
   - 只要静态预览：`python3 -m http.server 8000`
2. 浏览器打开 `http://localhost:8000/`（自动跳转主页）或 `http://localhost:8000/pages/home.html`；也可直接双击 `pages/home.html`（此时行情走页面直连）。
3. 在主页查看「实时行情（自选监控池）」面板：默认每 30 秒自动刷新，也可点右上角「刷新行情」手动刷新。
4. 在主页查看宏观指标（黄金、美债规模、10Y收益率）。
5. 从主页按入口分区进入子页面：
   - **子页面入口**：产业链图谱、`pages/csrc-history.html`、`pages/investment-calendar.html`
   - **复盘入口**：`pages/review.html`（每日复盘系统）
   - **量化指标入口**：`pages/quant-metrics.html`（A 股年初至今涨跌榜）
6. 左侧选择环节、龙头过滤与事件场景。
7. 点击图中节点查看公司详情与交易标签，右侧查看因子分数与候选标的。

## 项目执行步骤（Step-by-step）

1. 准备环境
   - 确认本机已安装 Python3（用于启动服务与行情抓取，无需第三方依赖）。
   - 进入项目根目录：`Ai-base-stock-sys`。

2. 启动项目
   - 在项目根目录执行：`python3 backend/data/quote_server.py --port 8000`
     - 该命令同时提供静态页面与 `/api/quotes` 行情接口。
     - 若只需静态预览，可改用 `python3 -m http.server 8000`。
   - 终端保持运行，不要关闭该进程。

3. 打开主页
   - 浏览器访问：`http://localhost:8000/pages/home.html`
   - 检查主页是否显示宏观看板、实时行情看板与各产业图谱入口。
   - 实时行情状态栏应显示「数据源：腾讯行情（Python 后端 /api/quotes）」；若用纯静态服务启动，则显示本地快照来源。

4. 进入各产业图谱
   - 芯片图谱：`http://localhost:8000/pages/index.html`
   - 机器人图谱：`http://localhost:8000/pages/robot.html`
   - 核聚变图谱：`http://localhost:8000/pages/fusion.html`
   - 量子计算图谱：`http://localhost:8000/pages/quantum.html`

5. 执行核心功能验证
   - 在图谱页点击环节节点，确认能进入环节详情页。
   - 在环节详情页点击公司/主体卡片，确认可展示：
     - 基础画像与深度信息
     - 对比面板（最多 3 家）
     - 图表（趋势/结构/成熟度）
     - 支持代码时的实时股价

6. 验证实时行情接口
   - 浏览器访问：`http://localhost:8000/api/quotes`
   - 指定代码：`http://localhost:8000/api/quotes?codes=600584.SH,0700.HK,usAAPL`
   - 直接在终端刷新快照：`python3 backend/data/realtime_quote.py`

7. 数据修改与刷新
   - 修改 `data/*.json` 后直接刷新浏览器即可生效。
   - 自选监控池改动 `data/realtime-watchlist.json` 后，无需重启服务，接口下一次请求即生效。
   - 若页面报错，优先检查 JSON 格式（逗号、引号、括号配对）。

8. 常见问题排查
   - 页面空白或数据未加载：确认不是用 `file://` 直接打开。
   - 图谱不显示：检查网络是否可访问 `vis-network` CDN。
   - 股价无返回：可能是第三方接口限流或区域网络问题，稍后重试。
   - 实时行情显示「本地快照」：说明 `/api/quotes` 不可达，用 `quote_server.py` 启动即可恢复实时数据。

## 文件结构

```
Ai-base-stock-sys/
├── index.html              # 根入口，跳转 pages/home.html
├── README.md / CLAUDE.md
├── pages/                  # 全部 HTML 页面
├── assets/
│   ├── css/styles.css      # 全局样式
│   └── js/*.js             # 页面逻辑脚本
├── data/                   # JSON 数据与离线快照
├── backend/data/           # Python 实时行情（抓取 + 本地服务 + 定时脚本）
├── scripts/                # Node 定时更新脚本
└── .agents/skills/         # Agent 技能
```

### 后端（`backend/data/`，Python 标准库）

- `realtime_quote.py`：行情抓取与快照生成（腾讯主源 + 东方财富、新浪兜底，支持 A 股 / 港股 / 美股 / 指数）
- `quote_server.py`：本地服务，静态页面 + `/api/quotes`、`/api/watchlist`、`/api/health`
- `run_quote_update.sh`：快照更新脚本（供本机 cron 调用）

### 页面（`pages/`）

- `home.html`：量化研究主页（宏观看板 + 实时行情看板 + 各模块入口）
- `index.html`：可交易版芯片产业链图谱
- `segment.html`：芯片环节详情（说明、公司、股价、财务）
- `robot.html` / `robot-segment.html`：机器人产业链图谱与环节页
- `fusion.html` / `fusion-segment.html`：可控核聚变图谱与环节页
- `quantum.html` / `quantum-segment.html`：量子计算图谱与环节页
- `csrc-history.html`：历任证监会主席沿革
- `review.html` / `review-editor.html` / `review-detail.html`：每日复盘系统
- `investment-calendar.html`：投资日历
- `pboc-gold.html`：央行黄金持仓月度（示例序列）
- `quant-metrics.html`：A 股年初至今涨跌榜
- `notes.html`：知识分享 · 复盘（富文本编辑器，保存为 Markdown）

### 脚本（`assets/js/`）

- `home.js`：主页宏观指标（FRED + 本地兜底）与实时行情看板（`/api/quotes` + 本地快照兜底）
- `app.js`：芯片图谱渲染、因子计算、数据加载
- `segment.js`：芯片环节页（股价、公司画像、财务图表）
- `robot.js` / `robot-segment.js`：机器人图谱与环节页
- `fusion.js` / `fusion-segment.js`：核聚变图谱与环节页
- `quantum.js` / `quantum-segment.js`：量子图谱与环节页
- `csrc-history.js`、`review.js`、`review-editor.js`、`review-detail.js`
- `investment-calendar.js`、`pboc-gold.js`、`quant-metrics.js`
- `notes.js`：知识分享 · 复盘编辑器（富文本 ↔ Markdown 序列化、分类列表、保存）

### 数据（`data/`）

- `companies.json` / `relations.json` / `events.json`：芯片产业链
- `segment-info.json`、`company-details.json`、`company-financial-history.json`：芯片环节与公司画像
- `robot-*.json`、`fusion-*.json`、`quantum-*.json`：各产业图谱与环节内容
- `csrc-chairs.json`：证监会主席沿革
- `macro-fallback.json`、`pboc-gold-monthly.json`、`quant-metrics-fallback.json`：离线兜底 / 示例序列
- `calendar_companies.json`、`investment-calendar.json`、`investment-calendar-log.json`：投资日历
- `realtime-watchlist.json`：实时行情自选监控池（可自行增删标的）
- `realtime-quotes.json`：实时行情快照（后端 API 不可用时的前端兜底）
- `notes/`：知识分享 / 复盘的 Markdown 文档（`knowledge/`、`review/`，由 `/api/notes` 读写）

### 其他

- `CLAUDE.md`：AI 协作者全局规则
- `scripts/calendar_update.js`、`scripts/run_calendar_update.sh`：投资日历定时更新
- `backend/data/realtime_quote.py`、`backend/data/quote_server.py`、`backend/data/run_quote_update.sh`：实时行情后端

---

## 实时行情模块（Python 后端）

主页「实时行情（自选监控池）」按以下顺序取数，任意一级成功即停止（`assets/js/home.js`）：

1. `GET /api/quotes`：Python 后端实时抓取，腾讯行情为主源，东方财富 / 新浪兜底（数据最全）。
2. 腾讯行情页面直连（`<script>` JSONP）：后端未启动或直接用 `file://` 打开时走这一级，仍为实时数据。
3. `data/realtime-quotes.json`：离线兜底快照。

自选池同理按 `/api/watchlist` → `data/realtime-watchlist.json` → 前端内置默认池 逐级兜底。

### 启动方式

```bash
# 静态服务 + 行情 API（推荐）
python3 backend/data/quote_server.py --port 8000

# 只生成快照（不启服务），用于 cron
python3 backend/data/realtime_quote.py
```

### 接口

| 接口 | 说明 |
|------|------|
| `GET /api/quotes` | 返回自选池行情；可选 `codes=600584.SH,usAAPL` 临时指定，`refresh=1` 跳过缓存 |
| `GET /api/watchlist` | 返回当前自选监控池 |
| `GET /api/health` | 健康检查 |

返回结构（`ensure_ascii=False`，便于直接查看）：

```json
{
  "asOf": "2026-10-19 17:32:36",
  "elapsedMs": 246,
  "source": "tencent",
  "count": 13,
  "requested": 13,
  "quotes": [
    {
      "code": "600584.SH", "symbol": "sh600584", "name": "长电科技",
      "market": "CN", "currency": "CNY", "isIndex": false,
      "price": 56.34, "prevClose": 56.96, "open": 55.68,
      "high": 57.21, "low": 54.23, "change": -0.62, "changePct": -1.0885,
      "volume": 56627200, "amount": 3149300000, "turnoverRate": 3.16,
      "circulatingMarketCap": 1008.16, "totalMarketCap": 1008.16,
      "volumeRatio": 1.11, "quoteTime": "2026-10-19 16:14:48", "source": "tencent"
    }
  ]
}
```

### 数据来源与兜底

1. 主源：腾讯行情 `https://qt.gtimg.cn/q=<symbol>`（`~` 分隔，GBK 编码，支持批量）
2. 备源 1：东方财富 `https://push2.eastmoney.com/api/qt/stock/get`（主源取不到的代码才走，并发执行）
3. 备源 2：新浪行情 `https://hq.sinajs.cn/list=<symbol>`（GBK 编码，A 股 / 港股 / 美股 / 指数）
4. 前端兜底：`/api/quotes` 不可达时读取 `data/realtime-quotes.json` 离线快照

后一级只处理前一级没取到的代码，全部失败则该代码不出现在返回列表中（不会抛错）。

单位口径（已在后端统一）：

- 价格类字段：元 / 港元 / 美元
- `changePct`、`turnoverRate`：百分比（如 `3.16` 表示 3.16%）
- `volume`：股（A 股原始单位为「手」，已 ×100 换算）
- `amount`：元（A 股原始单位为「万元」，已 ×1e4 换算）
- `circulatingMarketCap` / `totalMarketCap`：亿
- 指数（`isIndex: true`）的成交量、换手率、量比、市值口径不统一，统一返回 `null`
- 成交额仅 A 股指数提供（已换算为元），港股 / 美股指数返回 `null`（第三方返回值口径不可信）

### 支持的代码写法

| 输入 | 归一化结果 |
|------|-----------|
| `600584.SH` / `600584` | `sh600584` |
| `002371.SZ` / `002371` | `sz002371` |
| `830799.BJ` | `bj830799` |
| `0700.HK` / `0700` | `hk00700` |
| `AAPL` / `AAPL.O` / `usAAPL` | `usAAPL` |
| `sh000001` / `sz399006` / `hkHSI` / `usIXIC` | 原样（指数） |

### 定时刷新快照（本机 cron）

```bash
# 每个交易日 09:00、11:30、15:30 各刷新一次
0 9,11,15 * * 1-5 cd /Users/zhouli/Documents/work_space/Ai-base-stock-sys && /bin/bash backend/data/run_quote_update.sh >> data/quote-cron.log 2>&1
```

也可直接常驻轮询（每 60 秒刷新一次快照）：

```bash
python3 backend/data/realtime_quote.py --loop --interval 60
```

### 修改自选池

编辑 `data/realtime-watchlist.json` 的 `items`，支持字段 `id` / `name` / `ticker` / `market` / `group`，其中：

- `ticker` 必填，支持上表中的任意写法
- `market` 用于纯数字/字母代码的兜底判定（`CN` / `HK` / `US`）
- `group` 仅用于分组标注，前端暂不展示

### 其他说明

- 行情数据来自第三方公共接口，仅用于研究展示，请勿用于实盘交易决策
- 生产环境建议替换为持牌数据源或自建行情采集服务
- 后端接口内置 5 秒缓存，避免页面反复刷新把请求打爆（`?refresh=1` 可强制刷新）

## 各模块说明

### 每日复盘系统（无后端版）

- 存储方式：浏览器 `localStorage`（键名：`daily_reviews_v1`）
- 支持能力：
  - 按日期创建/编辑复盘
  - 一键生成 AI 草稿模板，再人工修订
  - 按日期回看历史记录与详情
- 使用入口：`pages/home.html` -> **复盘入口** -> “进入每日复盘系统（无后端版）”

### 知识分享 · 复盘（富文本编辑器，保存为 Markdown）

- **启动**（复用 ai-stock-web 的 FastAPI，勿用旧的 `backend/data/quote_server.py`，否则保存会 501）：

  ```bash
  cd ai-stock-web
  .venv/bin/python -m uvicorn main:app --port 8787   # 或 python main.py（端口取 config.json 的 port）
  ```

- **入口**：浏览器打开 `http://localhost:8787/pages/notes.html`
- 能力：
  - 「知识分享 / 复盘」两个分类，三级目录树（根目录 / 文件夹 / 文档，可展开）
  - 文档大纲侧栏（按标题自动生成，点击跳转）
  - 类飞书富文本编辑：标题 / 引用 / 代码块 / 无序&有序列表 / 加粗斜体下划线删除线 / 链接 / 图片 / 字体颜色 / 背景高亮
  - 粘贴 Markdown 自动转富文本、「源码」模式直接编辑原始 Markdown、重开自动恢复上次文档
  - 保存为 Markdown 文件（`data/notes/{type}/{id}.md`，id 可含 `/` 表示多级目录）
- 接口（`ai-stock-web/notes.py`）：
  - `GET /api/notes?type=knowledge|review` 列出分类下文档与文件夹
  - `GET /api/notes/{type}/{id}` 读取单篇（返回 title + content）
  - `POST /api/notes` 保存（body: `{type,title,content,id?}`）
  - `POST /api/notes/folders` 新建文件夹（body: `{type,path}`）

### 投资日历系统（本机 cron）

- 使用入口：`pages/home.html` -> “进入投资日历与每日定时检测”
- 展示能力：
  - 按“今天/未来7天/本月/全部”筛选
  - 按公司与事件类型筛选
  - 以“按日期日程卡片”展示当天事件（日期 + 事件列表）
  - 点击某一天查看“当天事件详情”
- 数据口径：
  - `calendar_companies.json` 维护重点公司池
  - `investment-calendar.json` 存储最新事件
  - `investment-calendar-log.json` 记录每次更新状态
  - 外部源优先：`SEC submissions API (data.sec.gov)`（美股公司）
  - 兜底策略：外部源失败时使用本地规则事件（`auto-mvp`）

#### 手动执行更新

- 在项目根目录执行：
  - `bash scripts/run_calendar_update.sh`
- 执行后会更新：
  - `data/investment-calendar.json`
  - `data/investment-calendar-log.json`

#### 本机 cron 配置示例

- 打开 cron 编辑：
  - `crontab -e`
- 示例：每天早上 07:30 执行一次（把路径替换为你的本机绝对路径）：
  - `30 7 * * * cd /Users/zhouli/Documents/work_space/Ai-base-stock-sys && /bin/bash scripts/run_calendar_update.sh >> data/cron.log 2>&1`
- 查看现有 cron：
  - `crontab -l`

### 核聚变环节页增强

- 点击主体卡片可查看深度信息：创始团队、成立时间、营收、技术理论、市场潜力分析
- 支持最多 3 家主体横向对比（评分、风险、路线、营收等）

### 量化指标（A 股年初至今涨跌榜）

- 使用入口：`pages/home.html` -> **量化指标入口**；亦可直接访问 `pages/quant-metrics.html`
- 展示能力：
  - 涨幅榜：按年初至今涨跌幅（`f25`）降序
  - 跌幅榜：按年初至今涨跌幅升序
  - 可配置每榜 20 / 30 / 50 条；默认排除 ST / 停牌
- 数据口径：
  - 在线：`https://push2.eastmoney.com/api/qt/clist/get`（沪深主板 + 创业板 + 科创板）
  - 兜底：`data/quant-metrics-fallback.json`
- 页面「筛选」区展示数据来源链接（东方财富行情页 + push2 接口）

### 量子计算环节页增强

- 点击主体卡片可查看实时股价（腾讯行情接口，支持 A/HK/US 可映射代码）
- 点击主体卡片可查看交易打分（综合分、领先/滞后、订单弹性、政策敏感度）
- 每个环节页包含长文本说明、流程链路图示与三张图表（趋势/结构/成熟度）
- 支持最多 3 家主体横向对比（评分、风险、路线、营收等）

## 股价接口说明（关键）

当前“点击公司显示股价”使用的是 **腾讯行情接口**（已实测可访问）：

- 接口地址：`https://qt.gtimg.cn/q=<SYMBOL>`
- 请求方式：`GET`
- 返回格式：字符串（`~` 分隔），示例：`v_sh600584="1~长电科技~600584~45.51~44.03~...";`
- 解析字段（当前实现）：
  - 第 4 段（索引 3）：最新价
  - 第 5 段（索引 4）：昨收价
  - 代码中计算：`涨跌额 = 最新价 - 昨收价`，`涨跌幅 = 涨跌额 / 昨收价`

代码位置：

- `assets/js/segment.js` 中 `fetchCompanyQuote()` 发起请求
- `assets/js/segment.js` 中 `renderQuoteData()` 渲染价格字段
- `assets/js/segment.js` 中 `buildTencentSymbol()` 做代码映射，例如：
  - `600584.SH -> sh600584`
  - `002371.SZ -> sz002371`
  - `0700.HK -> hk00700`
  - `AAPL -> usAAPL`

注意事项：

- 该接口为前端直连第三方公共接口，可能受网络、频率限制或区域访问策略影响
- 若接口不可用，页面会提示“股价接口暂不可用”
- 生产环境建议替换为自建后端行情服务或持牌数据源 API

补充：主页实时行情已改由自建 Python 后端提供（见「实时行情模块（Python 后端）」），
同样以腾讯行情为主源、东方财富为备源，并额外处理了单位与缓存；
环节页后续也可改为调用 `/api/quotes`，以复用同一套后端逻辑。

## 公司经营结构数据来源（关键）

当前页面中的“营收成分 / 利润成分 / 业务亮点 / 风险提示”来自本地维护数据文件：

- 数据文件：`data/company-details.json`
- 调用位置：`assets/js/segment.js` 中 `renderCompanyProfile()`
- 展示口径：字段中的 `period`（如 `FY2025E`、`FY2026Q1`）

当前来源属性：

- 该文件为**研究展示用的结构化样例数据**（用于前端交互与策略原型演示）
- 不等同于实时财报 API 自动拉取结果
- 各公司字段可按你的研究框架手动更新与扩展

建议的生产数据来源（可替换）：

- 公司年报/季报（官方公告）解析入库
- 持牌财务数据服务商 API（营收分部、利润分部、地区结构）
- 研报数据库二次清洗后写入 `company-details` 表（或 Neo4j 节点属性）

## 近三年数据与趋势图说明

- 点击环节页公司卡片后，页面会显示“近三年财务数据”
- 支持按年份切换查看（年按钮）
- 下方折线图展示营收与净利润的变化趋势
- 当前数据文件：`data/company-financial-history.json`
- 图表组件：`Chart.js`（CDN 引入）
- 数据来源：通过搜索引擎检索后，优先采用官方 IR/年报页面与财务聚合站（如 StockAnalysis、Yahoo Finance、公司投资者关系页面）进行结构化整理

## 主页宏观数据说明

- 主页优先实时拉取 FRED 数据（黄金、美债规模、10Y收益率）
- 若在线接口不可达，将自动切换到 `data/macro-fallback.json` 本地快照
- 页面状态栏会显示当前数据来源（实时或离线快照）
- 10Y美债收益率已接入你指定的 MacroMicro 页面：`https://sc.macromicro.me/charts/75/10-year-bond-yield-us-mid14`
- 美债规模已接入你指定的 MacroMicro 页面：`https://sc.macromicro.me/series/5554/us-federal-debt-total`

## 可扩展方向

- 将 `data/*.json` 替换为后端 API 或图数据库（Neo4j）接口
- 增加事件层（财报、政策、价格波动）并做时间轴回放
- 接入策略引擎，输出图谱因子分数与选股池

## 版本变更记录

### v2026.10.19-1

- 新增「实时行情」Python 后端（`backend/data/`，仅标准库）：
  - `realtime_quote.py`：行情抓取与快照生成（腾讯行情主源 + 东方财富兜底，支持 A 股 / 港股 / 美股 / 指数，单位已统一）
  - `quote_server.py`：本地服务 = 静态页面 + `/api/quotes`、`/api/watchlist`、`/api/health`（内置 5 秒缓存）
  - `run_quote_update.sh`：快照更新脚本（供本机 cron 调用）
- 新增数据文件：
  - `data/realtime-watchlist.json`（自选监控池）
  - `data/realtime-quotes.json`（实时行情快照，前端兜底）
- 主页 `pages/home.html` 新增「实时行情（自选监控池）」面板：
  - 展示代码 / 名称 / 现价 / 涨跌 / 涨跌幅 / 成交额 / 行情时间
  - 支持手动刷新与每 30 秒自动刷新；`/api/quotes` 不可达时自动降级为本地快照
  - URL 可带 `?codes=600584.SH,usAAPL` 临时查看指定标的
- 改动文件：`pages/home.html`、`assets/js/home.js`、`assets/css/styles.css`
- 使用入口：`python3 backend/data/quote_server.py --port 8000` 后访问 `http://localhost:8000/pages/home.html`

### v2026.05.17-2

- 项目目录整理：
  - `pages/`：全部 HTML 页面
  - `assets/css/`、`assets/js/`：样式与脚本
  - `data/`、`scripts/`：保持不变
  - 根目录 `index.html` 跳转至 `pages/home.html`
- 访问路径由 `/*.html` 调整为 `/pages/*.html`（根路径 `/` 仍可进入主页）。

### v2026.05.17-1

- 主页 `pages/home.html` 入口分区调整：
  - **子页面入口**：产业链图谱、证监会主席沿革、投资日历
  - **复盘入口**（独立区块）：每日复盘系统
  - **量化指标入口**（独立区块）：A 股年初至今涨跌榜

### v2026.04.22-1

- 新增“历任中国证监会主席沿革”页面：
  - `csrc-history.html` / `csrc-history.js`
  - `data/csrc-chairs.json`
- 新增时间轴视图（横向任期条），支持点击时间轴或卡片查看详情。
- 主页新增入口：`home.html` -> “查看历任中国证监会主席沿革”。

### v2026.04.22-2

- 新增“每日复盘系统（无后端版）”：
  - `review.html` / `review.js`
  - `review-editor.html` / `review-editor.js`
  - `review-detail.html` / `review-detail.js`
- 存储方式为浏览器 `localStorage`（键：`daily_reviews_v1`）。
- 支持按日期创建、编辑、查看复盘记录。
- 支持一键生成 AI 草稿模板并人工修订。
- 主页新增入口：`home.html` -> “进入每日复盘系统（无后端版）”。

### v2026.04.22-3

- 复盘系统新增历史筛选能力：
  - `review.html` 增加关键词筛选、标签筛选。
- 复盘系统新增 Markdown 导出能力：
  - 总览页支持单条记录导出 `review-YYYY-MM-DD.md`
  - 编辑页支持“导出当前为 MD”。

### v2026.04.30-1

- 新增“投资日历与每日定时检测”模块：
  - `investment-calendar.html` / `investment-calendar.js`
  - `data/calendar_companies.json`
  - `data/investment-calendar.json`
  - `data/investment-calendar-log.json`
  - `scripts/calendar_update.js`
  - `scripts/run_calendar_update.sh`
- 新增本机 cron 运行方案（README 提供配置示例）。
- 主页新增入口：`home.html` -> “进入投资日历与每日定时检测”。

### v2026.04.30-2

- 投资日历页面改为“按天日程安排”展示：
  - 每个日期卡片展示当天日期与事件条目
  - 点击日期卡片，在下方查看“当天事件详情”
- 改动文件：
  - `investment-calendar.html`
  - `investment-calendar.js`
  - `styles.css`

### v2026.05.01-1

- 投资日历数据源升级为“真实源 + 兜底”：
  - 外部真实源：SEC `data.sec.gov/submissions`（美股公司公告/财报）
  - 兜底：本地规则事件（外部源不可达时保留可用性）
- `calendar_update.js` 新增：
  - SEC 抓取与解析（10-Q/10-K/8-K/6-K/20-F）
  - 外部失败日志记录并继续输出兜底数据
- `calendar_companies.json` 新增美股公司 `cik` 字段。
- 投资日历页面状态栏新增“最近一次更新状态”展示。

### v2026.05.01-2

- 主页新增“中国央行黄金持仓（近3年月度）”面板：
  - 展示每月持仓吨数、环比变化、估算金价、折算人民币（亿元）
  - 增加双轴走势图（持仓吨数 / 折算人民币规模）
- 新增数据文件：
  - `data/pboc-gold-monthly.json`
- 改动文件：
  - `home.html`
  - `home.js`
  - `styles.css`

### v2026.05.01-3

- 修复主页“数据源：加载中...”可能长时间不刷新的问题：
  - `home.js` 为 FRED 请求增加 8 秒超时（`AbortController`）
  - 超时或失败时自动切换本地兜底数据并更新状态文案

### v2026.05.01-4

- 黄金模块改为“首页卡片点击跳转”：
  - 首页黄金价格卡片点击进入 `pboc-gold.html`
  - 央行黄金持仓图表/表格迁移到独立页面 `pboc-gold.html` + `pboc-gold.js`
- 保持首页宏观看板简洁，仅展示黄金现价，不直接展开月度明细。

### v2026.05.01-5

- 更正央行黄金模块数据声明：`data/pboc-gold-monthly.json` 明确标注为**本地示例数据**（非官方），并在 `pboc-gold.html`、`pboc-gold.js`、`home.html` 卡片说明与 README 文件说明中同步说明，避免与官方口径混淆。
