import { ArrowRight, Calendar, ListFilter, MessageSquare, Moon, Plus, Search, Sun, Tag, Trash2, X } from "lucide-react";
import { useEffect, useState, type DragEvent, type ReactNode } from "react";
import { AGENT_TITLES, type AgentId, type ChatItem } from "../agent/runtime/src/types";
import { COLUMNS, COLUMN_TITLES, type BoardAction, type BoardState, type Card, type Column, type Filter } from "../shared/types";
import { Change, STATUS } from "./Change";
import { dateKey, labelColor, shortDay } from "./format";

function matches(card: Card, filter: Filter) {
  const text = filter.text.trim().toLowerCase();
  if (text && !`${card.id} ${card.title} ${card.description}`.toLowerCase().includes(text)) return false;
  if (filter.label && !card.labels.includes(filter.label)) return false;
  if (filter.due === "overdue") return !!card.due && card.due < dateKey() && card.column !== "done";
  if (filter.due === "week") return !!card.due && card.due >= dateKey() && card.due <= dateKey(7);
  return true;
}

const DUE_FILTERS: Record<Filter["due"], string> = { all: "모든 마감", overdue: "지난 마감", week: "7일 이내" };

type Act = (action: BoardAction) => void;

interface Props {
  board: BoardState;
  chat: ChatItem[];
  act: Act;
  undo: () => void;
  chatOpen: boolean;
  onToggleChat: () => void;
}

export function BoardView({ board, chat, act, undo, chatOpen, onToggleChat }: Props) {
  const { cards, ui } = board;
  const [anchor, setAnchor] = useState<string | null>(null);
  const [over, setOver] = useState<Column | null>(null);
  const [adding, setAdding] = useState<Column | null>(null);
  const [popover, setPopover] = useState<"filter" | "labels" | "due" | null>(null);
  const labels = [...new Set(cards.flatMap((c) => c.labels))].sort();
  const setFilter = (patch: Partial<Filter>) => act({ type: "ui", patch: { filter: { ...ui.filter, ...patch } } });
  const select = (selected: string[]) => act({ type: "ui", patch: { selected } });
  const toggle = (name: typeof popover) => setPopover((p) => (p === name ? null : name));
  const selected = cards.filter((c) => ui.selected.includes(c.id));
  const open = cards.find((c) => c.id === ui.openCardId);
  const pendingDelete = new Map(
    chat.flatMap((i) => (i.kind === "approval" && i.status === "pending" ? i.itemIds.map((id) => [id, i.agent] as const) : [])),
  );
  const dark = document.documentElement.dataset.theme === "dark";
  const dueToday = cards.filter((c) => c.column !== "done" && c.due === dateKey()).length;
  const overdue = cards.filter((c) => c.column !== "done" && c.due && c.due < dateKey()).length;

  function click(card: Card, event: React.MouseEvent) {
    if (event.metaKey || event.ctrlKey) {
      select(ui.selected.includes(card.id) ? ui.selected.filter((id) => id !== card.id) : [...ui.selected, card.id]);
    } else if (event.shiftKey && anchor) {
      const ids = cards.filter((c) => c.column === card.column && matches(c, ui.filter)).map((c) => c.id);
      const [a = -1, b = -1] = [ids.indexOf(anchor), ids.indexOf(card.id)].sort((x, y) => x - y);
      if (a >= 0) select([...new Set([...ui.selected, ...ids.slice(a, b + 1)])]);
    } else {
      act({ type: "ui", patch: { openCardId: card.id, selected: [card.id] } });
    }
    setAnchor(card.id);
  }

  function drop(event: DragEvent, column: Column, beforeId: string | null) {
    event.preventDefault();
    event.stopPropagation();
    setOver(null);
    const id = event.dataTransfer.getData("text/card");
    if (!id) return;
    const ids = ui.selected.includes(id) ? ui.selected : [id];
    if (beforeId && ids.includes(beforeId)) return;
    act({ type: "move", ids, column, beforeId });
  }

  function bulk(patch: (card: Card) => { labels?: string[]; due?: string | null }) {
    for (const card of selected) act({ type: "update", id: card.id, patch: patch(card) });
    setPopover(null);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement).closest("input, textarea, select");
      if (e.key === "Escape") {
        setPopover(null);
        if (!typing) act({ type: "ui", patch: { openCardId: null, selected: [] } });
      }
      if (e.key === "z" && (e.metaKey || e.ctrlKey) && !e.shiftKey && !typing) {
        e.preventDefault();
        undo();
      }
    };
    const outside = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(".popover-anchor")) setPopover(null);
    };
    addEventListener("keydown", key);
    addEventListener("pointerdown", outside);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", outside);
    };
  }, [act, undo]);

  const chips: [string, () => void][] = [];
  if (ui.filter.text) chips.push([`검색: ${ui.filter.text}`, () => setFilter({ text: "" })]);
  if (ui.filter.label) chips.push([`라벨: ${ui.filter.label}`, () => setFilter({ label: null })]);
  if (ui.filter.due !== "all") chips.push([DUE_FILTERS[ui.filter.due], () => setFilter({ due: "all" })]);

  return (
    <main className="board">
      <header className="titlebar">
        <h1>스프린트 보드</h1>
        <span className="spacer" />
        <label className="search">
          <Search size={14} />
          <input type="search" name="search" autoComplete="off" placeholder="카드 검색…" aria-label="카드 검색" value={ui.filter.text} onChange={(e) => setFilter({ text: e.target.value })} />
        </label>
        <div className="popover-anchor">
          <button className="icon-button" aria-label="필터" aria-expanded={popover === "filter"} onClick={() => toggle("filter")}>
            <ListFilter size={16} className={chips.length ? "active-dot" : ""} />
          </button>
          {popover === "filter" && (
            <div className="popover">
              <label>
                라벨
                <select value={ui.filter.label ?? ""} onChange={(e) => setFilter({ label: e.target.value || null })}>
                  <option value="">모든 라벨</option>
                  {labels.map((l) => (
                    <option key={l}>{l}</option>
                  ))}
                </select>
              </label>
              <label>
                마감
                <select value={ui.filter.due} onChange={(e) => setFilter({ due: e.target.value as Filter["due"] })}>
                  {Object.entries(DUE_FILTERS).map(([value, title]) => (
                    <option key={value} value={value}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
        <button className="icon-button" aria-label={dark ? "라이트 테마로 전환" : "다크 테마로 전환"} onClick={() => act({ type: "ui", patch: { theme: dark ? "light" : "dark" } })}>
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        <button className="icon-button" aria-label="채팅 패널" aria-pressed={chatOpen} onClick={onToggleChat}>
          <MessageSquare size={16} />
        </button>
        <button className="outlined" onClick={() => setAdding("todo")}>
          <Plus size={14} /> 카드 추가
        </button>
      </header>

      <div className="selectionbar">
        {selected.length > 0 ? (
          <div className="selection-tools" role="toolbar" aria-label="선택한 카드">
            <span className="selection-count">{selected.length}장 선택됨</span>
            <span className="popover-anchor">
              <ArrowRight size={14} />
              <select aria-label="상태 이동" value="" onChange={(e) => act({ type: "move", ids: ui.selected, column: e.target.value as Column, beforeId: null })}>
                <option value="" disabled>
                  상태 이동
                </option>
                {COLUMNS.map((c) => (
                  <option key={c} value={c}>
                    {COLUMN_TITLES[c]}
                  </option>
                ))}
              </select>
            </span>
            <Popover open={popover === "labels"} onToggle={() => toggle("labels")} icon={<Tag size={14} />} title="라벨">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const value = new FormData(e.currentTarget).get("label");
                  const label = typeof value === "string" ? value.trim() : "";
                  if (label) bulk((c) => ({ labels: [...new Set([...c.labels, label])] }));
                }}
              >
                <label>
                  붙일 라벨
                  <input name="label" list="labels" autoComplete="off" autoFocus />
                </label>
                <datalist id="labels">
                  {labels.map((l) => (
                    <option key={l} value={l} />
                  ))}
                </datalist>
              </form>
              <button onClick={() => bulk(() => ({ labels: [] }))}>라벨 모두 떼기</button>
            </Popover>
            <Popover open={popover === "due"} onToggle={() => toggle("due")} icon={<Calendar size={14} />} title="마감일">
              <label>
                마감일
                <input type="date" autoFocus onChange={(e) => e.target.value && bulk(() => ({ due: e.target.value }))} />
              </label>
              <button onClick={() => bulk(() => ({ due: null }))}>마감일 지우기</button>
            </Popover>
            <button onClick={() => select([])}>
              <X size={14} /> 선택 해제
            </button>
          </div>
        ) : (
          chips.length === 0 && <span className="hint">Cmd 또는 Shift를 누른 채 클릭하면 여러 장을 선택합니다.</span>
        )}
        {chips.map(([text, clear]) => (
          <span key={text} className="chip">
            {text}
            <button aria-label={`${text} 필터 해제`} onClick={clear}>
              <X size={12} />
            </button>
          </span>
        ))}
        <span className="spacer" />
        <div className="due-summary">
          <span>오늘 마감 {dueToday}장</span>
          <span className={overdue ? "overdue danger-text" : "overdue"}>
            <Calendar size={13} />
            지난 마감 {overdue}장
          </span>
        </div>
      </div>

      <div className="columns">
        {COLUMNS.map((column) => {
          const list = cards.filter((c) => c.column === column && matches(c, ui.filter));
          const Icon = STATUS[column];
          return (
            <section
              key={column}
              className={`column${over === column ? " over" : ""}`}
              aria-label={COLUMN_TITLES[column]}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(column);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
              }}
              onDrop={(e) => drop(e, column, null)}
            >
              <h2>
                <Icon size={15} />
                {COLUMN_TITLES[column]}
                <span className="count">{list.length}</span>
                <span className="spacer" />
                <button className="icon-button" aria-label={`${COLUMN_TITLES[column]}에 카드 추가`} onClick={() => setAdding(column)}>
                  <Plus size={15} />
                </button>
              </h2>
              {adding === column && <NewCard column={column} act={act} onClose={() => setAdding(null)} />}
              {list.length === 0 && adding !== column && <p className="column-empty">{chips.length ? "조건에 맞는 카드 없음" : "카드를 끌어 놓으세요"}</p>}
              <ul>
                {list.map((card) => {
                  const order = ui.selected.indexOf(card.id);
                  const change = ui.changed[card.id];
                  const deleting = pendingDelete.get(card.id);
                  const late = !!card.due && card.due < dateKey() && column !== "done";
                  const isToday = card.due === dateKey() && column !== "done";
                  return (
                    <li key={card.id}>
                      <button
                        className={`card${order >= 0 ? " selected" : ""}${change ? " changed" : ""}${column === "done" ? " done" : ""}`}
                        aria-pressed={order >= 0}
                        draggable
                        onDragStart={(e) => e.dataTransfer.setData("text/card", card.id)}
                        onDrop={(e) => drop(e, column, card.id)}
                        onClick={(e) => click(card, e)}
                      >
                        <span className="card-body">
                          <span className="card-top">
                            <span className="card-id" translate="no">
                              {card.id}
                            </span>
                            {order >= 0 && <span className="badge">{order + 1}</span>}
                          </span>
                          <span className="card-title">{card.title}</span>
                          <span className="card-meta">
                            <span className="labels">
                              {card.labels.map((l) => (
                                <span key={l} className="label">
                                  <i style={{ background: labelColor(l) }} />
                                  {l}
                                </span>
                              ))}
                            </span>
                            {card.due && (
                              <span className={`due${late ? " late" : isToday ? " today" : ""}`}>
                                <Calendar size={12} />
                                {isToday ? "오늘" : `${shortDay(card.due)}${late ? " 지남" : ""}`}
                              </span>
                            )}
                          </span>
                        </span>
                        {deleting ? (
                          <span className="strip pending-delete">
                            <span className="status danger-text strong">
                              <Trash2 size={12} />
                              삭제 승인 대기
                            </span>
                            <Source agent={deleting} suffix=" 요청" />
                          </span>
                        ) : (
                          change && (
                            <span className="strip">
                              <Change change={change} />
                              <Source agent={change.agent} />
                            </span>
                          )
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
      {open && <Detail key={open.id} card={open} act={act} />}
    </main>
  );
}

function Source({ agent, suffix = "" }: { agent: AgentId; suffix?: string }) {
  return (
    <span className="source">
      <i style={{ background: `var(--worker-${agent})` }} />
      {AGENT_TITLES[agent]}
      {suffix}
    </span>
  );
}

function Popover({ open, onToggle, icon, title, children }: { open: boolean; onToggle: () => void; icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="popover-anchor">
      <button aria-expanded={open} onClick={onToggle}>
        {icon} {title}
      </button>
      {open && <div className="popover left">{children}</div>}
    </div>
  );
}

function NewCard({ column, act, onClose }: { column: Column; act: Act; onClose: () => void }) {
  const [title, setTitle] = useState("");
  return (
    <form
      className="new-card"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) act({ type: "create", column, title });
        onClose();
      }}
    >
      <input
        autoFocus
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => {
          if (!title.trim()) onClose();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
        }}
        name="title"
        autoComplete="off"
        placeholder="제목을 쓰고 Enter…"
        aria-label={`${COLUMN_TITLES[column]}에 새 카드 제목`}
      />
    </form>
  );
}

function Detail({ card, act }: { card: Card; act: Act }) {
  const [draft, setDraft] = useState({ title: card.title, description: card.description, labels: card.labels.join(", "), due: card.due ?? "" });
  // WKWebView는 confirm 대화상자를 띄우지 않으므로 두 번 눌러 삭제한다.
  const [confirming, setConfirming] = useState(false);
  const [base, setBase] = useState(card.version);
  const stale = base !== card.version;
  const reload = () => {
    setDraft({ title: card.title, description: card.description, labels: card.labels.join(", "), due: card.due ?? "" });
    setBase(card.version);
  };
  const close = () => act({ type: "ui", patch: { openCardId: null } });
  const field = (name: keyof typeof draft) => ({
    value: draft[name],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, [name]: e.target.value }),
  });
  return (
    <aside className="detail" aria-label={`${card.id} 상세`}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          act({
            type: "update",
            id: card.id,
            patch: {
              title: draft.title,
              description: draft.description,
              labels: draft.labels.split(",").map((l) => l.trim()).filter(Boolean),
              due: draft.due || null,
            },
          });
          close();
        }}
      >
        <header>
          <strong className="mono">{card.id}</strong>
          <button type="button" className="icon-button" aria-label="닫기" onClick={close}>
            <X size={16} />
          </button>
        </header>
        {stale && (
          <p className="stale" role="status">
            편집하는 동안 이 카드가 변경되었습니다. 저장하면 덮어씁니다.
            <button type="button" className="outlined" onClick={reload}>
              최신 내용 불러오기
            </button>
          </p>
        )}
        <label>
          제목
          <input required {...field("title")} />
        </label>
        <label>
          설명
          <textarea rows={6} {...field("description")} />
        </label>
        <label>
          라벨(쉼표로 구분)
          <input {...field("labels")} />
        </label>
        <label>
          마감일
          <input type="date" {...field("due")} />
        </label>
        <footer>
          <button type="button" className="danger-text" onClick={() => (confirming ? act({ type: "delete", ids: [card.id] }) : setConfirming(true))}>
            <Trash2 size={14} /> {confirming ? "한 번 더 누르면 삭제" : "삭제"}
          </button>
          <button type="submit" className="primary">
            저장
          </button>
        </footer>
      </form>
    </aside>
  );
}
