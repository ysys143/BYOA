import type { Change } from "./types";

export interface Ref {
  id: string;
  version: number;
}

/** 작업 한 번에서 항목 하나가 바뀐 기록 */
interface Entry<T> {
  id: string;
  before: T | null;
  after: T | null;
  index: number;
  beforeVersion: number;
  afterVersion: number;
  undone: boolean;
}

/**
 * 버전 검사와 항목별 되돌리기를 갖춘 메모리 저장소. 사람과 작업자의 변경이 모두 commit을 지나야 한다.
 * save가 실패하면 상태를 바꾸지 않는다.
 */
export function createStore<T extends { id: string }>(
  initial: T[],
  { describe, save = () => undefined, onChange = () => undefined }: { describe: (before: T | null, after: T | null) => string; save?: (items: T[]) => void; onChange?: () => void },
) {
  let items = [...initial];
  let nextOp = 1;
  const versions = new Map<string, number>();
  const history = new Map<number, Entry<T>[]>();
  const version = (id: string) => versions.get(id) ?? 1;
  const bump = (id: string) => {
    versions.set(id, version(id) + 1);
    return version(id);
  };
  /** 항목을 바꾸거나 지우거나 원래 자리에 넣는다. */
  const place = (list: T[], id: string, value: T | null, index: number) => {
    const at = list.findIndex((i) => i.id === id);
    const next = list.filter((i) => i.id !== id);
    if (value) next.splice(at >= 0 ? at : index, 0, value);
    return next;
  };

  return {
    items: () => items,
    withVersion: () => items.map((i) => ({ ...i, version: version(i.id) })),
    /** 읽은 뒤 바뀐 항목이 하나라도 있으면 아무것도 바꾸지 않도록, 쓰기 전에 모두 확인한다. */
    check(refs: Ref[]): T[] {
      if (new Set(refs.map((r) => r.id)).size !== refs.length) throw new Error("같은 항목이 두 번 들어 있습니다.");
      return refs.map((ref) => {
        const item = items.find((i) => i.id === ref.id);
        if (!item) throw new Error(`항목이 없습니다: ${ref.id}. 다시 읽으세요.`);
        if (version(ref.id) !== ref.version) throw new Error(`${ref.id}가 그사이 바뀌었습니다. 다시 읽으세요.`);
        return item;
      });
    },
    /** before가 null이면 추가, after가 null이면 삭제다. 한 번의 호출이 한 번의 되돌리기가 된다. */
    commit(changes: { before: T | null; after: T | null }[]): number {
      let next = items;
      const planned = changes.flatMap(({ before, after }) => {
        const id = (after ?? before)?.id;
        if (id === undefined) return [];
        const index = before ? next.findIndex((i) => i.id === id) : next.length;
        next = place(next, id, after, index);
        return [{ id, before, after, index }];
      });
      save(next);
      items = next;
      const opId = nextOp++;
      history.set(opId, planned.map((p) => ({ ...p, beforeVersion: version(p.id), afterVersion: bump(p.id), undone: false })));
      onChange();
      return opId;
    },
    undo(opId: number | null, itemId?: string): number {
      const id = opId ?? [...history].reverse().find(([, entries]) => entries.some((e) => !e.undone))?.[0];
      const targets = (id === undefined ? [] : (history.get(id) ?? [])).filter((e) => !e.undone && (itemId === undefined || e.id === itemId));
      if (id === undefined || !targets.length) throw new Error("되돌릴 변경이 없습니다.");
      if (targets.some((e) => version(e.id) !== e.afterVersion)) throw new Error("이후에 바뀐 항목이 있어 되돌릴 수 없습니다.");
      let next = items;
      for (const e of [...targets].reverse()) next = place(next, e.id, e.before, e.index);
      save(next);
      items = next;
      for (const e of targets) {
        const restored = bump(e.id);
        e.undone = true;
        // 되돌려서 이전 상태가 됐으므로, 그 상태를 만든 앞선 작업도 이어서 되돌릴 수 있어야 한다.
        for (const other of [...history.values()].flat()) {
          if (other !== e && other.id === e.id && !other.undone && other.afterVersion === e.beforeVersion) other.afterVersion = restored;
        }
      }
      onChange();
      return id;
    },
    describe: (opId: number): Change[] => (history.get(opId) ?? []).map((e) => ({ itemId: e.id, text: describe(e.before, e.after), undone: e.undone })),
  };
}
