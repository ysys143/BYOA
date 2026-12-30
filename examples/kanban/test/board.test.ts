import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Board } from "../server/board";

test("오래된 버전의 변경은 거절하고 일부만 적용하지 않는다", () => {
  const board = new Board(null);
  board.move([{ id: "K-2" }], "doing", null); // 사람이 먼저 옮김
  assert.throws(() => board.move([{ id: "K-1", version: 1 }, { id: "K-2", version: 1 }], "done", null), /변경되었습니다/);
  assert.equal(board.get("K-1")?.column, "todo");
});

test("삭제를 되돌리면 순서가 복원되고 버전은 올라간다", () => {
  const board = new Board(null);
  const before = board.state().cards.map((c) => c.id);
  board.remove([{ id: "K-2" }, { id: "K-5" }]);
  board.undo(null);
  assert.deepEqual(board.state().cards.map((c) => c.id), before);
  assert.equal(board.get("K-2")?.version, 2);
});

test("이후에 바뀐 카드는 되돌리지 않는다", () => {
  const board = new Board(null);
  const op = board.move([{ id: "K-1" }], "done", null);
  board.update({ id: "K-1" }, { title: "사람이 고침" });
  assert.throws(() => board.undo(op), /되돌릴 수 없습니다/);
});

test("저장 후 다시 열면 유지되고 삭제한 ID는 재사용하지 않는다", () => {
  const file = join(mkdtempSync(join(tmpdir(), "kb-")), "board.json");
  const board = new Board(file);
  board.remove([{ id: "K-9" }]);
  const reopened = new Board(file);
  assert.equal(reopened.get("K-9"), undefined);
  assert.deepEqual(reopened.create([{ title: "새 카드", column: "todo" }]).ids, ["K-10"]);
});

test("여러 장을 옮긴 작업에서 한 장만 되돌린다", () => {
  const board = new Board(null);
  const op = board.move([{ id: "K-1" }, { id: "K-2" }], "done", null);
  board.undo(op, "K-1");
  assert.equal(board.get("K-1")?.column, "todo");
  assert.equal(board.get("K-2")?.column, "done");
  assert.deepEqual(board.describe(op).map((c) => c.undone), [true, false]);
});

test("같은 카드를 두 번 바꾸고 지운 뒤 차례로 모두 되돌린다", () => {
  const board = new Board(null);
  const before = board.get("K-1");
  board.update({ id: "K-1" }, { title: "첫 번째" });
  board.move([{ id: "K-1" }], "done", null);
  board.remove([{ id: "K-1" }]);
  for (let i = 0; i < 3; i++) board.undo(null);
  assert.deepEqual({ ...board.get("K-1"), version: 1 }, before);
  assert.throws(() => board.undo(null), /되돌릴 작업이 없습니다/);
});
