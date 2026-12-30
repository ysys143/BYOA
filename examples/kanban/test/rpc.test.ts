import assert from "node:assert/strict";
import { test } from "node:test";
import { RpcProcess } from "../agent/runtime/src/agents/common";

test("params나 result가 없는 메시지도 받는다", async () => {
  // 요청마다 결과만 담아 답하고, params 없는 알림을 하나 보내는 가짜 프로세스
  const echo = `process.stdin.on("data", (d) => { const { id } = JSON.parse(d); console.log(JSON.stringify({ method: "ping" })); console.log(JSON.stringify({ id, result: { ok: true } })); });`;
  const rpc = new RpcProcess(process.execPath, ["-e", echo], process.cwd(), {});
  const seen: string[] = [];
  rpc.onNotification = (method) => seen.push(method);
  assert.deepEqual(await rpc.request("x", {}), { ok: true });
  assert.deepEqual(seen, ["ping"]);
  rpc.kill();
});
