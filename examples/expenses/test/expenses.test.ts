import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { expensesApp } from "../agent/expenses";

const sample = new URL("../data.sample.json", import.meta.url).pathname;
const open = () => {
  const file = join(mkdtempSync(join(tmpdir(), "expenses-")), "data.json");
  const app = expensesApp(file, sample);
  const call = (name: string, args: unknown, ok = true) => {
    const tool = app.adapter.tools.find((t) => t.name === name);
    assert.ok(tool);
    return tool.run(args as never, { selection: [], signal: new AbortController().signal, approve: () => Promise.resolve(ok) });
  };
  return { ...app, call, stored: () => JSON.parse(readFileSync(file, "utf8")) as { id: number; amount: number }[] };
};

test("작업자가 읽은 뒤 사람이 바꾼 지출은 덮어쓰지 않는다", async () => {
  const { commands, call } = open();
  commands.update("1", { amount: 100 });
  await assert.rejects(async () => call("update_expenses", { changes: [{ id: "1", version: 1, amount: 5 }] }), /그사이 바뀌었습니다/);
  assert.equal(commands.list()[0]?.amount, 100);
});

test("삭제는 거절하면 그대로이고, 승인한 뒤 되돌리면 파일에도 원래 자리로 돌아온다", async () => {
  const { adapter, commands, call, stored } = open();
  const items = [{ id: "2", version: 1 }];
  await call("delete_expenses", { items }, false);
  assert.equal(commands.list().length, 5);
  const { opId } = await call("delete_expenses", { items });
  assert.deepEqual(stored().map((r) => r.id), [1, 3, 4, 5]);
  await adapter.undo(opId ?? null);
  assert.deepEqual(stored().map((r) => r.id), [1, 2, 3, 4, 5]);
});

test("기존 REST API처럼 숫자 ID로 만들고 저장한다", () => {
  const { commands, stored } = open();
  assert.equal(commands.create({ date: "2026-12-28", title: "커피", category: "식비", amount: 4500 })?.id, 6);
  assert.deepEqual(stored().map((r) => r.id), [1, 2, 3, 4, 5, 6]);
});
