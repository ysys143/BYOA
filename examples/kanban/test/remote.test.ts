import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import WebSocket, { WebSocketServer } from "ws";
import type { Agent, AgentOptions } from "../agent/runtime/src/agents/common";
import { startApp } from "../agent/runtime/src/app";
import { startConnector } from "../agent/runtime/src/remote/connector";
import type { ClientMessage, ServerMessage } from "../agent/runtime/src/types";
import { kanbanApp } from "../server/kanban";
import type { BoardState } from "../shared/types";
import { fakeProvider } from "./fakeProvider";

const KEY = "access-key-for-test-only";
const TOKEN = "connector-token-for-test-only-0123456789";
const spec = kanbanApp(null).adapter;
type State = Extract<ServerMessage, { type: "state" }>;

/** 카드를 옮기는 모의 작업자. "멈춤"을 받으면 중지될 때까지 기다린다. */
const fake = ({ mcpUrl, token }: AgentOptions): Agent => ({
  send: async ({ text, signal, onDelta }) => {
    if (text.includes("멈춤")) {
      await new Promise<void>((done) => {
        signal.addEventListener("abort", () => done(), { once: true });
      });
      return;
    }
    const client = new Client({ name: "fake", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(mcpUrl), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
    await client.callTool({ name: "move_cards", arguments: { cards: [{ id: "K-1", version: 1 }], column: "done" } });
    onDelta("옮겼습니다");
    await client.close();
  },
  models: () => Promise.resolve([{ id: "m1", title: "모델 1" }]),
  reset: () => {
    // 모의 작업자는 상태가 없다.
  },
  dispose: () => {
    // 모의 작업자는 프로세스가 없다.
  },
});

async function freePort() {
  const { createServer } = await import("node:net");
  return new Promise<number>((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const address = probe.address();
      probe.close(() => done(typeof address === "object" && address ? address.port : 0));
    });
  });
}

async function start() {
  const port = await freePort();
  const publicUrl = `http://127.0.0.1:${port}`;
  const app = await startApp({
    adapter: kanbanApp(null).adapter,
    webDir: "dist/web",
    port,
    remote: { publicUrl, accessKey: KEY, connectorToken: TOKEN, bind: "127.0.0.1", name: "<Kanban>" },
  });
  return { app, publicUrl };
}

const login = (publicUrl: string, key: string) =>
  fetch(`${publicUrl}/login`, { method: "POST", body: new URLSearchParams({ key }), redirect: "manual" });

const refused = (url: string, options: WebSocket.ClientOptions) =>
  new Promise<boolean>((done) => {
    const socket = new WebSocket(url, options);
    socket.on("error", () => done(true));
    socket.on("open", () => {
      socket.close();
      done(false);
    });
  });

/** 로그인한 브라우저 */
async function browser(publicUrl: string) {
  const cookie = (await login(publicUrl, KEY)).headers.get("set-cookie")?.split(";")[0] ?? "";
  const socket = new WebSocket(`${publicUrl.replace("http", "ws")}/ws`, { origin: publicUrl, headers: { cookie } });
  let last: State | undefined;
  const waiters: (() => void)[] = [];
  socket.on("message", (data) => {
    const message = JSON.parse((data as Buffer).toString()) as ServerMessage;
    if (message.type === "state") last = message;
    for (const wake of waiters.splice(0)) wake();
  });
  const until = async (check: (state: State) => boolean): Promise<State> => {
    for (;;) {
      if (last && check(last)) return last;
      await new Promise<void>((done) => waiters.push(done));
    }
  };
  const send = (message: ClientMessage) => socket.send(JSON.stringify(message));
  return { until, send, close: () => socket.close() };
}

test("로그인과 토큰 없이는 화면, 소켓, 터널에 들어올 수 없다", async () => {
  const { app, publicUrl } = await start();
  const ws = publicUrl.replace("http", "ws");
  assert.equal((await fetch(`${publicUrl}/`, { redirect: "manual" })).headers.get("location"), "/login");
  assert.match(await (await fetch(`${publicUrl}/login`)).text(), /<h1 translate="no">&#60;Kanban&#62;<\/h1>/);
  assert.equal((await fetch(`${publicUrl}/assets/index.js`)).status, 401);
  assert.equal((await login(publicUrl, "wrong-key-wrong-key")).status, 401);
  assert.ok(await refused(`${ws}/ws`, { origin: publicUrl }));
  assert.ok(await refused(`${ws}/connector`, {}));
  assert.ok(await refused(`${ws}/connector`, { headers: { Authorization: "Bearer wrong" } }));
  for (let i = 0; i < 4; i++) await login(publicUrl, "wrong-key-wrong-key");
  assert.equal((await login(publicUrl, KEY)).status, 429);
  await app.close();
});

test("터널 너머의 작업자가 보드를 바꾸고, 중지와 연결 해제가 화면에 반영된다", { timeout: 20_000 }, async () => {
  const { app, publicUrl } = await start();
  const user = await browser(publicUrl);
  assert.deepEqual((await user.until(() => true)).agents, []);

  const connector = await startConnector({
    relayUrl: publicUrl,
    token: TOKEN,
    cwd: mkdtempSync(join(tmpdir(), "kb-conn-")),
    agents: { claude: fake },
    spec,
    log: () => {
      // 시험에서는 기록하지 않는다.
    },
  });
  await user.until((s) => s.agents.includes("claude"));

  user.send({ type: "send", agent: "claude", model: null, text: "K-1을 완료로" });
  const moved = await user.until((s) => !s.running && s.chat.some((i) => i.kind === "receipt"));
  assert.equal((moved.app as BoardState).cards.find((c) => c.id === "K-1")?.column, "done");
  assert.ok(moved.chat.some((i) => i.kind === "assistant" && i.text === "옮겼습니다"));

  user.send({ type: "send", agent: "claude", model: null, text: "멈춤" });
  await user.until((s) => s.running === "claude");
  user.send({ type: "stop" });
  await user.until((s) => !s.running);

  user.send({ type: "send", agent: "claude", model: null, text: "멈춤" });
  await user.until((s) => s.running === "claude");
  await connector.close();
  const offline = await user.until((s) => !s.running && s.agents.length === 0);
  assert.ok(offline.chat.some((i) => i.kind === "notice" && i.text.includes("끊겼습니다")));

  user.close();
  await app.close();
});

test("연결기는 루프백이 아닌 평문 주소를 거절한다", async () => {
  await assert.rejects(startConnector({ relayUrl: "http://example.com", token: TOKEN, cwd: tmpdir(), agents: {}, spec }), /https/);
});

for (const remoteLogin of [false, true]) {
  test(`원격 로그인 ${remoteLogin ? "허용: 코드를 전달해 로그인한다" : "기본값: PC가 거절하고 이메일을 보내지 않는다"}`, { timeout: 20_000 }, async () => {
    const { app, publicUrl } = await start();
    const user = await browser(publicUrl);
    const provider = fakeProvider();
    let started = 0;
    const connector = await startConnector({
      relayUrl: publicUrl,
      token: TOKEN,
      cwd: mkdtempSync(join(tmpdir(), "kb-conn-")),
      agents: { claude: fake },
      spec,
      auth: { claude: { ...provider, login: (events) => ((started += 1), provider.login(events)) } },
      remoteLogin,
      log: () => {
        // 시험에서는 기록하지 않는다.
      },
    });
    await user.until((s) => s.agents.includes("claude"));
    user.send({ type: "account", agent: "claude", action: "check" });
    const checked = await user.until((s) => s.accounts.claude?.status === "signedOut");
    assert.equal(checked.access, remoteLogin ? "signin" : "view");
    user.send({ type: "account", agent: "claude", action: "login" });
    if (remoteLogin) {
      await user.until((s) => s.accounts.claude?.needsCode === true);
      user.send({ type: "account", agent: "claude", action: "code", code: "ok" });
      const signedIn = await user.until((s) => s.accounts.claude?.status === "signedIn");
      assert.equal(signedIn.accounts.claude?.label, null);
    } else {
      // 거절된 요청 뒤의 확인까지 돌아오면 PC에서 로그인을 시작하지 않은 것이다.
      user.send({ type: "account", agent: "claude", action: "check" });
      await new Promise((done) => setTimeout(done, 200));
    }
    assert.equal(started, remoteLogin ? 1 : 0);
    user.close();
    await connector.close();
    await app.close();
  });
}

test("원격 서버가 로그인을 직접 지시해도 허용하지 않은 연결기는 시작하지 않는다", { timeout: 20_000 }, async (t) => {
  const port = await freePort();
  const hostile = new WebSocketServer({ port, host: "127.0.0.1" });
  const received: string[] = [];
  const answered = new Promise<void>((done) => {
    hostile.on("connection", (socket) => {
      socket.on("message", (data) => {
        const text = (data as Buffer).toString();
        received.push(text);
        if (text.includes("signedOut")) done();
      });
      for (const action of ["login", "code", "cancel", "logout", "check"]) socket.send(JSON.stringify({ type: "account", agent: "claude", action, code: "ok" }));
    });
  });
  const provider = fakeProvider();
  const called: string[] = [];
  const connector = await startConnector({
    relayUrl: `http://127.0.0.1:${port}`,
    token: TOKEN,
    cwd: mkdtempSync(join(tmpdir(), "kb-conn-")),
    agents: { claude: fake },
    spec,
    auth: {
      claude: {
        status: provider.status,
        login: (events) => (called.push("login"), provider.login(events)),
        logout: () => (called.push("logout"), provider.logout()),
      },
    },
    log: () => {
      // 시험에서는 기록하지 않는다.
    },
  });
  // 실패해도 시험이 끝나도록 정리를 먼저 등록한다.
  t.after(async () => {
    await connector.close();
    hostile.close();
  });
  await answered;
  assert.deepEqual(called, []);
});
