import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, resolve, sep } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { AppAdapter } from "./adapter";
import { AGENT_TITLES, type AgentId, type ChatItem, type ClientMessage, type ServerMessage } from "./types";
import type { AgentHost } from "./host";
import { sameSecret, type ToolRunner } from "./mcp";
import { createAuth } from "./remote/auth";
import { MAX_MESSAGE } from "./remote/protocol";
import { relayHost } from "./remote/relayHost";

export interface AppOptions {
  adapter: AppAdapter;
  webDir: string;
  /** 대상 앱의 기존 HTTP API. 처리했으면 true. Host·Origin·로그인 검사를 지난 요청만 온다. */
  api?: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>;
  port: number;
  /** 같은 PC에서 작업자를 실행할 때 */
  host?: (runTool: ToolRunner, onChange: () => void) => Promise<AgentHost>;
  /** 원격에 띄우고 PC의 연결기를 받을 때. TLS는 앞단에서 처리한다. */
  remote?: { publicUrl: string; accessKey: string; connectorToken: string; bind: string; /** 접속 화면에 보일 앱 이름 */ name?: string };
}

const APPROVAL_TIMEOUT_MS = 5 * 60_000;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export async function startApp({ adapter, webDir, api, port, host: createHost, remote }: AppOptions) {
  const chat: ChatItem[] = [];
  const clients = new Set<WebSocket>();
  const approvals = new Map<string, (ok: boolean) => void>();
  let running: { agent: AgentId; abort: AbortController; selection: string[]; ops: number[] } | null = null;
  let scheduled = false;

  const send = (socket: WebSocket, message: ServerMessage) => socket.send(JSON.stringify(message));
  const state = (): ServerMessage => ({
    type: "state",
    app: adapter.snapshot(),
    chat,
    running: running?.agent ?? null,
    agents: agents.available(),
    remote: remote !== undefined,
    accounts: agents.accounts(),
    access: agents.access(),
  });
  const publish = () => {
    if (scheduled) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      for (const socket of clients) send(socket, state());
    }, 30);
  };
  adapter.subscribe(publish);
  const add = <T extends ChatItem>(item: T): T => {
    chat.push(item);
    publish();
    return item;
  };

  /** 작업자의 도구 호출. 진행 중인 턴이 없으면 거절한다. */
  async function runTool(name: string, args: unknown): Promise<{ text: string; isError: boolean }> {
    const turn = running;
    const tool = adapter.tools.find((t) => t.name === name);
    if (!turn || turn.abort.signal.aborted || !tool) return { text: "진행 중인 요청이 없습니다.", isError: true };
    const startedAt = Date.now();
    const approve = (text: string, titles: string[], itemIds: string[]) =>
      new Promise<boolean>((done) => {
        const item = add({ id: randomUUID(), kind: "approval", text, titles, itemIds, agent: turn.agent, status: "pending" as const });
        const finish = (ok: boolean) => {
          if (!approvals.delete(item.id)) return;
          clearTimeout(timer);
          (item as Extract<ChatItem, { kind: "approval" }>).status = ok ? "approved" : "denied";
          publish();
          done(ok);
        };
        const timer = setTimeout(() => finish(false), APPROVAL_TIMEOUT_MS);
        approvals.set(item.id, finish);
        turn.abort.signal.addEventListener("abort", () => finish(false), { once: true });
      });
    try {
      const result = await tool.run(args as never, { selection: turn.selection, signal: turn.abort.signal, approve });
      if (result.opId !== undefined) {
        turn.ops.push(result.opId);
      }
      if (result.undid !== undefined) syncReceipts(result.undid);
      const write = result.opId !== undefined || result.undid !== undefined;
      add({ id: randomUUID(), kind: "tool", text: result.summary, ok: true, write, at: Date.now(), startedAt });
      return { text: JSON.stringify(result.data), isError: false };
    } catch (error) {
      const text = (error as Error).message;
      add({ id: randomUUID(), kind: "tool", text: `${name} 실패: ${text}`, ok: false, write: false, at: Date.now(), startedAt });
      return { text, isError: true };
    }
  }

  /** 되돌린 작업의 상태를 대화의 변경 목록에 반영한다. */
  function syncReceipts(opId: number) {
    for (const item of chat) {
      if (item.kind !== "receipt") continue;
      for (const op of item.ops) if (op.opId === opId) op.changes = adapter.describe(opId);
    }
    publish();
  }

  let lastAgent: AgentId | null = null;
  const relay = remote ? relayHost(runTool, publish) : null;
  const chosen = relay ? relay.host : await createHost?.(runTool, publish);
  if (!chosen) throw new Error("작업자 실행 방식을 지정해야 합니다.");
  const agents: AgentHost = chosen;

  const auth = remote ? createAuth(remote.accessKey, remote.publicUrl.startsWith("https://"), remote.name) : null;
  let origin = "";
  const server = createServer((req, res) => void serve(req, res));
  // 원격에서는 앞단 프록시가 넘긴 Host도 공개 주소와 같아야 한다. 로컬에서는 DNS 리바인딩을 막는다.
  const ourHost = (req: IncomingMessage) => req.headers.host === new URL(origin).host;

  async function serve(req: IncomingMessage, res: ServerResponse) {
    try {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (remote && path === "/healthz") return void res.writeHead(200).end("ok");
      if (!ourHost(req)) return void res.writeHead(403).end();
      res.setHeader("X-Content-Type-Options", "nosniff");
      if (auth) {
        res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'");
        res.setHeader("Referrer-Policy", "same-origin");
        if (path === "/login") {
          await auth.login(req, res);
          return;
        }
        if (!auth.session(req)) {
          if (path === "/") return void res.writeHead(303, { Location: "/login" }).end();
          return void res.writeHead(401).end();
        }
        if (path === "/session") return void res.writeHead(204).end();
      }
      // 앱 데이터는 작업자가 읽는 글이다. 다른 웹사이트가 써 넣지 못하게 한다.
      if (req.method !== "GET" && req.headers.origin && req.headers.origin !== origin) return void res.writeHead(403).end();
      if (api && (await api(req, res))) return;
      if (req.method !== "GET") return void res.writeHead(405).end();
      const file = resolve(webDir, `.${path === "/" ? "/index.html" : path}`);
      if (!file.startsWith(resolve(webDir) + sep)) return void res.writeHead(403).end();
      const body = await readFile(file).catch(() => null);
      if (!body) return void res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
    } catch (error) {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  }

  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(port, remote?.bind ?? "127.0.0.1", done);
  });
  origin = remote ? new URL(remote.publicUrl).origin : `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function runTurn(agent: AgentId, model: string | null, text: string) {
    if (running) throw new Error("이전 요청이 끝난 뒤에 보내세요.");
    const selection = [...adapter.selection()];
    const current = { agent, abort: new AbortController(), selection, ops: [] as number[], replied: false };
    running = current;
    adapter.onTurn?.(agent);
    if (lastAgent && lastAgent !== agent) {
      add({ id: randomUUID(), kind: "notice", text: `${AGENT_TITLES[agent]}(으)로 바꿨습니다. 이전 작업자와의 대화 내용은 전달되지 않습니다.` });
    }
    lastAgent = agent;
    add({ id: randomUUID(), kind: "user", text, selected: selection });
    let reply: Extract<ChatItem, { kind: "assistant" }> | null = null;
    const prompt = selection.length ? `[선택한 항목: ${selection.join(", ")}]\n${text}` : text;
    try {
      await agents.send(agent, {
        text: prompt,
        model,
        signal: current.abort.signal,
        onDelta(delta) {
          // 도구 기록이 끼어들면 새 말풍선으로 이어 순서를 지킨다.
          if (!reply || chat.at(-1) !== reply) {
            if (!delta.trim()) return;
            current.replied = true;
            reply = add({ id: randomUUID(), kind: "assistant" as const, text: delta.trimStart(), agent });
          } else reply.text += delta;
          publish();
        },
        onNotice: (notice) => void add({ id: randomUUID(), kind: "notice", text: notice }),
      });
      if (current.abort.signal.aborted) add({ id: randomUUID(), kind: "notice", text: "중지했습니다. 이미 적용된 변경은 유지됩니다." });
      else if (!current.replied) add({ id: randomUUID(), kind: "notice", text: `${AGENT_TITLES[agent]}가 답변 없이 끝냈습니다.` });
    } catch (error) {
      const message = current.abort.signal.aborted ? "중지했습니다." : (error as Error).message;
      add({ id: randomUUID(), kind: "notice", text: message });
    } finally {
      current.abort.abort();
      running = null;
      const ops = current.ops.map((opId) => ({ opId, changes: adapter.describe(opId) })).filter((o) => o.changes.length);
      if (ops.length) add({ id: randomUUID(), kind: "receipt", ops });
      publish();
    }
  }

  async function handle(socket: WebSocket, message: ClientMessage) {
    switch (message.type) {
      case "app":
        await adapter.handle(message.action);
        break;
      case "undo":
        syncReceipts(await adapter.undo(message.opId, message.itemId));
        break;
      case "reset":
        if (running) throw new Error("작업 중에는 새 대화를 시작할 수 없습니다.");
        agents.reset();
        chat.length = 0;
        lastAgent = null;
        adapter.onTurn?.(null);
        publish();
        break;
      case "send":
        await runTurn(message.agent, message.model, message.text);
        break;
      case "stop":
        running?.abort.abort();
        break;
      case "approve":
        approvals.get(message.id)?.(message.ok);
        break;
      case "account":
        if (running?.agent === message.agent && (message.action === "login" || message.action === "logout")) {
          throw new Error("작업이 끝난 뒤에 계정을 바꾸세요.");
        }
        await agents.account(message.agent, message.action, message.code);
        break;
      case "models":
        send(socket, { type: "models", agent: message.agent, models: await agents.models(message.agent) });
        break;
    }
  }

  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE });
  server.on("upgrade", (req, socket, head) => {
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    const reject = () => socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
    if (!ourHost(req)) return void reject();
    if (path === "/ws") {
      // 다른 웹사이트가 작업자를 조종하지 못하도록 같은 출처만 받는다.
      if (req.headers.origin !== origin || (auth && !auth.session(req))) return void reject();
      sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws, req));
    } else if (path === "/connector" && relay && remote) {
      // 브라우저는 Authorization 헤더를 붙일 수 없어 토큰을 아는 프로그램만 들어온다.
      if (!sameSecret(req.headers.authorization ?? "", `Bearer ${remote.connectorToken}`)) return void reject();
      sockets.handleUpgrade(req, socket, head, (ws) => relay.attach(ws));
    } else reject();
  });
  sockets.on("connection", (socket) => {
    clients.add(socket);
    socket.on("close", () => clients.delete(socket));
    const receive = async (data: Buffer) => {
      try {
        await handle(socket, JSON.parse(data.toString("utf8")) as ClientMessage);
      } catch (error) {
        send(socket, { type: "error", text: (error as Error).message });
      }
    };
    // binaryType이 기본값(nodebuffer)이라 항상 Buffer다.
    socket.on("message", (data) => void receive(data as Buffer));
    send(socket, state());
  });

  return {
    origin,
    port: (server.address() as AddressInfo).port,
    async close() {
      running?.abort.abort();
      await agents.dispose();
      for (const socket of clients) socket.terminate();
      sockets.close();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}
