// 빌드 도구와 프레임워크 없이 쓰는 채팅 패널. 메시지 형식은 runtime/src/types.ts, 스타일은 agent-chat.css.
// 모델이 쓴 글은 텍스트 노드로만 넣는다.
const AGENTS = ["claude", "codex", "agy"];
const TITLES = { claude: "Claude", codex: "Codex", agy: "agy" };
const SUBSCRIPTION = { claude: "Claude 구독 계정", codex: "ChatGPT 구독 계정", agy: "Google 계정" };
const STATUS = { checking: "확인 중…", signedOut: "로그인 필요", signedIn: "로그인됨", signingIn: "로그인 중", error: "확인 실패" };
const AGY_WARNING = "agy는 이 PC의 파일을 승인 없이 읽을 수 있습니다. 앱 데이터에 섞인 지시 때문에 파일이 읽힐 수 있습니다.";

/** 요소를 만든다. 문자열 자식은 텍스트 노드가 된다. */
function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === false) continue;
    if (key.startsWith("on")) node[key] = value;
    else if (key === "class") node.className = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

/** 굵게와 인라인 코드만 서식으로 바꾼다. */
function inline(text) {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return h("strong", {}, inline(part.slice(2, -2)));
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return h("code", {}, part.slice(1, -1));
    return part;
  });
}

function reply(text) {
  const blocks = [];
  let split = true;
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      split = true;
      continue;
    }
    const item = /^\s*[-*•]\s+(.*)$/.exec(line)?.[1];
    const list = item !== undefined;
    const content = item ?? line.replace(/^#{1,6}\s+/, "");
    const last = blocks.at(-1);
    if (last && !split && last.list === list) last.lines.push(content);
    else blocks.push({ list, lines: [content] });
    split = false;
  }
  return blocks.map((b) => (b.list ? h("ul", {}, b.lines.map((l) => h("li", {}, inline(l)))) : h("p", {}, inline(b.lines.join("\n")))));
}

/**
 * mount: 패널을 넣을 요소, toggle: 여닫는 버튼, suggestions: 빈 대화의 예시 문장
 * onApp(app, marks): 앱 상태를 받아 그린다. marks.changed와 marks.approving은 강조할 항목 ID의 Set이고, marks.running은 실행 중인 작업자(없으면 null)다.
 * selectedOf(app): 선택한 항목 [{ id, title }], deselect(ids): 선택 해제
 */
export function startChat({ mount, toggle: opener, suggestions, onApp, selectedOf, deselect }) {
  let state = null;
  let connected = false;
  let socket;
  let error = null;
  let showAccounts = false;
  let code = "";
  let confirming = null;
  let preferred = AGENTS.find((a) => a === localStorage.getItem("agent")) ?? "claude";
  const models = {};
  const chosen = {};
  const openRuns = new Set();
  let shownChat = "";

  const send = (message) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };
  const agent = () => (state?.agents.includes(preferred) ? preferred : (state?.agents[0] ?? preferred));
  const ready = () => connected && !!state?.agents.includes(agent()) && state.accounts[agent()]?.status !== "signedOut";

  // 다시 그려도 입력 중인 글이 남도록 뼈대는 한 번만 만든다.
  const workers = h("div", { class: "workers", role: "group", "aria-label": "작업자", translate: "no" });
  const accountButton = h("button", { type: "button", onclick: () => toggleAccounts(!showAccounts) }, "계정");
  const resetButton = h("button", { type: "button", onclick: () => send({ type: "reset" }) }, "새 대화");
  const closeButton = h("button", { type: "button", "aria-label": "채팅 닫기", onclick: () => setOpen(false) }, "닫기");
  const banner = h("div", { role: "status" });
  const accounts = h("div", { class: "accounts" });
  const log = h("div", { class: "log", role: "log", "aria-label": "대화" });
  const picked = h("div", { class: "picked" });
  const input = h("textarea", { name: "message", autocomplete: "off", rows: "2", "aria-label": "메시지" });
  const modelSelect = h("select", { "aria-label": "모델" });
  const sendButton = h("button", { type: "submit", class: "primary" }, "보내기");
  const stopButton = h("button", { type: "button", class: "stop", onclick: () => send({ type: "stop" }) }, "중지");
  const composer = h("form", { class: "composer" }, picked, input, h("div", { class: "composer-bar" }, modelSelect, sendButton, stopButton));
  const panel = h("aside", { class: "agent-chat", "aria-label": "작업자 채팅" }, h("header", {}, workers, h("span", {}, accountButton, resetButton, closeButton)), banner, accounts, log, composer);
  mount.append(panel);

  function setOpen(open) {
    panel.hidden = !open;
    opener.setAttribute("aria-expanded", String(open));
    localStorage.setItem("chatOpen", open ? "1" : "0");
  }
  opener.onclick = () => setOpen(panel.hidden);
  setOpen(localStorage.getItem("chatOpen") !== "0");

  function toggleAccounts(open) {
    showAccounts = open;
    if (open) for (const a of state?.agents ?? []) send({ type: "account", agent: a, action: "check" });
    render();
  }

  function submit() {
    const text = input.value.trim();
    if (!text || state?.running || !ready()) return;
    send({ type: "send", agent: agent(), model: chosen[agent()] ?? null, text });
    input.value = "";
    render();
  }
  composer.onsubmit = (e) => {
    e.preventDefault();
    submit();
  };
  input.oninput = () => (sendButton.disabled = !input.value.trim() || !ready());
  input.onkeydown = (e) => {
    // 한글 조합 중의 Enter는 전송이 아니다.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      submit();
    }
  };
  const loadModels = () => {
    if (!models[agent()]) send({ type: "models", agent: agent() });
  };
  modelSelect.onpointerdown = loadModels;
  modelSelect.onfocus = loadModels;
  modelSelect.onchange = () => (chosen[agent()] = modelSelect.value || undefined);

  /** 앱 표에서 강조할 항목 */
  function marks() {
    const changed = new Set();
    const approving = new Set();
    for (const item of state.chat) {
      if (item.kind === "receipt") for (const op of item.ops) for (const c of op.changes) c.undone || changed.add(c.itemId);
      if (item.kind === "approval" && item.status === "pending") item.itemIds.forEach((id) => approving.add(id));
    }
    return { changed, approving, running: state.running };
  }

  function renderModels() {
    const list = models[agent()] ?? [];
    modelSelect.replaceChildren(h("option", { value: "" }, "기본 모델"), ...list.map((m) => h("option", { value: m.id }, m.title)));
    modelSelect.value = chosen[agent()] ?? "";
  }

  function toolRun(tools) {
    const id = tools[0].id;
    const writes = tools.filter((t) => t.write).length;
    const failed = tools.filter((t) => !t.ok).length;
    const seconds = Math.max(1, Math.round((tools.at(-1).at - tools[0].startedAt) / 1000));
    const node = h(
      "details",
      { class: "toolrun", open: openRuns.has(id) },
      h("summary", {}, `도구 ${tools.length}회 실행${writes ? `: 변경 ${writes}회` : ""}`, failed > 0 && h("span", { class: "danger-text" }, `, 실패 ${failed}회`), h("time", {}, `${seconds}초`)),
      h("ul", {}, tools.map((t) => h("li", { class: t.ok ? "" : "failed" }, t.text))),
    );
    node.ontoggle = () => (node.open ? openRuns.add(id) : openRuns.delete(id));
    return node;
  }

  function chatItem(item) {
    switch (item.kind) {
      case "user":
        return h(
          "div",
          { class: "user" },
          h("p", {}, item.text),
          item.selected.length > 0 && h("small", {}, item.selected.map((id) => h("span", { class: "mono id-chip" }, id)), "선택과 함께 보냄"),
        );
      case "assistant":
        return h("div", { class: "assistant" }, h("small", { translate: "no" }, h("i", { style: `background: var(--ac-worker-${item.agent})` }), TITLES[item.agent]), reply(item.text));
      case "receipt": {
        const rows = item.ops.flatMap((op) => op.changes.map((c) => ({ ...c, opId: op.opId })));
        // 나중 작업부터 되돌려야 버전 검사를 통과한다.
        const undoAll = () => [...item.ops].reverse().forEach((op) => op.changes.some((c) => !c.undone) && send({ type: "undo", opId: op.opId }));
        return h(
          "div",
          { class: "receipt" },
          h("header", {}, `항목 ${new Set(rows.map((r) => r.itemId)).size}개를 바꿨습니다`, rows.filter((r) => !r.undone).length > 1 && h("button", { type: "button", onclick: undoAll }, "모두 되돌리기")),
          h(
            "ul",
            {},
            rows.map((r) =>
              h(
                "li",
                {},
                h("span", { class: "mono" }, r.itemId),
                h("span", { class: "what" }, r.text),
                h("button", { type: "button", disabled: r.undone, "aria-label": `${r.itemId} 되돌리기`, onclick: () => send({ type: "undo", opId: r.opId, itemId: r.itemId }) }, r.undone ? "되돌림" : "되돌리기"),
              ),
            ),
          ),
        );
      }
      case "approval": {
        const answer = (ok) => () => send({ type: "approve", id: item.id, ok });
        return h(
          "div",
          { class: `approval ${item.status}` },
          h("header", {}, h("strong", {}, item.text), item.status !== "pending" && h("small", {}, item.status === "approved" ? "승인함" : "거절함")),
          h("ul", {}, item.titles.map((t) => h("li", {}, t))),
          item.status === "pending" &&
            h("div", { class: "actions" }, h("button", { type: "button", class: "outlined", onclick: answer(false) }, "거절"), h("button", { type: "button", class: "danger-fill", onclick: answer(true) }, "승인")),
        );
      }
      default:
        return h("p", { class: "notice" }, item.text);
    }
  }

  function renderLog() {
    const nodes = [];
    let tools = [];
    const flush = () => {
      if (tools.length) nodes.push(toolRun(tools));
      tools = [];
    };
    for (const item of state.chat) {
      if (item.kind === "tool") tools.push(item);
      else {
        flush();
        nodes.push(chatItem(item));
      }
    }
    flush();
    if (!state.chat.length) {
      nodes.push(
        h(
          "div",
          { class: "empty" },
          h("p", {}, "항목을 선택하고 요청해 보세요."),
          suggestions.map((s) => h("button", { type: "button", onclick: () => ((input.value = s), input.focus(), render()) }, s)),
        ),
      );
    }
    if (state.running) nodes.push(h("p", { class: "working" }, `${TITLES[state.running]} 작업 중…`));
    log.replaceChildren(...nodes);
  }

  function accountRow(a) {
    const account = state.accounts[a];
    const status = account?.status ?? "checking";
    const act = (action, extra) => () => send({ type: "account", agent: a, action, ...extra });
    const body = [];
    if (account?.error) body.push(h("p", { class: "danger-text" }, account.error));
    if (status === "signedIn") {
      body.push(
        h(
          "div",
          { class: "identity" },
          h("div", {}, account.label && h("p", { class: "who" }, account.label), account.plan && h("small", {}, "요금제 ", h("span", { class: "mono" }, account.plan))),
          state.access === "full" && confirming !== a && h("button", { type: "button", class: "outlined", onclick: () => ((confirming = a), render()) }, "로그아웃"),
        ),
      );
      if (confirming === a) {
        body.push(
          h(
            "div",
            { class: "confirm" },
            h("p", {}, `터미널의 ${TITLES[a]}도 로그아웃됩니다.`),
            h("button", { type: "button", class: "outlined", onclick: () => ((confirming = null), render()) }, "유지"),
            h("button", { type: "button", class: "danger-fill", onclick: () => ((confirming = null), act("logout")()) }, "로그아웃"),
          ),
        );
      }
    }
    if ((status === "signedOut" || status === "error") && state.access !== "view") {
      body.push(h("p", { class: "hint-text" }, `${SUBSCRIPTION[a]}으로 로그인하세요.`), h("button", { type: "button", class: "primary wide", onclick: act("login") }, `${TITLES[a]} 로그인`));
    }
    if (status === "signingIn") {
      body.push(h("p", {}, account.url ? "로그인 페이지에서 계정을 확인하세요." : "로그인 주소를 받는 중…"));
      if (account.url) {
        body.push(
          h(
            "div",
            { class: "row" },
            h("a", { class: "primary", href: account.url, target: "_blank", rel: "noreferrer" }, "로그인 페이지 열기"),
            h("button", { type: "button", class: "outlined", onclick: () => void navigator.clipboard.writeText(account.url) }, "주소 복사"),
          ),
        );
      }
      if (account.needsCode) {
        const field = h("input", { name: "code", autocomplete: "off", spellcheck: "false", "aria-label": `${TITLES[a]} 인증 코드`, placeholder: "인증 코드…" });
        field.value = code;
        field.oninput = () => (code = field.value);
        const submitCode = (e) => {
          e.preventDefault();
          if (code.trim()) act("code", { code: code.trim() })();
          code = field.value = "";
        };
        body.push(h("form", { class: "row", onsubmit: submitCode }, field, h("button", { type: "submit", class: "primary" }, "확인")));
      }
      body.push(h("div", { class: "waiting" }, h("span", {}, "로그인이 끝나기를 기다리고 있습니다."), h("button", { type: "button", onclick: act("cancel") }, "취소")));
    }
    return h(
      "li",
      { class: status, "data-agent": a },
      h("header", {}, h("strong", { translate: "no" }, h("i", { style: `background: var(--ac-worker-${a})` }), TITLES[a]), h("span", { class: "state", role: "status" }, STATUS[status])),
      body,
    );
  }

  function render() {
    const current = agent();
    const running = state?.running ?? null;
    workers.replaceChildren(
      ...AGENTS.map((a) =>
        h(
          "button",
          {
            type: "button",
            "aria-pressed": String(current === a),
            disabled: !!running || !state?.agents.includes(a),
            title: "작업자를 바꾸면 이전 대화 내용은 전달되지 않습니다.",
            onclick: () => {
              preferred = a;
              localStorage.setItem("agent", a);
              render();
              if (state && !state.accounts[a]) send({ type: "account", agent: a, action: "check" });
            },
          },
          h("i", { style: `background: var(--ac-worker-${a})` }),
          TITLES[a],
        ),
      ),
    );
    accountButton.setAttribute("aria-pressed", String(showAccounts));
    resetButton.disabled = !!running || !state?.chat.length;

    const notices = [];
    if (!connected) notices.push(h("p", { class: "link" }, "서버에 연결되지 않았습니다. 다시 연결하는 중…"));
    if (state?.accounts[current]?.status === "signedOut" && !showAccounts) {
      notices.push(h("p", { class: "link" }, `${TITLES[current]}에 로그인되어 있지 않습니다. `, h("button", { type: "button", class: "outlined", onclick: () => toggleAccounts(true) }, "계정 열기")));
    }
    if (connected && state && !state.remote && !state.agents.length) notices.push(h("p", { class: "link" }, "이 PC에서 claude, codex, agy를 찾지 못했습니다. 하나를 설치한 뒤 앱을 다시 시작하세요."));
    if (connected && state?.remote && !state.agents.length) notices.push(h("p", { class: "link" }, "내 PC의 연결기를 기다리는 중입니다. PC에서 연결기를 실행하세요."));
    if (error) notices.push(h("p", { class: "link" }, error, " ", h("button", { type: "button", class: "outlined", onclick: () => ((error = null), render()) }, "닫기")));
    if (current === "agy" && ready() && !showAccounts) notices.push(h("p", { class: "link" }, AGY_WARNING));
    banner.replaceChildren(...notices);

    accounts.hidden = !showAccounts;
    log.hidden = showAccounts;
    composer.hidden = showAccounts;
    if (state) {
      if (showAccounts) {
        accounts.replaceChildren(
          h("div", { class: "accounts-body" }, h("header", {}, h("h2", {}, "구독 계정"), h("span", {}, `${state.agents.length}개 중 ${state.agents.filter((a) => state.accounts[a]?.status === "signedIn").length}개 로그인됨`)), h("ul", {}, state.agents.map(accountRow))),
          h("footer", {}, h("div", {}, h("strong", {}, "로그인과 토큰 보관은 각 공식 CLI가 처리합니다."), h("p", {}, "터미널에서 쓰는 로그인과 같은 계정입니다."), state.access === "view" && h("p", {}, "원격에서는 상태만 볼 수 있습니다. 로그인은 PC에서 하세요."))),
        );
      }
      renderLog();
    }

    const selected = state ? selectedOf(state.app) : [];
    picked.hidden = !selected.length;
    picked.replaceChildren(
      h("header", {}, `선택한 항목 ${selected.length}개`, h("button", { type: "button", onclick: () => deselect(selected.map((s) => s.id)) }, "모두 해제")),
      h(
        "ul",
        {},
        selected.map(({ id, title }) =>
          h("li", {}, h("span", { class: "mono" }, id), h("span", { class: "title" }, title), h("button", { type: "button", "aria-label": `${id} 선택 해제`, onclick: () => deselect([id]) }, "해제")),
        ),
      ),
    );
    input.placeholder = `${TITLES[current]}에게 요청하기…`;
    sendButton.hidden = !!running;
    stopButton.hidden = !running;
    sendButton.disabled = !input.value.trim() || !ready();
    renderModels();
    // 대화가 바뀌면 끝으로 내린다. 선택 목록 등으로 높이가 정해진 뒤에 해야 한다.
    const signature = JSON.stringify(state?.chat ?? []);
    if (signature !== shownChat && !log.hidden) {
      shownChat = signature;
      log.scrollTop = log.scrollHeight;
    }
  }

  function connect() {
    socket = new WebSocket(`${location.origin.replace(/^http/, "ws")}/ws`);
    socket.onopen = () => {
      connected = true;
      error = null;
      for (const key of Object.keys(models)) delete models[key];
      render();
    };
    socket.onclose = () => {
      connected = false;
      render();
      // 원격에서 세션이 만료되었으면 로그인 화면으로 보낸다.
      fetch("/session").then((r) => r.status === 401 && location.assign("/login"), () => undefined);
      setTimeout(connect, 1000);
    };
    socket.onmessage = (event) => {
      const message = JSON.parse(String(event.data));
      if (message.type === "state") {
        state = message;
        // 다른 창에서 보낸 요청이면 실행 중인 작업자로 맞춘다. 탭과 답하는 쪽이 어긋나면 안 된다.
        if (state.running) preferred = state.running;
        onApp(state.app, marks());
        // 아직 확인하지 않은 작업자를 골랐으면 로그아웃 상태를 알 수 있게 확인한다.
        const a = agent();
        if (state.agents.includes(a) && !state.accounts[a]) send({ type: "account", agent: a, action: "check" });
        render();
      } else if (message.type === "models") {
        models[message.agent] = message.models;
        renderModels();
      } else {
        error = message.text;
        render();
      }
    };
  }
  render();
  connect();
  return { send };
}
