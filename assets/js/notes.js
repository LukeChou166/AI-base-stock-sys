/* 知识分享 · 复盘 编辑器
 * - 左侧按分类（知识分享/复盘）列出文档，可新建
 * - 右侧为富文本编辑区（contenteditable + 工具栏），保存为 Markdown
 * - 通过 ai-stock-web 的 /api/notes 接口读写
 */
(() => {
  "use strict";

  const TYPES = ["knowledge", "review"];
  const editor = document.getElementById("editor");
  const titleInput = document.getElementById("note-title");
  const treeEl = document.getElementById("tree");
  const breadcrumbEl = document.getElementById("breadcrumb");
  const tabsEl = document.getElementById("tabs");
  const saveBtn = document.getElementById("save-note");
  const blockType = document.getElementById("block-type");

  const state = {
    type: "knowledge",
    id: null,          // 文档相对路径（含 / 表示多级目录）
    title: "",
    items: [],         // 文档列表 [{id, title}]
    folders: [],       // 文件夹相对路径列表
    expanded: new Set(), // 已展开的文件夹路径
    rootExpanded: true,  // 根节点（当前分类）是否展开
  };

  // 默认文字色（与 CSS --text 一致）；等于该色的字色不写入 Markdown，保持干净
  const DEFAULT_TEXT_COLOR = "#1f2937";
  // 字体颜色板（第一项为「默认」，即不带颜色标记）
  const FONT_COLORS = ["", "#8f959e", "#f5222d", "#fa8c16", "#fadb14", "#52c41a", "#1677ff", "#a855f7"];
  // 背景颜色板（第一项为「无背景」）
  const BG_COLORS = [
    "none", "#f5f5f5", "#fce8e6", "#fff3e0", "#fff9c4", "#e8f5e9", "#e3f2fd", "#f3e5f5",
    "#bfbfbf", "#f5222d", "#fa8c16", "#fadb14", "#52c41a", "#1677ff", "#a855f7",
  ];
  // 颜色值 -> 中文名（悬停工具提示用）
  const COLOR_NAMES = {
    "": "默认",
    "none": "无背景",
    "#8f959e": "灰色", "#bfbfbf": "灰色", "#f5f5f5": "浅灰",
    "#f5222d": "红色", "#fce8e6": "浅红",
    "#fa8c16": "橙色", "#fff3e0": "浅橙",
    "#fadb14": "黄色", "#fff9c4": "浅黄",
    "#52c41a": "绿色", "#e8f5e9": "浅绿",
    "#1677ff": "蓝色", "#e3f2fd": "浅蓝",
    "#a855f7": "紫色", "#f3e5f5": "浅紫",
  };

  // 记住上次打开的文档，重新打开时自动恢复
  const LAST_KEY = "notes:last-open";

  function rememberLast() {
    try {
      if (state.id) localStorage.setItem(LAST_KEY, JSON.stringify({ type: state.type, id: state.id }));
      else localStorage.removeItem(LAST_KEY);
    } catch { /* 忽略 */ }
  }

  function readLast() {
    try {
      const v = JSON.parse(localStorage.getItem(LAST_KEY) || "null");
      return v && v.type && v.id ? v : null;
    } catch {
      return null;
    }
  }

  /* ---------------------------- Markdown 序列化 ---------------------------- */

  function inlineToMarkdown(node) {
    let out = "";
    node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        out += n.textContent;
      } else if (n.nodeName === "BR") {
        out += "\n";
      } else if (n.nodeName === "STRONG" || n.nodeName === "B") {
        out += `**${inlineToMarkdown(n)}**`;
      } else if (n.nodeName === "EM" || n.nodeName === "I") {
        out += `*${inlineToMarkdown(n)}*`;
      } else if (n.nodeName === "S" || n.nodeName === "DEL" || n.nodeName === "STRIKE") {
        out += `~~${inlineToMarkdown(n)}~~`;
      } else if (n.nodeName === "CODE") {
        out += `\`${n.textContent}\``;
      } else if (n.nodeName === "A") {
        out += `[${inlineToMarkdown(n)}](${n.getAttribute("href") || ""})`;
      } else if (n.nodeName === "IMG") {
        out += `![${n.alt || ""}](${n.getAttribute("src") || ""})`;
      } else if (n.nodeName === "MARK") {
        const style = (n.getAttribute("style") || "").toLowerCase();
        if (style.includes("transparent")) out += inlineToMarkdown(n);
        else if (style) out += `<mark style="${n.getAttribute("style")}">${inlineToMarkdown(n)}</mark>`;
        else out += `<mark>${inlineToMarkdown(n)}</mark>`;
      } else if (n.nodeName === "FONT") {
        const color = (n.getAttribute("color") || "").toLowerCase();
        const bgMatch = (n.getAttribute("style") || "").match(/background-color:\s*([^;]+)/);
        if (bgMatch) {
          out += `<mark style="background-color:${bgMatch[1]}">${inlineToMarkdown(n)}</mark>`;
        } else if (color && color !== DEFAULT_TEXT_COLOR) {
          out += `<font color="${color}">${inlineToMarkdown(n)}</font>`;
        } else {
          out += inlineToMarkdown(n); // 默认字色不写入标记
        }
      } else if (n.nodeName === "SPAN") {
        const style = n.getAttribute("style") || "";
        const bgMatch = style.match(/background-color:\s*([^;]+)/);
        const colorMatch = style.match(/(^|[^-])color:\s*([^;]+)/);
        if (bgMatch) {
          out += `<mark style="background-color:${bgMatch[1]}">${inlineToMarkdown(n)}</mark>`;
        } else if (colorMatch && colorMatch[2].toLowerCase() !== DEFAULT_TEXT_COLOR) {
          out += `<font color="${colorMatch[2]}">${inlineToMarkdown(n)}</font>`;
        } else {
          out += inlineToMarkdown(n);
        }
      } else {
        out += inlineToMarkdown(n); // 其余内联节点（u 等）递归取文本
      }
    });
    return out;
  }

  function blocksToMarkdown() {
    const lines = [];
    editor.childNodes.forEach((block) => {
      if (block.nodeType !== 1) return;
      const tag = block.nodeName;
      if (tag === "H1") lines.push(`# ${inlineToMarkdown(block)}`, "");
      else if (tag === "H2") lines.push(`## ${inlineToMarkdown(block)}`, "");
      else if (tag === "H3") lines.push(`### ${inlineToMarkdown(block)}`, "");
      else if (tag === "BLOCKQUOTE") {
        inlineToMarkdown(block).split("\n").forEach((l) => lines.push(`> ${l}`));
        lines.push("");
      } else if (tag === "PRE") {
        lines.push("```", block.textContent.replace(/\n$/, ""), "```", "");
      } else if (tag === "UL") {
        block.querySelectorAll("li").forEach((li) => lines.push(`- ${inlineToMarkdown(li)}`));
        lines.push("");
      } else if (tag === "OL") {
        let i = 1;
        block.querySelectorAll("li").forEach((li) => lines.push(`${i++}. ${inlineToMarkdown(li)}`));
        lines.push("");
      } else if (tag === "P" || tag === "DIV") {
        lines.push(inlineToMarkdown(block), "");
      }
    });
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  }

  /* ---------------------------- Markdown 解析（回到编辑区） ---------------------------- */

  function escapeHtml(text) {
    return text
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function inlineToHtml(text) {
    // 先保护颜色/高亮的行内 HTML，避免被转义
    const stash = [];
    let s = String(text).replace(
      /<font[^>]*>[\s\S]*?<\/font>|<mark[^>]*>[\s\S]*?<\/mark>/g,
      (m) => {
        stash.push(m);
        return `\u0000${stash.length - 1}\u0000`;
      }
    );
    s = escapeHtml(s);
    s = s.replace(/`([^`\n]+)`/g, (_, c) => `<code>${c}</code>`);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, url) => `<img src="${url}" alt="${alt}">`);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, url) => `<a href="${url}">${t}</a>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
    s = s.replace(/~~([^~]+)~~/g, "<s>$1</s>");
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => stash[+i]);
    return s;
  }

  function markdownToHtml(md) {
    const lines = (md || "").split("\n");
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^```/.test(line)) {
        const code = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
        i++; // 跳过结束 ``` 行
        out.push(`<pre>${escapeHtml(code.join("\n"))}</pre>`);
        continue;
      }
      if (/^###\s/.test(line)) { out.push(`<h3>${inlineToHtml(line.slice(4))}</h3>`); i++; continue; }
      if (/^##\s/.test(line)) { out.push(`<h2>${inlineToHtml(line.slice(3))}</h2>`); i++; continue; }
      if (/^#\s/.test(line)) { out.push(`<h1>${inlineToHtml(line.slice(2))}</h1>`); i++; continue; }
      if (/^>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) { buf.push(lines[i].replace(/^>\s?/, "")); i++; }
        out.push(`<blockquote>${buf.map(inlineToHtml).join("<br>")}</blockquote>`);
        continue;
      }
      if (/^[-*]\s/.test(line)) {
        const buf = [];
        while (i < lines.length && /^[-*]\s/.test(lines[i])) { buf.push(`<li>${inlineToHtml(lines[i].replace(/^[-*]\s/, ""))}</li>`); i++; }
        out.push(`<ul>${buf.join("")}</ul>`);
        continue;
      }
      if (/^\d+\.\s/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\d+\.\s/.test(lines[i])) { buf.push(`<li>${inlineToHtml(lines[i].replace(/^\d+\.\s/, ""))}</li>`); i++; }
        out.push(`<ol>${buf.join("")}</ol>`);
        continue;
      }
      if (line.trim() === "") { i++; continue; }
      const buf = [line];
      i++;
      while (i < lines.length && lines[i].trim() !== "" && !/^(#{1,3}\s|```|>\s?|[-*]\s|\d+\.\s)/.test(lines[i])) {
        buf.push(lines[i]);
        i++;
      }
      out.push(`<p>${buf.map(inlineToHtml).join("<br>")}</p>`);
    }
    return out.join("");
  }

  /* ---------------------------- 数据读写 ---------------------------- */

  async function api(path, options) {
    const res = await fetch(`/api/notes${path}`, options);
    if (!res.ok) {
      if (res.status === 501) {
        throw new Error(
          "HTTP 501：当前服务不支持笔记接口。请用 ai-stock-web 的 FastAPI 启动：" +
            "cd ai-stock-web && .venv/bin/python -m uvicorn main:app --port 8787" +
            "（不要用 backend/data/quote_server.py 或 python -m http.server）"
        );
      }
      const detail = await res.json().catch(() => ({}));
      throw new Error(detail.detail || `HTTP ${res.status}`);
    }
    return res.json();
  }

  function typeLabel() {
    return state.type === "knowledge" ? "知识分享" : "复盘";
  }

  function setBreadcrumb() {
    const parts = state.id ? state.id.split("/") : [];
    breadcrumbEl.textContent = [typeLabel(), ...parts].join(" › ");
  }

  function slugify(s) {
    const slug = s.trim().replace(/[^0-9a-zA-Z\u4e00-\u9fff_-]+/g, "-").replace(/^-+|-+$/g, "");
    return slug || "untitled";
  }

  function encodeNotePath(id) {
    return id.split("/").map(encodeURIComponent).join("/");
  }

  async function loadList() {
    const data = await api(`?type=${state.type}`);
    state.items = data.items || [];
    state.folders = data.folders || [];
    renderTree();
  }

  /* ---------------------------- 目录树 ---------------------------- */

  function buildTree() {
    const root = { children: new Map() };
    const ensureFolder = (path) => {
      const parts = path.split("/");
      let cur = root;
      parts.forEach((name) => {
        const full = cur === root ? name : `${cur.path}/${name}`;
        if (!cur.children.has(name)) {
          cur.children.set(name, { kind: "folder", name, path: full, children: new Map() });
        }
        cur = cur.children.get(name);
      });
    };
    state.folders.forEach(ensureFolder);
    state.items.forEach((it) => {
      const parts = it.id.split("/");
      let cur = root;
      parts.forEach((name, i) => {
        if (i === parts.length - 1) {
          cur.children.set(name, { kind: "doc", name, id: it.id, title: it.title });
        } else {
          const full = cur === root ? name : `${cur.path}/${name}`;
          if (!cur.children.has(name)) {
            cur.children.set(name, { kind: "folder", name, path: full, children: new Map() });
          }
          cur = cur.children.get(name);
        }
      });
    });
    return root;
  }

  function sortedChildren(map) {
    return [...map.values()].sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "folder" ? -1 : 1;
      return (a.name || "").localeCompare(b.name || "", "zh");
    });
  }

  function toggleFolder(path) {
    if (state.expanded.has(path)) state.expanded.delete(path);
    else state.expanded.add(path);
    renderTree();
  }

  // 自动展开某文档的所有祖先文件夹
  function expandTo(id) {
    const parts = id.split("/");
    let cur = "";
    parts.slice(0, -1).forEach((p) => {
      cur = cur ? `${cur}/${p}` : p;
      state.expanded.add(cur);
    });
  }

  function renderRootRow() {
    const row = document.createElement("div");
    row.className = "tree-row";
    row.innerHTML = `
      <span class="tree-toggle">${state.rootExpanded ? "▾" : "▸"}</span>
      <span class="tree-label" style="font-weight:600">${typeLabel()}</span>
      <span class="row-actions">
        <button data-act="doc" title="在此新建文档">＋</button>
        <button data-act="folder" title="在此新建文件夹">＋夹</button>
      </span>`;
    row.querySelector(".tree-toggle").addEventListener("click", (e) => {
      e.stopPropagation();
      state.rootExpanded = !state.rootExpanded;
      renderTree();
    });
    row.querySelector('[data-act="doc"]').addEventListener("click", (e) => {
      e.stopPropagation();
      createNote("");
    });
    row.querySelector('[data-act="folder"]').addEventListener("click", (e) => {
      e.stopPropagation();
      createFolder("");
    });
    return row;
  }

  function renderNode(node) {
    const row = document.createElement("div");
    row.className = "tree-row";
    if (node.kind === "doc") {
      row.classList.toggle("active", node.id === state.id);
      row.innerHTML = `<span class="tree-toggle leaf">▸</span><span class="tree-label">${escapeHtml(node.title)}</span>`;
      row.addEventListener("click", () => loadDoc(node.id));
      return row;
    }
    const expanded = state.expanded.has(node.path);
    row.innerHTML = `
      <span class="tree-toggle">${expanded ? "▾" : "▸"}</span>
      <span class="tree-label">${escapeHtml(node.name)}</span>
      <span class="row-actions">
        <button data-act="doc" title="在此新建文档">＋</button>
        <button data-act="folder" title="在此新建子文件夹">＋夹</button>
      </span>`;
    row.addEventListener("click", () => toggleFolder(node.path));
    row.querySelector('[data-act="doc"]').addEventListener("click", (e) => {
      e.stopPropagation();
      createNote(node.path);
    });
    row.querySelector('[data-act="folder"]').addEventListener("click", (e) => {
      e.stopPropagation();
      createFolder(node.path);
    });
    const frag = document.createDocumentFragment();
    frag.appendChild(row);
    if (expanded) {
      const container = document.createElement("div");
      container.className = "tree-children";
      sortedChildren(node.children).forEach((c) => container.appendChild(renderNode(c)));
      frag.appendChild(container);
    }
    return frag;
  }

  function renderTree() {
    treeEl.innerHTML = "";
    const root = buildTree();
    const children = sortedChildren(root.children);
    if (!children.length) {
      treeEl.innerHTML = '<div class="tree-empty">暂无文档，点「＋ 文档」开始</div>';
      return;
    }
    treeEl.appendChild(renderRootRow());
    if (state.rootExpanded) {
      const container = document.createElement("div");
      container.className = "tree-children";
      children.forEach((c) => container.appendChild(renderNode(c)));
      treeEl.appendChild(container);
    }
  }

  /* ---------------------------- 文档读写 ---------------------------- */

  async function loadDoc(id) {
    const doc = await api(`/${state.type}/${encodeNotePath(id)}`);
    state.id = id;
    state.title = doc.title;
    titleInput.value = doc.title;
    editor.innerHTML = markdownToHtml(doc.content);
    refreshOutline();
    expandTo(id);
    setBreadcrumb();
    rememberLast();
    await loadList(); // 拉取 items/folders 后渲染目录树（含自动展开到当前文档）
  }

  async function save() {
    const content = rawMode ? rawEditor.value : blocksToMarkdown();
    const title = titleInput.value.trim() || "无标题";
    saveBtn.disabled = true;
    try {
      const res = await api("", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: state.type, id: state.id, title, content }),
      });
      state.id = res.id;
      state.title = res.title;
      titleInput.value = res.title;
      setBreadcrumb();
      rememberLast();
      await loadList();
      flash("已保存");
    } catch (err) {
      alert(`保存失败：${err.message}`);
    } finally {
      saveBtn.disabled = false;
    }
  }

  // 清空编辑区（不弹窗），用于切换分类/初始化
  function resetEditor() {
    state.id = null;
    state.title = "";
    titleInput.value = "";
    editor.innerHTML = "<p><br></p>";
    refreshOutline();
    setBreadcrumb();
    rememberLast(); // 清空「上次打开」
  }

  // 新建文档：folderPath 为空表示在当前分类根下，否则在该文件夹下
  async function createNote(folderPath) {
    const title = prompt("文档标题：");
    if (!title || !title.trim()) return;
    const slug = slugify(title.trim());
    const id = folderPath ? `${folderPath}/${slug}` : slug;
    state.id = id;
    state.title = title.trim();
    titleInput.value = title.trim();
    editor.innerHTML = "<p><br></p>";
    refreshOutline();
    expandTo(id);
    setBreadcrumb();
    rememberLast();
    await save();
    editor.focus();
  }

  async function createFolder(parentPath) {
    const name = prompt("文件夹名称：");
    if (!name || !name.trim()) return;
    const path = parentPath ? `${parentPath}/${slugify(name.trim())}` : slugify(name.trim());
    try {
      await api("/folders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: state.type, path }),
      });
      if (parentPath) state.expanded.add(parentPath);
      else state.rootExpanded = true;
      await loadList();
    } catch (err) {
      alert(`新建文件夹失败：${err.message}`);
    }
  }

  function flash(msg) {
    saveBtn.textContent = msg;
    setTimeout(() => (saveBtn.textContent = "保存"), 1200);
  }

  /* ---------------------------- 工具栏 / 编辑 ---------------------------- */

  // 保存/恢复选区：点击工具栏按钮或颜色选择器会抢走焦点、丢失选区，
  // 应用格式前先恢复，避免「选中文字后点加粗/改色没反应」。
  let savedRange = null;

  function saveSelection() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount && editor.contains(sel.anchorNode)) {
      savedRange = sel.getRangeAt(0).cloneRange();
    }
  }

  function restoreSelection() {
    if (!savedRange) return;
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(savedRange);
  }

  function exec(cmd, value) {
    editor.focus();
    restoreSelection();
    document.execCommand(cmd, false, value);
  }

  editor.addEventListener("mouseup", saveSelection);
  editor.addEventListener("keyup", saveSelection);
  editor.addEventListener("blur", saveSelection);

  /* ---------------------------- 颜色面板（仿飞书） ---------------------------- */

  const colorMenuWrap = document.querySelector(".color-menu-wrap");
  const popup = document.getElementById("color-popup");
  const popupTitle = document.getElementById("popup-title");
  const fontPaletteEl = document.getElementById("font-palette");
  const bgPaletteEl = document.getElementById("bg-palette");
  let popupMode = null; // "font" | "bg" | null

  // 悬停颜色块时显示中文名的小提示
  const tooltipEl = document.createElement("div");
  tooltipEl.className = "color-tooltip";
  document.body.appendChild(tooltipEl);

  function showTooltip(target, text) {
    tooltipEl.textContent = text;
    tooltipEl.style.display = "block";
    const r = target.getBoundingClientRect();
    tooltipEl.style.left = `${r.left + r.width / 2}px`;
    tooltipEl.style.top = `${r.top - 6}px`;
  }

  function hideTooltip() {
    tooltipEl.style.display = "none";
  }

  function bindSwatchHover(el, key) {
    const name = COLOR_NAMES[key];
    if (!name) return;
    el.addEventListener("mouseenter", () => showTooltip(el, name));
    el.addEventListener("mouseleave", hideTooltip);
  }

  // 解除颜色标记：把匹配节点的子节点上移一层后删除
  function unwrapColored(match) {
    editor.querySelectorAll("font, span, mark").forEach((el) => {
      if (!match(el)) return;
      while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
      el.remove();
    });
    editor.normalize();
  }

  const isDefaultFont = (el) =>
    (el.getAttribute("color") || "").toLowerCase() === DEFAULT_TEXT_COLOR;
  const hasTransparentBg = (el) =>
    (el.getAttribute("style") || "").toLowerCase().includes("transparent");

  function applyFontColor(color) {
    exec("foreColor", color || DEFAULT_TEXT_COLOR);
    if (!color) unwrapColored(isDefaultFont); // 默认 = 清除字色标记
    saveSelection();
  }

  function applyBgColor(color) {
    if (color === "none") {
      exec("hiliteColor", "transparent");
      unwrapColored(hasTransparentBg); // 无背景 = 清除高亮标记
    } else {
      exec("hiliteColor", color);
    }
    saveSelection();
  }

  function resetColors() {
    applyFontColor("");
    applyBgColor("none");
    setSelectedFontSwatch("");
    setSelectedBgSwatch("none");
  }

  function buildFontPalette() {
    FONT_COLORS.forEach((c) => {
      const b = document.createElement("button");
      b.className = "swatch";
      b.style.color = c || DEFAULT_TEXT_COLOR;
      b.textContent = "A";
      b.dataset.color = c;
      if (!c) b.classList.add("selected");
      b.addEventListener("click", () => {
        applyFontColor(c);
        setSelectedFontSwatch(c);
      });
      bindSwatchHover(b, c);
      fontPaletteEl.appendChild(b);
    });
  }

  function buildBgPalette() {
    BG_COLORS.forEach((c) => {
      const b = document.createElement("button");
      b.className = "swatch";
      if (c === "none") b.classList.add("none");
      else b.style.background = c;
      b.dataset.color = c;
      if (c === "none") b.classList.add("selected");
      b.addEventListener("click", () => {
        applyBgColor(c);
        setSelectedBgSwatch(c);
      });
      bindSwatchHover(b, c);
      bgPaletteEl.appendChild(b);
    });
  }

  function setSelectedFontSwatch(color) {
    fontPaletteEl.querySelectorAll(".swatch").forEach((s) =>
      s.classList.toggle("selected", s.dataset.color === color)
    );
  }

  function setSelectedBgSwatch(color) {
    bgPaletteEl.querySelectorAll(".swatch").forEach((s) =>
      s.classList.toggle("selected", s.dataset.color === color)
    );
  }

  function showPopup(mode) {
    if (popupMode === mode && !popup.hidden) {
      popup.hidden = true;
      popupMode = null;
      return;
    }
    popupMode = mode;
    popupTitle.textContent = mode === "font" ? "字体颜色" : "背景颜色";
    fontPaletteEl.hidden = mode !== "font";
    bgPaletteEl.hidden = mode !== "bg";
    popup.hidden = false;
  }

  document.getElementById("font-color-btn").addEventListener("click", () => showPopup("font"));
  document.getElementById("bg-color-btn").addEventListener("click", () => showPopup("bg"));
  document.getElementById("reset-color").addEventListener("click", resetColors);

  // 面板内点击不抢焦点（保住编辑区选区）；点击面板外关闭
  colorMenuWrap.addEventListener("mousedown", (e) => {
    if (e.target.closest("button")) e.preventDefault();
    e.stopPropagation();
  });
  document.addEventListener("mousedown", (e) => {
    if (!popup.hidden && !e.target.closest(".color-menu-wrap")) {
      popup.hidden = true;
      popupMode = null;
    }
  });

  buildFontPalette();
  buildBgPalette();

  function refreshBlockType() {
    const sel = window.getSelection();
    let node = sel && sel.anchorNode ? (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentNode) : null;
    while (node && node !== editor && node.nodeType === 1) {
      const tag = node.nodeName;
      if (["H1", "H2", "H3", "BLOCKQUOTE", "PRE", "P"].includes(tag)) {
        blockType.value = tag === "P" ? "p" : tag.toLowerCase();
        return;
      }
      if (tag === "LI") { blockType.value = "p"; return; }
      node = node.parentNode;
    }
  }

  tabsEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".tab");
    if (!btn) return;
    state.type = btn.dataset.type;
    tabsEl.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === btn));
    state.expanded.clear();
    state.rootExpanded = true;
    resetEditor();
    loadList();
  });

  document.querySelector(".toolbar").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-cmd]");
    if (!btn) return;
    const cmd = btn.dataset.cmd;
    if (cmd === "createLink") {
      const url = prompt("链接地址：");
      if (url) exec("createLink", url);
    } else if (cmd === "insertImage") {
      const url = prompt("图片 URL：");
      if (url) exec("insertImage", url);
    } else {
      exec(cmd);
    }
  });

  blockType.addEventListener("change", () => {
    const value = blockType.value === "p" ? "p" : blockType.value;
    exec("formatBlock", value === "p" ? "p" : value);
  });

  document.addEventListener("selectionchange", refreshBlockType);

  saveBtn.addEventListener("click", save);
  document.getElementById("new-note").addEventListener("click", () => createNote(""));
  document.getElementById("new-folder").addEventListener("click", () => createFolder(""));

  /* ---------------------------- 文档目录（大纲） ---------------------------- */

  const outlinePanel = document.getElementById("outline-panel");
  const outlineList = document.getElementById("outline-list");
  const outlineToggleBtn = document.getElementById("outline-toggle");
  let outlineTimer = null;

  // 从编辑区标题生成目录；点击目录项滚动到对应标题
  function refreshOutline() {
    const headings = editor.querySelectorAll("h1, h2, h3");
    outlineList.innerHTML = "";
    if (!headings.length) {
      outlineList.innerHTML = '<div class="outline-empty">暂无标题，输入标题后自动生成</div>';
      return;
    }
    headings.forEach((h) => {
      const level = Number(h.nodeName[1]);
      const item = document.createElement("div");
      item.className = `outline-item lvl${level}`;
      item.textContent = h.textContent || "无标题";
      item.addEventListener("click", () => {
        h.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      outlineList.appendChild(item);
    });
  }

  outlineToggleBtn.addEventListener("click", () => {
    const collapsed = outlinePanel.classList.toggle("collapsed");
    outlineToggleBtn.textContent = collapsed ? "»" : "«";
    outlineToggleBtn.title = collapsed ? "展开目录" : "收起目录";
  });

  // 内容变化后延迟刷新目录（覆盖输入与工具栏改块类型）
  editor.addEventListener("input", () => {
    clearTimeout(outlineTimer);
    outlineTimer = setTimeout(refreshOutline, 300);
  });

  /* ---------------------------- 原始 Markdown 编辑 / 粘贴 ---------------------------- */

  const rawEditor = document.getElementById("raw-editor");
  const toggleRawBtn = document.getElementById("toggle-raw");
  const toolbarEl = document.querySelector(".toolbar");
  let rawMode = false;

  function setRawMode(on) {
    rawMode = on;
    editor.hidden = on;
    rawEditor.hidden = !on;
    toolbarEl.hidden = on; // 源码模式下隐藏格式化工具栏
    outlinePanel.classList.toggle("hidden", on);
    toggleRawBtn.textContent = on ? "富文本" : "源码";
    if (on) {
      rawEditor.value = blocksToMarkdown(); // 富文本 → Markdown 源码
    } else {
      editor.innerHTML = markdownToHtml(rawEditor.value); // Markdown 源码 → 富文本
      refreshOutline();
    }
  }

  toggleRawBtn.addEventListener("click", () => setRawMode(!rawMode));

  // 粘贴 Markdown 纯文本时，自动转成富文本块插入
  function looksLikeMarkdown(text) {
    return (
      /(^|\n)(#{1,6}\s|>\s?|[-*]\s|\d+\.\s|```)/.test(text) ||
      /\*\*[^*]+\*\*|`[^`]+`|!?\[[^\]]*\]\([^)]+\)/.test(text)
    );
  }

  function editorIsEmpty() {
    const c = editor.children;
    return (
      c.length === 0 ||
      (c.length === 1 && c[0].tagName === "P" && (c[0].innerHTML === "<br>" || c[0].textContent === ""))
    );
  }

  editor.addEventListener("paste", (e) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text || !looksLikeMarkdown(text)) return;
    e.preventDefault();
    const html = markdownToHtml(text);
    if (editorIsEmpty()) {
      // 空编辑器直接替换内容，避免 execCommand("insertHTML") 把标题等块结构拍平
      editor.innerHTML = html;
    } else {
      exec("insertHTML", html);
    }
    refreshOutline();
  });

  // 初始化：优先恢复上次打开的文档，否则新建
  const lastOpen = readLast();
  if (lastOpen && TYPES.includes(lastOpen.type) && lastOpen.id) {
    state.type = lastOpen.type;
    tabsEl.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.dataset.type === lastOpen.type)
    );
    loadDoc(lastOpen.id).catch(() => {
      resetEditor();
      loadList();
    });
  } else {
    resetEditor();
    loadList();
  }
})();
