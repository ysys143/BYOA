import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { savePort, savedPort } from "../src/lifecycle";

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("부모의 파이프가 닫히면 래퍼가 띄운, SIGTERM을 무시하는 작업자까지 끝낸다", { timeout: 20_000 }, async () => {
  // npm으로 설치한 codex처럼 래퍼가 본체를 띄우고, 본체는 SIGTERM을 무시한다.
  const worker = `process.on("SIGTERM", () => {}); setInterval(() => {}, 1000); console.log(JSON.stringify({ method: "pid", params: process.pid }))`;
  const wrapper = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(worker)}], { stdio: "inherit" })`;
  const script = `
    import { RpcProcess } from "./src/agents/common";
    import { closeOnExit } from "./src/lifecycle";
    const rpc = new RpcProcess(process.execPath, ["-e", ${JSON.stringify(wrapper)}], process.cwd(), {});
    rpc.onNotification = (_m, pid) => console.log("PID " + pid);
    closeOnExit(async () => rpc.kill());
  `;
  const server = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { env: { ...process.env, AGENT_CHAT_EXIT_ON_STDIN_CLOSE: "1" }, stdio: ["pipe", "pipe", "inherit"] });
  const pid = await new Promise<number>((done) => server.stdout.on("data", (d: Buffer) => {
    const found = /PID (\d+)/.exec(d.toString())?.[1];
    if (found) done(Number(found));
  }));
  assert.ok(alive(pid));
  server.stdin.end();
  await new Promise((done) => server.once("exit", done));
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((done) => setTimeout(done, 50));
  assert.equal(alive(pid), false);
});

test("지난번 포트가 비어 있을 때만 다시 쓴다", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "port-")), "data", "port");
  assert.equal(await savedPort(file), 0);
  const busy = createServer();
  const port = await new Promise<number>((done) => busy.listen(0, "127.0.0.1", () => done((busy.address() as { port: number }).port)));
  savePort(file, port);
  assert.equal(await savedPort(file), 0);
  await new Promise((done) => busy.close(done));
  assert.equal(await savedPort(file), port);
});
