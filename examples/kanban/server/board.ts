import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { COLUMNS, COLUMN_TITLES, type BoardState, type Card, type CardChange, type Column, type UiState } from "../shared/types";

export class BoardError extends Error {}

export interface CardRef {
  id: string;
  /** 작업자는 읽은 시점의 버전을 함께 보낸다. 사람의 직접 조작에는 없다. */
  version?: number;
}

interface Change {
  id: string;
  before: { card: Card; index: number } | null;
  after: Card | null;
  undone?: boolean;
}

interface Operation {
  id: number;
  changes: Change[];
}

type CardPatch = { [K in "title" | "description" | "labels" | "due"]?: Card[K] | undefined };

const saved = z.object({
  cards: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
      labels: z.array(z.string()),
      due: z.string().nullable(),
      column: z.enum(COLUMNS),
      version: z.number(),
    }),
  ),
  theme: z.enum(["system", "light", "dark"]).optional(),
  lastCard: z.number().optional(),
});

const HISTORY_LIMIT = 100;

const day = (due: string | null) => (due ? `${Number(due.slice(5, 7))}월 ${Number(due.slice(8))}일` : "없음");

function detail(change: Change): Pick<CardChange, "text" | "move" | "deleted"> {
  const text = describe(change);
  const { before, after } = change;
  if (before && !after) return { text, deleted: before.card.title };
  if (before && after && text === `${COLUMN_TITLES[before.card.column]} → ${COLUMN_TITLES[after.column]}`) {
    return { text, move: { from: before.card.column, to: after.column } };
  }
  return { text };
}

function describe({ before, after }: Change): string {
  if (!before) return "새 카드";
  if (!after) return `삭제: ${before.card.title}`;
  const from = before.card;
  const parts = [
    from.column !== after.column && `${COLUMN_TITLES[from.column]} → ${COLUMN_TITLES[after.column]}`,
    from.due !== after.due && `${day(from.due)} → ${day(after.due)}`,
    from.title !== after.title && "제목 수정",
    from.description !== after.description && "설명 수정",
    from.labels.join() !== after.labels.join() && "라벨 수정",
  ].filter(Boolean);
  return parts.join(", ") || "순서 변경";
}

export function seedCards(today = new Date()): Card[] {
  const due = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);
  const rows: [string, Column, string[], number | null][] = [
    ["로그인 화면 오류 메시지 정리", "todo", ["디자인"], 2],
    ["결제 모듈 배포", "todo", ["백엔드"], 5],
    ["온보딩 문서 초안 작성", "todo", ["문서"], null],
    ["검색 인덱스 재구축", "doing", ["백엔드"], -1],
    ["다크 테마 색 대비 점검", "doing", ["디자인", "프론트"], 3],
    ["알림 설정 API 리뷰", "review", ["백엔드"], 1],
    ["배포 체크리스트 갱신", "review", ["문서"], 12],
    ["모바일 레이아웃 깨짐 수정", "done", ["프론트"], -4],
    ["결제 모듈 배포", "done", ["인프라"], -7],
  ];
  return rows.map(([title, column, labels, days], i) => ({
    id: `K-${i + 1}`,
    title,
    description: "",
    labels,
    due: days === null ? null : due(days),
    column,
    version: 1,
  }));
}

export class Board {
  private cards: Card[];
  private nextCard: number;
  private nextOp = 1;
  private history: Operation[] = [];
  ui: UiState = { selected: [], changed: {}, openCardId: null, filter: { text: "", label: null, due: "all" }, theme: "system" };

  constructor(
    private readonly file: string | null,
    private readonly onChange: () => void = () => {
      // 저장만 하는 호출자(시험)는 알림이 필요 없다.
    },
  ) {
    const stored = this.load();
    this.cards = stored?.cards ?? seedCards();
    if (stored?.theme) this.ui.theme = stored.theme;
    this.nextCard = 1 + Math.max(0, stored?.lastCard ?? 0, ...this.cards.map((c) => Number(c.id.slice(2))));
  }

  private load(): z.infer<typeof saved> | null {
    if (!this.file) return null;
    try {
      return saved.parse(JSON.parse(readFileSync(this.file, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      // 손상된 파일을 예시 데이터로 덮어쓰지 않는다.
      throw new BoardError(`보드 파일을 읽지 못했습니다: ${this.file}`);
    }
  }

  private commit() {
    if (this.file) {
      mkdirSync(dirname(this.file), { recursive: true });
      const data = { cards: this.cards, theme: this.ui.theme, lastCard: this.nextCard - 1 };
      writeFileSync(`${this.file}.tmp`, JSON.stringify(data, null, 2));
      renameSync(`${this.file}.tmp`, this.file);
    }
    this.onChange();
  }

  state(): BoardState {
    return { cards: this.cards.map((c) => ({ ...c })), ui: structuredClone(this.ui) };
  }

  get(id: string): Card | undefined {
    const card = this.cards.find((c) => c.id === id);
    return card && { ...card };
  }

  private require(ref: CardRef): Card {
    const card = this.cards.find((c) => c.id === ref.id);
    if (!card) throw new BoardError(`카드가 없습니다: ${ref.id}`);
    if (ref.version !== undefined && ref.version !== card.version) {
      throw new BoardError(`${ref.id}가 그 사이에 변경되었습니다(현재 버전 ${card.version}). 다시 읽고 확인하세요.`);
    }
    return card;
  }

  /** 모든 참조를 먼저 검사해 일부만 적용되는 일을 막는다. */
  check(refs: CardRef[]): Card[] {
    if (new Set(refs.map((r) => r.id)).size !== refs.length) throw new BoardError("같은 카드가 두 번 지정되었습니다.");
    return refs.map((r) => ({ ...this.require(r) }));
  }

  private snapshot(id: string): Change["before"] {
    const index = this.cards.findIndex((c) => c.id === id);
    const card = this.cards[index];
    return card ? { card: structuredClone(card), index } : null;
  }

  private record(changes: Change[]): number {
    const op = { id: this.nextOp++, changes };
    this.history.push(op);
    if (this.history.length > HISTORY_LIMIT) this.history.shift();
    this.prune();
    this.commit();
    return op.id;
  }

  describe(opId: number): CardChange[] {
    const op = this.history.find((o) => o.id === opId);
    return (op?.changes ?? []).map((c) => ({ itemId: c.id, ...detail(c), undone: !!c.undone }));
  }

  private prune() {
    const alive = new Set(this.cards.map((c) => c.id));
    this.ui.selected = this.ui.selected.filter((id) => alive.has(id));
    this.ui.changed = Object.fromEntries(Object.entries(this.ui.changed).filter(([id]) => alive.has(id)));
    if (this.ui.openCardId && !alive.has(this.ui.openCardId)) this.ui.openCardId = null;
  }

  create(inputs: (CardPatch & { title: string; column: Column })[]): { opId: number; ids: string[] } {
    if (inputs.some((i) => !i.title.trim())) throw new BoardError("제목이 비어 있습니다.");
    const added = inputs.map((input) => ({
      id: `K-${this.nextCard++}`,
      title: input.title.trim(),
      description: input.description ?? "",
      labels: input.labels ?? [],
      due: input.due ?? null,
      column: input.column,
      version: 1,
    }));
    this.cards.push(...added);
    const opId = this.record(added.map((card) => ({ id: card.id, before: null, after: { ...card } })));
    return { opId, ids: added.map((c) => c.id) };
  }

  update(ref: CardRef, patch: CardPatch): number {
    const card = this.require(ref);
    if (patch.title !== undefined && !patch.title.trim()) throw new BoardError("제목이 비어 있습니다.");
    const before = this.snapshot(card.id);
    Object.assign(card, Object.fromEntries(Object.entries<unknown>(patch).filter(([, v]) => v !== undefined)));
    card.version++;
    return this.record([{ id: card.id, before, after: structuredClone(card) }]);
  }

  move(refs: CardRef[], column: Column, beforeId: string | null): number {
    if (!COLUMNS.includes(column)) throw new BoardError(`없는 열입니다: ${column}`);
    this.check(refs);
    const changes = refs.map((ref) => ({ id: ref.id, before: this.snapshot(ref.id), after: null as Card | null }));
    const moving = refs.map((r) => this.require(r));
    this.cards = this.cards.filter((c) => !moving.includes(c));
    for (const card of moving) {
      card.column = column;
      card.version++;
    }
    const at = beforeId ? this.cards.findIndex((c) => c.id === beforeId) : -1;
    this.cards.splice(at < 0 ? this.cards.length : at, 0, ...moving);
    for (const change of changes) change.after = structuredClone(this.require({ id: change.id }));
    return this.record(changes);
  }

  remove(refs: CardRef[]): number {
    this.check(refs);
    const changes = refs.map((ref) => ({ id: ref.id, before: this.snapshot(ref.id), after: null }));
    const ids = new Set(refs.map((r) => r.id));
    this.cards = this.cards.filter((c) => !ids.has(c.id));
    return this.record(changes);
  }

  /** opId가 없으면 마지막 작업을 되돌린다. cardId를 주면 그 카드만 되돌린다. 이후에 바뀐 카드가 있으면 거절한다. */
  undo(opId: number | null, cardId?: string): number {
    const pending = (o: Operation) => o.changes.some((c) => !c.undone);
    const op = opId === null ? this.history.findLast(pending) : this.history.find((o) => o.id === opId);
    const changes = op?.changes.filter((c) => !c.undone && (!cardId || c.id === cardId)) ?? [];
    if (!op || !changes.length) throw new BoardError("되돌릴 작업이 없습니다.");
    for (const change of changes) {
      const current = this.cards.find((c) => c.id === change.id);
      const unchanged = change.after ? current?.version === change.after.version : !current;
      if (!unchanged) throw new BoardError(`${change.id}가 이후에 변경되어 되돌릴 수 없습니다.`);
    }
    const ids = new Set(changes.map((c) => c.id));
    const versions = new Map(this.cards.map((c) => [c.id, c.version]));
    this.cards = this.cards.filter((c) => !ids.has(c.id));
    const restore = changes.flatMap((c) => (c.before ? [c.before] : [])).sort((a, b) => a.index - b.index);
    for (const { card, index } of restore) {
      // 버전은 뒤로 가지 않는다. 오래된 참조가 다시 유효해지면 안 된다.
      const version = (versions.get(card.id) ?? card.version) + 1;
      this.cards.splice(index, 0, { ...structuredClone(card), version });
      // 되돌려서 이전 상태가 됐으므로, 그 상태를 만든 앞선 작업도 이어서 되돌릴 수 있어야 한다.
      for (const { id, after, undone } of this.history.flatMap((o) => o.changes)) {
        if (id === card.id && !undone && after?.version === card.version) after.version = version;
      }
    }
    for (const change of changes) {
      change.undone = true;
    }
    this.ui.changed = Object.fromEntries(Object.entries(this.ui.changed).filter(([id]) => !ids.has(id)));
    this.prune();
    this.commit();
    return op.id;
  }

  setUi(patch: Partial<UiState>) {
    this.ui = { ...this.ui, ...patch, filter: { ...this.ui.filter, ...patch.filter } };
    this.prune();
    this.commit();
  }
}
