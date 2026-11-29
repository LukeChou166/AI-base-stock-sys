"""知识分享 / 复盘 的 Markdown 文档接口。

存储约定：
- 根目录：Ai-base-stock-sys/data/notes/
- 每个分类一个子目录：knowledge（知识分享）、review（复盘）
- 每个文档一个 .md 文件：首行为 `# 标题`，其后为正文
- 文档 id = 文件名去扩展名

接口：
- GET  /api/notes?type=knowledge   列出该分类全部文档
- GET  /api/notes/{type}/{id}      读取单个文档（返回 title + content）
- POST /api/notes                  保存（新建或更新，body: {type,title,content,id?}）
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel

# 数据目录：Ai-base-stock-sys/data/notes（与 ai-stock-web 平级的上级目录）
NOTES_ROOT = Path(__file__).resolve().parent.parent / "data" / "notes"
ALLOWED_TYPES = ("knowledge", "review")
_SLUG_RE = re.compile(r"[^0-9a-zA-Z\u4e00-\u9fff_-]+")

router = APIRouter(prefix="/api/notes", tags=["notes"])


class NoteSaveBody(BaseModel):
    type: str
    title: str
    content: str
    id: Optional[str] = None


def _validate_type(note_type: str) -> str:
    if note_type not in ALLOWED_TYPES:
        raise HTTPException(400, f"未知分类：{note_type}，可选 {list(ALLOWED_TYPES)}")
    return note_type


def _type_dir(note_type: str) -> Path:
    return NOTES_ROOT / note_type


def _slugify(text: str) -> str:
    slug = _SLUG_RE.sub("-", text.strip()).strip("-")
    return slug or "untitled"


def _validate_id(note_id: str) -> str:
    """校验文档/文件夹相对路径：去首尾斜杠、禁止路径穿越（..）。"""
    note_id = note_id.strip().strip("/")
    if not note_id or ".." in note_id.split("/"):
        raise HTTPException(400, f"非法路径：{note_id!r}")
    return note_id


def _split_title(markdown: str) -> tuple[str, str]:
    """把全文拆成 (title, content)；标题取首个一级标题行。"""
    title = "未命名"
    content = markdown
    match = re.match(r"^#\s+(.+?)\s*$", markdown, flags=re.M)
    if match:
        title = match.group(1).strip()
        content = markdown[match.end():].lstrip("\n")
    return title, content


def _read_note(note_type: str, note_id: str) -> dict:
    path = _type_dir(note_type) / f"{note_id}.md"
    if not path.is_file():
        raise HTTPException(404, f"文档不存在：{note_type}/{note_id}")
    title, content = _split_title(path.read_text(encoding="utf-8"))
    return {"id": note_id, "type": note_type, "title": title, "content": content}


@router.get("")
def list_notes(type: str = Query("knowledge", description="分类：knowledge|review")):
    note_type = _validate_type(type)
    folder = _type_dir(note_type)
    result = {"items": [], "folders": []}
    if not folder.is_dir():
        return result
    # 文档：递归收集 *.md，id 为相对路径（可含 / 表示多级目录）
    for f in sorted(folder.rglob("*.md"), key=lambda p: p.stat().st_mtime, reverse=True):
        rel = f.relative_to(folder).as_posix()
        title, _ = _split_title(f.read_text(encoding="utf-8"))
        result["items"].append({"id": rel[:-3], "type": note_type, "title": title})
    # 文件夹：递归收集所有子目录（含空目录）
    result["folders"] = sorted(
        {p.relative_to(folder).as_posix() for p in folder.rglob("*") if p.is_dir()}
    )
    return result


@router.get("/{note_type}/{note_id:path}")
def get_note(note_type: str, note_id: str):
    return _read_note(_validate_type(note_type), _validate_id(note_id))


class FolderBody(BaseModel):
    type: str
    path: str


@router.post("/folders")
def create_folder(body: FolderBody):
    note_type = _validate_type(body.type)
    rel = _validate_id(body.path)
    folder = _type_dir(note_type) / rel
    folder.mkdir(parents=True, exist_ok=True)
    return {"path": rel, "type": note_type}


@router.post("")
def save_note(body: NoteSaveBody):
    note_type = _validate_type(body.type)
    note_id = _validate_id(body.id) if body.id else _slugify(body.title)
    folder = _type_dir(note_type)
    folder.mkdir(parents=True, exist_ok=True)

    # 若前端传了旧 id 且与新的 title 生成的 id 不同，删除旧文件避免残留
    if body.id and body.id != note_id:
        old_path = folder / f"{_validate_id(body.id)}.md"
        if old_path.is_file():
            old_path.unlink()

    markdown = f"# {body.title.strip()}\n\n{body.content}"
    path = folder / f"{note_id}.md"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(markdown, encoding="utf-8")
    return {"id": note_id, "type": note_type, "title": body.title.strip()}
