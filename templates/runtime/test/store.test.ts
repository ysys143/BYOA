import assert from "node:assert/strict";
import { test } from "node:test";
import { createStore } from "../src/store";

const make = (save?: () => void) =>
  createStore(["a", "b", "c"].map((id) => ({ id, n: 0 })), { describe: (b, a) => `${b?.n ?? "-"}→${a?.n ?? "-"}`, save });
type Store = ReturnType<typeof make>;
const setTo = (s: Store, ids: string[], n: number) =>
  s.commit(s.check(s.withVersion().filter((i) => ids.includes(i.id))).map((before) => ({ before, after: { ...before, n } })));

test("같은 항목을 두 번 바꿔도 나중 것부터 모두 되돌릴 수 있다", () => {
  const s = make();
  const ops = [setTo(s, ["a", "b"], 1), setTo(s, ["a"], 2)];
  for (const op of ops.reverse()) s.undo(op);
  assert.deepEqual(s.items().map((i) => i.n), [0, 0, 0]);
});

test("항목 하나만 되돌리고, 이후에 바뀐 항목은 되돌리지 않는다", () => {
  const s = make();
  const op = setTo(s, ["a", "b"], 1);
  s.undo(op, "a");
  assert.deepEqual(s.items().map((i) => i.n), [0, 1, 0]);
  assert.deepEqual(s.describe(op).map((c) => c.undone), [true, false]);
  setTo(s, ["b"], 5);
  assert.throws(() => s.undo(op, "b"), /이후에 바뀐/);
});

test("삭제를 되돌리면 원래 자리로 오고, 옛 버전과 저장 실패는 상태를 바꾸지 않는다", () => {
  const s = make();
  const old = s.withVersion().slice(0, 2);
  s.undo(s.commit(s.check(old).map((before) => ({ before, after: null }))));
  assert.deepEqual(s.items().map((i) => i.id), ["a", "b", "c"]);
  assert.throws(() => s.check(old), /그사이 바뀌었습니다/);
  const broken = make(() => {
    throw new Error("디스크");
  });
  assert.throws(() => setTo(broken, ["a"], 1), /디스크/);
  assert.equal(broken.items()[0]?.n, 0);
});
