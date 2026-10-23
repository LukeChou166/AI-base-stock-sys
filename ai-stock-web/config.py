"""配置加载：优先 config.json，其次环境变量，最后默认值。"""
import json
import logging
import os
from pathlib import Path

logger = logging.getLogger("ai-stock-web.config")

BASE_DIR = Path(__file__).parent
CONFIG_PATH = BASE_DIR / "config.json"

_DEFAULTS = {
    "base_url": "https://api.deepseek.com",
    "api_key": "",
    "model": "deepseek-chat",
    # 前端模型下拉框可选项
    "models": ["qwen3.5-plus", "deepseek-reasoner"],
    "temperature": 0.7,
    "max_tokens": 2048,
    "system_prompt": "你是一个量化投资研究助手，请用中文简洁回答，数据引用请注明来源。",
    "timeout": 120,
    "port": 8000,
    # 项目根目录（Ai-base-stock-sys，静态站点 + 行情模块所在）
    # 本服务已位于 Ai-base-stock-sys/ai-stock-web/ 下，根目录即上一级
    "project_root": str(BASE_DIR.parent.resolve()),
}


def _mask(key: str) -> str:
    """日志中掩码显示 API Key，避免泄露。"""
    if not key:
        return "(空)"
    if len(key) <= 8:
        return key[:2] + "***"
    return key[:6] + "***" + key[-4:]


def load_config() -> dict:
    logger.info("配置文件路径: %s (存在=%s)", CONFIG_PATH, CONFIG_PATH.exists())
    cfg = dict(_DEFAULTS)
    if CONFIG_PATH.exists():
        try:
            file_cfg = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
            cfg.update(file_cfg)
            logger.info("已加载 config.json，包含字段: %s", sorted(file_cfg.keys()))
        except (json.JSONDecodeError, OSError) as e:
            logger.error("加载 config.json 失败，将使用默认配置: %s", e)
    else:
        logger.warning("config.json 不存在，使用默认配置（api_key 将为空）")
    # 环境变量覆盖
    for key in _DEFAULTS:
        env_name = f"AI_{key.upper()}"
        env_val = os.environ.get(env_name)
        if env_val is not None:
            logger.info("环境变量 %s 覆盖配置项 %s", env_name, key)
            cfg[key] = env_val
    # 数值类型修正
    cfg["temperature"] = float(cfg["temperature"])
    cfg["max_tokens"] = int(cfg["max_tokens"])
    cfg["timeout"] = int(cfg["timeout"])
    cfg["port"] = int(cfg["port"])
    # 规范化字符串配置，避免粘贴时带入空白导致校验失败
    cfg["api_key"] = str(cfg["api_key"]).strip()
    cfg["base_url"] = str(cfg["base_url"]).strip()

    logger.info(
        "最终配置: base_url=%s, api_key=%s, model=%s, project_root=%s, port=%s",
        cfg["base_url"], _mask(cfg["api_key"]), cfg["model"],
        cfg["project_root"], cfg["port"],
    )
    if not cfg["api_key"]:
        logger.error(
            "api_key 为空！请检查: 1) %s 中是否填写 api_key；"
            "2) 是否设置了环境变量 AI_API_KEY（当前=%s）",
            CONFIG_PATH, os.environ.get("AI_API_KEY", "(未设置)"),
        )
    return cfg


CONFIG = load_config()
