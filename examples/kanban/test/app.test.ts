import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import WebSocket from "ws";
import type { Agent, AgentOptions } from "../agent/runtime/src/agents/common";
import { startApp } from "../agent/runtime/src/app";
import { localHost } from "../agent/runtime/src/host";
import { serveMcp } from "../agent/runtime/src/mcp";
import type { ServerMessage } from "../agent/runtime/src/types";
import { kanbanApp } from "../server/kanban";
import type { BoardState } from "../shared/types";

/** 실제 MCP 클라이언트로 도구를 부르는 모의 작업자. 삭제를 한 번 요청한다. */
const fake = ({ mcpUrl, token }: AgentOptions): Agent => ({
  send: async ({ onDelta }) => {
    const client = new Client({ name: "fake", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    const result = await client.callTool({ name: "delete_cards", arguments: { cards: [{ id: "K-1", version: 1 }] } });
    onDelta((result.content as { text: string }[])[0]?.text ?? "");
    await client.close();
  },
  models: () => Promise.resolve([]),
  reset: () => {
    // 모의 작업자는 상태가 없다.
  },
  dispose: () => {
    // 모의 작업자는 프로세스가 없다.
  },
});

async function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "kb-"));
  const { adapter } = kanbanApp(null);
  return startApp({ adapter, webDir: "dist/web", port: 0, host: (runTool) => localHost(join(dataDir, "cwd"), { claude: fake, codex: fake, agy: fake }, adapter, runTool) });
}

const status = (url: string, headers: Record<string, string>, method = "GET") =>
  new Promise<number>((done, fail) => {
    request(url, { method, headers }, (res) => {
      res.resume();
      done(res.statusCode ?? 0);
    }).on("error", fail).end();
  });

test("다른 Host와 다른 Origin의 소켓, 토큰 없는 MCP를 거절한다", async () => {
  const app = await setup();
  assert.equal(await status(`${app.origin}/`, { Host: "evil.example" }), 403);
  const mcp = await serveMcp(kanbanApp(null).adapter, "secret", () => Promise.resolve({ text: "", isError: false }));
  assert.equal(await status(mcp.url, {}, "POST"), 401);
  await mcp.close();
  const socket = new WebSocket(`${app.origin.replace("http", "ws")}/ws`, { origin: "http://evil.example" });
  await new Promise<void>((done, fail) => {
    socket.on("error", () => done());
    socket.on("open", () => fail(new Error("연결되면 안 된다")));
  });
  await app.close();
});

for (const approve of [false, true]) {
  test(`삭제는 사용자가 ${approve ? "승인하면 적용된다" : "거절하면 적용되지 않는다"}`, async () => {
    const app = await setup();
    const socket = new WebSocket(`${app.origin.replace("http", "ws")}/ws`, { origin: app.origin });
    let started = false;
    let pendingDuringApproval = false;
    const final = await new Promise<Extract<ServerMessage, { type: "state" }>>((done) => {
      socket.on("message", (data) => {
        const message = JSON.parse((data as Buffer).toString()) as ServerMessage;
        if (message.type !== "state") return;
        const approval = message.chat.find((i) => i.kind === "approval");
        if (!started) {
          started = true;
          socket.send(JSON.stringify({ type: "send", agent: "claude", model: null, text: "K-1 삭제" }));
        } else if (approval?.kind === "approval" && approval.status === "pending" && !pendingDuringApproval) {
          pendingDuringApproval = (message.app as BoardState).cards.some((c) => c.id === "K-1");
          socket.send(JSON.stringify({ type: "approve", id: approval.id, ok: approve }));
        } else if (approval && !message.running) done(message);
      });
    });
    assert.ok(pendingDuringApproval, "승인 전에는 카드가 남아 있어야 한다");
    const board = final.app as BoardState;
    assert.equal(board.cards.some((c) => c.id === "K-1"), !approve);
    socket.close();
    await app.close();
  });
}

test("작업자가 바꾼 카드는 다음 요청까지 표시하고, 화면의 잘못된 조작은 거절한다", async () => {
  const { adapter, board } = kanbanApp(null);
  const move = adapter.tools.find((t) => t.name === "move_cards");
  assert.ok(move);
  adapter.onTurn?.("codex");
  await move.run({ cards: [{ id: "K-1", version: 1 }], column: "done" }, { selection: [], signal: new AbortController().signal, approve: () => Promise.resolve(true) });
  assert.deepEqual([board.ui.changed["K-1"]?.agent, board.ui.changed["K-1"]?.move], ["codex", { from: "todo", to: "done" }]);
  adapter.onTurn?.("claude");
  assert.deepEqual(board.ui.changed, {});
  assert.throws(() => adapter.handle({ type: "ui", patch: { changed: {} } }));
  assert.throws(() => adapter.handle({ type: "update", id: "K-1", patch: { version: 9 } }));
  assert.throws(() => adapter.handle({ type: "move", ids: ["K-1"], column: "없는 열", beforeId: null }));
});
