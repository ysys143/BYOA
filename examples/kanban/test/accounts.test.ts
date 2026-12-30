import assert from "node:assert/strict";
import { test } from "node:test";
import { accountManager } from "../agent/runtime/src/accounts";
import { fakeProvider } from "./fakeProvider";

const tick = () => new Promise((done) => setImmediate(done));

test("로그인, 로그아웃하면 상태가 바뀌고 이전 작업자를 버린다", async () => {
  const switched: string[] = [];
  const manager = accountManager({ claude: fakeProvider() }, () => undefined, (id) => void switched.push(id));
  const login = manager.run("claude", "login");
  await tick();
  assert.equal(manager.list().claude?.url, "https://example.com/authorize");
  assert.equal(manager.list().claude?.needsCode, true);
  await manager.run("claude", "code", " o k\n");
  await login;
  assert.deepEqual([manager.list().claude?.status, manager.list().claude?.url], ["signedIn", null]);
  await manager.run("claude", "logout");
  assert.equal(manager.list().claude?.status, "signedOut");
  assert.deepEqual(switched, ["claude", "claude"]);
});

test("취소는 오류가 아니고, 잘못된 코드는 오류를 남긴다", async () => {
  const switched: string[] = [];
  const manager = accountManager({ agy: fakeProvider() }, () => undefined, (id) => void switched.push(id));
  const cancelled = manager.run("agy", "login");
  await manager.run("agy", "cancel");
  await cancelled;
  assert.deepEqual([manager.list().agy?.status, manager.list().agy?.error], ["signedOut", null]);
  const wrong = manager.run("agy", "login");
  await tick();
  await manager.run("agy", "code", "no");
  await wrong;
  assert.deepEqual([manager.list().agy?.status, manager.list().agy?.error], ["signedOut", "잘못된 코드"]);
  assert.deepEqual(switched, []);
});
