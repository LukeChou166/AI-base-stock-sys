/* AI 聊天组件（嵌入 home.html 顶部 #ai-chat-root）
 * 风格参考通义千问网页版；依赖后端：/api/models、/api/chat（SSE）
 */
(function () {
  const root = document.getElementById("ai-chat-root");
  if (!root) return;

  const HISTORY_LIMIT = 20;
  let history = [];
  let busy = false;

  root.innerHTML = `
    <div class="ai-chat">
      <div class="ai-chat-head">
        <span class="ai-chat-title">AI 助手</span>
        <span class="ai-chat-badge">流式对话</span>
        <span class="ai-chat-spacer"></span>
        <select id="aiChatModel" class="ai-chat-select" title="选择模型"></select>
        <select id="aiChatReasoning" class="ai-chat-select" title="推理深度">
          <option value="off">推理：关闭</option>
          <option value="low">推理：低</option>
          <option value="high">推理：高</option>
        </select>
      </div>
      <div class="ai-chat-msgs" id="aiChatMsgs"></div>
      <div class="ai-chat-inputbar">
        <textarea id="aiChatInput" class="ai-chat-input" rows="1"
          placeholder="给 AI 助手发送消息…（Enter 发送，Shift+Enter 换行）"></textarea>
        <button id="aiChatSend" class="ai-chat-send" title="发送">↑</button>
      </div>
      <div class="ai-chat-hint">内容由 AI 生成，仅供参考，不构成投资建议</div>
    </div>`;

  const msgsEl = root.querySelector("#aiChatMsgs");
  const inputEl = root.querySelector("#aiChatInput");
  const sendBtn = root.querySelector("#aiChatSend");
  const modelEl = root.querySelector("#aiChatModel");
  const reasoningEl = root.querySelector("#aiChatReasoning");

  // 加载可选模型列表
  fetch("/api/models")
    .then((r) => r.json())
    .then((data) => {
      const models = data.models || [];
      if (!models.length) return;
      const current = data.current || models[0];
      for (const m of models) {
        const opt = document.createElement("option");
        opt.value = m;
        opt.textContent = m;
        if (m === current) opt.selected = true;
        modelEl.appendChild(opt);
      }
    })
    .catch(() => {});

  function scrollBottom() {
    msgsEl.scrollTop = msgsEl.scrollHeight;
  }

  function addMsg(cls, text) {
    const div = document.createElement("div");
    div.className = "ai-chat-msg " + cls;
    div.textContent = text;
    msgsEl.appendChild(div);
    scrollBottom();
    return div;
  }

  function addReasoning() {
    const details = document.createElement("details");
    details.className = "ai-chat-reasoning";
    details.innerHTML = `<summary>思考过程</summary><div class="ai-chat-reasoning-body"></div>`;
    msgsEl.appendChild(details);
    scrollBottom();
    return details.querySelector(".ai-chat-reasoning-body");
  }

  function autoGrow() {
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + "px";
  }

  async function send() {
    const text = inputEl.value.trim();
    if (!text || busy) return;
    busy = true;
    sendBtn.disabled = true;
    inputEl.value = "";
    autoGrow();
    addMsg("user", text);

    const replyEl = addMsg("assistant", "");
    let reply = "";
    let reasoningBody = null;
    let reasoningText = "";

    try {
      const resp = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: text,
          history,
          model: modelEl.value,
          reasoning: reasoningEl.value,
        }),
      });
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop();
        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          let evt;
          try { evt = JSON.parse(line.slice(5)); } catch { continue; }
          if (evt.type === "delta") {
            reply += evt.content;
            replyEl.textContent = reply;
            scrollBottom();
          } else if (evt.type === "reasoning") {
            if (!reasoningBody) reasoningBody = addReasoning();
            reasoningText += evt.content;
            reasoningBody.textContent = reasoningText;
            reasoningBody.scrollTop = reasoningBody.scrollHeight;
          } else if (evt.type === "error") {
            addMsg("error", evt.content);
          }
        }
      }
      history.push({ role: "user", content: text });
      if (reply) history.push({ role: "assistant", content: reply });
      history = history.slice(-HISTORY_LIMIT);
    } catch (e) {
      addMsg("error", "请求异常: " + e.message);
    } finally {
      busy = false;
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  sendBtn.addEventListener("click", send);
  inputEl.addEventListener("input", autoGrow);
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });
})();
