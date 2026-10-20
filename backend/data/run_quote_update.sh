#!/usr/bin/env bash
set -euo pipefail

# 实时行情快照更新（供本机 cron 调用）
# 产出：data/realtime-quotes.json（前端在后端 API 不可用时的兜底快照）

ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
PYTHON_BIN="${PYTHON_BIN:-python3}"

cd "$ROOT_DIR"
"$PYTHON_BIN" "./backend/data/realtime_quote.py"
