import { Check, ChevronRight, Square, SquarePen, Trash2, Undo2, UserRound, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AGENTS, AGENT_TITLES, type AccountAccess, type AgentId, type Change, type ChatItem, type ModelOption } from "../runtime/src/types";
import { AccountsPanel } from "./Accounts";
import { Reply } from "./Reply";
import { useAccounts, type Accounts } from "./useAccounts";
import type { Send } from "./useServer";

interface Props {
  agents: AgentId[];
  remote: boolean;
  accounts: Accounts;
  access: AccountAccess;
  /** 선택한 항목. 앱이 이름을 붙여 넘긴다. */
  selected: { id: string; title: string }[];
  onDeselect: (ids: string[]) => void;
  suggestions: string[];
  chat: ChatItem[];
  running: AgentId | null;
  models: Partial<Record<AgentId, ModelOption[]>>;
  send: Send;
  /** 변경 내용을 앱의 표기로 그린다. 없으면 글로 보여 준다. */
  renderChange?: (change: Change) => ReactNode;
}

type Tool = Extract<ChatItem, { kind: "tool" }>;

const stored = () => AGENTS.find((a) => a === localStorage.getItem("agent")) ?? "claude";

/** 이어진 도구 기록은 한 묶음으로 접는다. */
function group(chat: ChatItem[]) {
  const groups: (Exclude<ChatItem, Tool> | Tool[])[] = [];
  for (const item of chat) {
    const last = groups.at(-1);
    if (item.kind !== "tool") groups.push(item);
    else if (Array.isArray(last)) last.push(item);
    else groups.push([item]);
  }
  return groups;
}

export function ChatPanel({ agents, remote, accounts: live, access, selected, onDeselect, suggestions, chat, running, models, send, renderChange }: Props) {
  const [preferred, setAgent] = useState<AgentId>(stored);
  // 다른 창에서 보낸 요청이면 실행 중인 작업자로 맞춘다. 탭과 답하는 쪽이 어긋나면 안 된다.
  if (running && running !== preferred) setAgent(running);
  // 연결기가 켜지 않은 작업자를 골라 두었으면 켜진 것으로 바꿔 보여 준다.
  const agent = agents.includes(preferred) ? preferred : (agents[0] ?? preferred);
  const accounts = useAccounts(live);
  const [showAccounts, setShowAccounts] = useState(false);
  const signedOut = agents.includes(agent) && accounts[agent]?.status === "signedOut";
  const ready = agents.includes(agent) && !signedOut;
  // 패널을 열지 않아도 로그아웃 상태를 알 수 있도록, 아직 확인하지 않은 작업자를 고르면 확인한다.
  const unchecked = agents.includes(agent) && !live[agent];
  useEffect(() => {
    if (unchecked) send({ type: "account", agent, action: "check" });
  }, [agent, unchecked, send]);
  const [model, setModel] = useState<Partial<Record<AgentId, string>>>({});
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const options = models[agent];

  useEffect(() => {
    log.current?.scrollTo(0, log.current.scrollHeight);
  }, [chat]);

  const pick = (next: AgentId) => {
    setAgent(next);
    localStorage.setItem("agent", next);
  };

  function submit() {
    if (!text.trim() || running || !ready) return;
    send({ type: "send", agent, model: model[agent] ?? null, text: text.trim() });
    setText("");
  }

  return (
    <aside className="agent-chat" aria-label="작업자 채팅">
      <header>
        <div className="workers" role="group" aria-label="작업자" translate="no">
          {AGENTS.map((a) => (
            <button key={a} aria-pressed={agent === a} disabled={!!running || !agents.includes(a)} onClick={() => pick(a)}>
              <i style={{ background: `var(--ac-worker-${a})` }} />
              {AGENT_TITLES[a]}
            </button>
          ))}
        </div>
        <span>
          <button className="icon-button" aria-label="계정" title="계정" aria-pressed={showAccounts} onClick={() => setShowAccounts((o) => !o)}>
            <UserRound size={15} />
          </button>
          <button className="icon-button" aria-label="새 대화" title="새 대화" disabled={!!running || !chat.length} onClick={() => send({ type: "reset" })}>
            <SquarePen size={15} />
          </button>
        </span>
      </header>
      {remote && (
        <p className={agents.length ? "link online" : "link"} role="status">
          {agents.length ? "내 PC의 작업자에 연결됨" : "내 PC의 연결기를 기다리는 중입니다. PC에서 연결기를 실행하세요."}
        </p>
      )}
      {!remote && !agents.length && (
        <p className="link" role="status">
          이 PC에서 claude, codex, agy를 찾지 못했습니다. 하나를 설치한 뒤 앱을 다시 시작하세요.
        </p>
      )}
      {showAccounts && <AccountsPanel agents={agents} accounts={accounts} access={access} send={send} />}
      {signedOut && !showAccounts && (
        <p className="link">
          {AGENT_TITLES[agent]}에 로그인되어 있지 않습니다.{" "}
          <button type="button" className="outlined" onClick={() => setShowAccounts(true)}>
            계정 열기
          </button>
        </p>
      )}
      {agent === "agy" && ready && !showAccounts && <p className="link">agy는 이 PC의 파일을 승인 없이 읽을 수 있습니다. 앱 데이터에 섞인 지시 때문에 파일이 읽힐 수 있습니다.</p>}
      <div className="log" ref={log} role="log" aria-label="대화" hidden={showAccounts}>
        {chat.length === 0 && (
          <div className="empty">
            <p>항목을 선택하고 요청해 보세요.</p>
            {suggestions.map((s) => (
              <button key={s} onClick={() => setText(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {group(chat).map((item) => (Array.isArray(item) ? <ToolRun key={item[0]?.id} tools={item} /> : <Item key={item.id} item={item} send={send} renderChange={renderChange} />))}
        {running && <p className="working">{AGENT_TITLES[running]} 작업 중…</p>}
      </div>
      <form
        className="composer"
        hidden={showAccounts}
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        {selected.length > 0 && (
          <div className="picked">
            <header>
              선택한 항목 {selected.length}개
              <button type="button" onClick={() => onDeselect(selected.map((s) => s.id))}>
                모두 해제
              </button>
            </header>
            <ul>
              {selected.map((item, i) => (
                <li key={item.id}>
                  <span className="badge">{i + 1}</span>
                  <span className="mono">{item.id}</span>
                  <span className="title" title={item.title}>
                    {item.title}
                  </span>
                  <button
                    type="button"
                    aria-label={`${item.id} 선택 해제`}
                    onClick={() => onDeselect([item.id])}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <textarea
          name="message"
          autoComplete="off"
          rows={2}
          value={text}
          placeholder={`${AGENT_TITLES[agent]}에게 요청하기…`}
          aria-label="메시지"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // 한글 조합 중의 Enter는 전송이 아니다.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="composer-bar">
          <select
            aria-label="모델"
            value={model[agent] ?? ""}
            onPointerDown={() => !options && send({ type: "models", agent })}
            onFocus={() => !options && send({ type: "models", agent })}
            onChange={(e) => setModel({ ...model, [agent]: e.target.value || undefined })}
          >
            <option value="">기본 모델</option>
            {options?.map((m) => (
              <option key={m.id} value={m.id}>
                {m.title}
              </option>
            ))}
          </select>
          {running ? (
            <button type="button" className="stop" onClick={() => send({ type: "stop" })}>
              <Square size={10} fill="currentColor" /> 중지
            </button>
          ) : (
            <button type="submit" className="primary" disabled={!text.trim() || !ready}>
              보내기
            </button>
          )}
        </div>
      </form>
    </aside>
  );
}

function ToolRun({ tools }: { tools: Tool[] }) {
  const writes = tools.filter((t) => t.write).length;
  const failed = tools.filter((t) => !t.ok).length;
  const first = tools[0];
  const last = tools.at(-1);
  if (!first || !last) return null;
  const seconds = Math.max(1, Math.round((last.at - first.startedAt) / 1000));
  return (
    <details className="toolrun">
      <summary>
        <ChevronRight size={14} />
        도구 {tools.length}회 실행
        {writes > 0 && `: 변경 ${writes}회`}
        {failed > 0 && <span className="danger-text">, 실패 {failed}회</span>}
        <time>{seconds}초</time>
      </summary>
      <ul>
        {tools.map((t) => (
          <li key={t.id} className={t.ok ? "" : "failed"}>
            {t.text}
          </li>
        ))}
      </ul>
    </details>
  );
}

function Item({ item, send, renderChange }: { item: Exclude<ChatItem, Tool>; send: Send; renderChange: Props["renderChange"] }) {
  switch (item.kind) {
    case "user":
      return (
        <div className="user">
          <p>{item.text}</p>
          {item.selected.length > 0 && (
            <small>
              {item.selected.map((id) => (
                <span key={id} className="mono id-chip" translate="no">
                  {id}
                </span>
              ))}
              선택과 함께 보냄
            </small>
          )}
        </div>
      );
    case "assistant":
      return (
        <div className="assistant">
          <small translate="no">
            <i style={{ background: `var(--ac-worker-${item.agent})` }} />
            {AGENT_TITLES[item.agent]}
          </small>
          <Reply text={item.text} />
        </div>
      );
    case "receipt": {
      const rows = item.ops.flatMap((op) => op.changes.map((c) => ({ ...c, opId: op.opId })));
      const left = rows.filter((r) => !r.undone);
      // 나중 작업부터 되돌려야 버전 검사를 통과한다.
      const undoAll = () => [...item.ops].reverse().forEach((op) => op.changes.some((c) => !c.undone) && send({ type: "undo", opId: op.opId }));
      return (
        <div className="receipt">
          <header>
            항목 {new Set(rows.map((r) => r.itemId)).size}개를 바꿨습니다
            {left.length > 1 && (
              <button onClick={undoAll}>
                <Undo2 size={12} /> 모두 되돌리기
              </button>
            )}
          </header>
          <ul>
            {rows.map((r) => (
              <li key={`${r.opId}-${r.itemId}`}>
                <span className="mono">{r.itemId}</span>
                <span className="what">{renderChange ? renderChange(r) : r.text}</span>
                <button disabled={r.undone} onClick={() => send({ type: "undo", opId: r.opId, itemId: r.itemId })}>
                  <Undo2 size={12} /> {r.undone ? "되돌림" : "되돌리기"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    case "approval":
      return (
        <div className={`approval ${item.status}`}>
          <header>
            <strong>
              <Trash2 size={15} />
              {item.text}
            </strong>
            {item.status !== "pending" && (
              <small>
                {item.status === "approved" ? <Check size={13} /> : <X size={13} />}
                {item.status === "approved" ? "승인함" : "거절함"}
              </small>
            )}
          </header>
          <ul>
            {item.titles.map((t, i) => (
              <li key={i}>{t}</li>
            ))}
          </ul>
          {item.status === "pending" && (
            <div className="actions">
              <button className="outlined" onClick={() => send({ type: "approve", id: item.id, ok: false })}>
                거절
              </button>
              <button className="danger-fill" onClick={() => send({ type: "approve", id: item.id, ok: true })}>
                승인
              </button>
            </div>
          )}
        </div>
      );
    case "notice":
      return <p className="notice">{item.text}</p>;
  }
}
