import WebSocket from "ws";
import type { Account, AgentId } from "../types";
import type { AuthProviders } from "../accounts";
import { localHost, type AgentFactories } from "../host";
import type { ToolRunner, ToolSpec } from "../mcp";
import { MAX_MESSAGE, PING_MS, toConnector, type ToRelay } from "./protocol";

export interface ConnectorOptions {
  relayUrl: string;
  token: string;
  cwd: string;
  agents: AgentFactories;
  /** 원격 서버와 같은 도구 정의. 도구는 원격에서 실행하고 여기서는 이름과 설명만 쓴다. */
  spec: ToolSpec;
  auth?: AuthProviders;
  /** 원격 화면에서 시작한 로그인을 받는다. */
  remoteLogin?: boolean;
  log?: (text: string) => void;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const MAX_RETRY_MS = 30_000;

/** PC에서 원격 서버로 나가는 터널. 들어오는 포트를 열지 않는다. */
export async function startConnector({ relayUrl, token, cwd, agents, spec, auth = {}, remoteLogin = false, log = console.log }: ConnectorOptions) {
  const url = new URL("/connector", relayUrl);
  if (url.protocol !== "https:" && !LOOPBACK.has(url.hostname)) throw new Error("원격 주소는 https만 허용합니다.");
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";

  let socket: WebSocket | null = null;
  let turn: { id: string; abort: AbortController } | null = null;
  let closed = false;
  let retry = 1000;
  let timer: NodeJS.Timeout | undefined;
  const calls = new Map<string, (result: { text: string; isError: boolean }) => void>();
  let nextCall = 1;

  const post = (message: ToRelay) => {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  };

  // 계정의 이메일 주소는 원격 서버로 보내지 않는다.
  const shared = (accounts: Partial<Record<AgentId, Account>>) =>
    Object.fromEntries(Object.entries(accounts).map(([id, a]) => [id, { ...a, label: null }]));
  const sendAccounts = () => post({ type: "accounts", accounts: shared(host.accounts()) });

  const runTool: ToolRunner = (name, args) => {
    if (!turn || socket?.readyState !== WebSocket.OPEN) return Promise.resolve({ text: "원격 서버에 연결되어 있지 않습니다.", isError: true });
    const id = String(nextCall++);
    post({ type: "tool.call", id, turn: turn.id, name, args });
    return new Promise((resolve) => calls.set(id, resolve));
  };
  const host = await localHost(cwd, agents, spec, runTool, { providers: auth, onChange: () => sendAccounts() });

  function abandon() {
    turn?.abort.abort();
    for (const resolve of calls.values()) resolve({ text: "연결이 끊겼습니다.", isError: true });
    calls.clear();
  }

  async function handle(data: string) {
    const message = toConnector.parse(JSON.parse(data));
    switch (message.type) {
      case "turn": {
        const { id } = message;
        if (turn) {
          post({ type: "done", id, error: "이전 요청이 아직 실행 중입니다." });
          return;
        }
        const current = { id, abort: new AbortController() };
        turn = current;
        log(`${message.agent} 요청 시작`);
        let error: string | null = null;
        try {
          await host.send(message.agent, {
            text: message.text,
            model: message.model,
            signal: current.abort.signal,
            onDelta: (text) => post({ type: "delta", id, text }),
            onNotice: (text) => post({ type: "notice", id, text }),
          });
        } catch (failure) {
          error = (failure as Error).message;
        }
        turn = null;
        log(`${message.agent} 요청 끝${error ? `: ${error}` : ""}`);
        post({ type: "done", id, error });
        return;
      }
      case "abort":
        if (turn?.id === message.id) turn.abort.abort();
        return;
      case "models":
        try {
          post({ type: "models.result", id: message.id, models: await host.models(message.agent), error: null });
          return;
        } catch (failure) {
          post({ type: "models.result", id: message.id, models: [], error: (failure as Error).message });
          return;
        }
      case "account":
        if (message.action !== "check" && !remoteLogin) {
          log(`원격 로그인 요청을 거절했습니다(${message.agent}).`);
          return;
        }
        await host.account(message.agent, message.action, message.code);
        return;
      case "reset":
        host.reset();
        return;
      case "tool.result":
        calls.get(message.id)?.({ text: message.text, isError: message.isError });
        calls.delete(message.id);
        return;
    }
  }

  function connect() {
    const next = new WebSocket(url, { headers: { Authorization: `Bearer ${token}` }, maxPayload: MAX_MESSAGE });
    socket = next;
    let alive = true;
    let ping: NodeJS.Timeout | undefined;
    next.on("open", () => {
      retry = 1000;
      log(`연결됨: ${url.host} (작업자: ${host.available().join(", ")})`);
      post({ type: "hello", agents: host.available(), signIn: remoteLogin });
      sendAccounts();
      ping = setInterval(() => {
        if (!alive) {
          next.terminate();
          return;
        }
        alive = false;
        next.ping();
      }, PING_MS);
    });
    next.on("pong", () => (alive = true));
    next.on("message", (data) => {
      void handle((data as Buffer).toString("utf8")).catch((error: unknown) => log(`메시지를 처리하지 못했습니다: ${(error as Error).message}`));
    });
    next.on("error", (error) => log(`연결 오류: ${error.message}`));
    next.on("close", () => {
      clearInterval(ping);
      abandon();
      if (closed) return;
      timer = setTimeout(connect, retry);
      retry = Math.min(retry * 2, MAX_RETRY_MS);
    });
  }
  connect();

  return {
    async close() {
      closed = true;
      clearTimeout(timer);
      abandon();
      socket?.terminate();
      await host.dispose();
    },
  };
}

