import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import WebSocket from "ws";
import { notesApp } from "../example/notes";
import type { Agent, AgentOptions } from "../src/agents/common";
import { startApp } from "../src/app";
import { localHost } from "../src/host";
import type { ClientMessage, ServerMessage } from "../src/types";

type State = Extract<ServerMessage, { type: "state" }>;

/** 첫 메모를 삭제하려는 모의 작업자. "조용히"를 받으면 답변 없이 끝낸다. */
const fake = ({ mcpUrl, token }: AgentOptions): Agent => ({
  send: async ({ text, onDelta }) => {
    if (text === "조용히") return;
    const client = new Client({ name: "fake", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    await client.callTool({ name: "delete_notes", arguments: { notes: [{ id: "N-1", version: 1 }] } });
    onDelta("끝");
    await client.close();
  },
  models: () => Promise.resolve([]),
  reset: () => undefined,
  dispose: () => undefined,
});

test("삭제는 앱에서 승인해야 실행되고, 되돌릴 수 있다. 다른 출처의 소켓은 거절한다", { timeout: 20_000 }, async () => {
  const turns: (string | null)[] = [];
  const { adapter: base, notes } = notesApp();
  const adapter = { ...base, onTurn: (agent: string | null) => void turns.push(agent) };
  const app = await startApp({
    adapter,
    webDir: tmpdir(),
    port: 0,
    host: (runTool) => localHost(mkdtempSync(join(tmpdir(), "chat-")), { claude: fake }, adapter, runTool),
  });
  assert.equal((await fetch(app.origin, { method: "POST", headers: { Origin: "http://evil.example" } })).status, 403);
  const url = `${app.origin.replace("http", "ws")}/ws`;
  await new Promise<void>((done) => new WebSocket(url, { origin: "http://evil.example" }).on("error", () => done()));

  const socket = new WebSocket(url, { origin: app.origin });
  let last: State | undefined;
  const waiters: (() => void)[] = [];
  socket.on("message", (data) => {
    const message = JSON.parse((data as Buffer).toString()) as ServerMessage;
    if (message.type === "state") last = message;
    for (const wake of waiters.splice(0)) wake();
  });
  const until = async (check: (s: State) => boolean) => {
    for (;;) {
      if (last && check(last)) return last;
      await new Promise<void>((done) => waiters.push(done));
    }
  };
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  await until(() => true);

  for (const ok of [false, true]) {
    send({ type: "send", agent: "claude", model: null, text: "지워 줘" });
    const asking = await until((s) => s.chat.some((i) => i.kind === "approval" && i.status === "pending"));
    assert.equal(notes().length, 2, "승인 전에는 지우지 않는다");
    const item = asking.chat.find((i) => i.kind === "approval" && i.status === "pending");
    send({ type: "approve", id: item?.id ?? "", ok });
    await until((s) => !s.running);
    assert.equal(notes().length, ok ? 1 : 2);
  }
  const receipt = last?.chat.find((i) => i.kind === "receipt");
  send({ type: "undo", opId: receipt?.kind === "receipt" ? (receipt.ops[0]?.opId ?? null) : null });
  await until((s) => s.chat.some((i) => i.kind === "receipt" && i.ops.every((o) => o.changes.every((c) => c.undone))));
  assert.equal(notes().length, 2);

  send({ type: "send", agent: "claude", model: null, text: "조용히" });
  await until((s) => !s.running && s.chat.some((i) => i.kind === "notice" && i.text === "Claude가 답변 없이 끝냈습니다."));
  send({ type: "reset" });
  await until((s) => !s.chat.length);
  assert.deepEqual(turns, ["claude", "claude", "claude", null]);
  socket.close();
  await app.close();
});
