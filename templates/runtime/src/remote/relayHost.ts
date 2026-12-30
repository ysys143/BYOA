import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import type { Account, AgentId, ModelOption } from "../types";
import type { Turn } from "../agents/common";
import type { AgentHost } from "../host";
import type { ToolRunner } from "../mcp";
import { PING_MS, toRelay, type ToConnector } from "./protocol";

const OFFLINE = "PC의 연결기가 연결되어 있지 않습니다.";
const ABORT_WAIT_MS = 10_000;
const MODELS_WAIT_MS = 60_000;

interface Pending<T> {
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

/** 터널로 들어온 연결기 하나를 작업자 창구로 쓴다. */
export function relayHost(runTool: ToolRunner, onChange: () => void) {
  let socket: WebSocket | null = null;
  let agents: AgentId[] = [];
  let accounts: Partial<Record<AgentId, Account>> = {};
  let signIn = false;
  let current: (Pending<undefined> & { id: string; turn: Turn }) | null = null;
  const lookups = new Map<string, Pending<ModelOption[]>>();

  const post = (message: ToConnector) => {
    if (!socket) throw new Error(OFFLINE);
    socket.send(JSON.stringify(message));
  };

  function drop(closed: WebSocket) {
    if (socket !== closed) return;
    socket = null;
    agents = [];
    accounts = {};
    signIn = false;
    current?.reject(new Error("PC의 연결이 끊겼습니다."));
    for (const lookup of lookups.values()) lookup.reject(new Error(OFFLINE));
    lookups.clear();
    onChange();
  }

  async function receive(from: WebSocket, data: string) {
    if (from !== socket) return;
    const message = toRelay.parse(JSON.parse(data));
    switch (message.type) {
      case "hello":
        agents = message.agents;
        signIn = message.signIn;
        onChange();
        break;
      case "accounts":
        accounts = message.accounts;
        onChange();
        break;
      case "delta":
        if (current?.id === message.id) current.turn.onDelta(message.text);
        break;
      case "notice":
        if (current?.id === message.id) current.turn.onNotice(message.text);
        break;
      case "done":
        if (current?.id !== message.id) break;
        if (message.error === null) current.resolve(undefined);
        else current.reject(new Error(message.error));
        break;
      case "models.result": {
        const lookup = lookups.get(message.id);
        lookups.delete(message.id);
        if (message.error === null) lookup?.resolve(message.models);
        else lookup?.reject(new Error(message.error));
        break;
      }
      case "tool.call": {
        // 진행 중인 턴의 호출만 실행한다. 연결기가 임의의 시점에 앱을 바꾸지 못한다.
        const result =
          current?.id === message.turn ? await runTool(message.name, message.args) : { text: "진행 중인 요청이 없습니다.", isError: true };
        if (from === socket) post({ type: "tool.result", id: message.id, ...result });
        break;
      }
    }
  }

  const host: AgentHost = {
    available: () => agents,
    send(agent, turn) {
      if (!agents.includes(agent)) return Promise.reject(new Error(socket ? `연결기에서 ${agent}를 켜지 않았습니다.` : OFFLINE));
      const id = randomUUID();
      return new Promise<undefined>((resolve, reject) => {
        let timer: NodeJS.Timeout | undefined;
        const abort = () => {
          if (socket) post({ type: "abort", id });
          timer = setTimeout(() => current?.reject(new Error("중지했습니다.")), ABORT_WAIT_MS);
        };
        const settle = () => {
          clearTimeout(timer);
          turn.signal.removeEventListener("abort", abort);
          current = null;
        };
        current = {
          id,
          turn,
          resolve: () => {
            settle();
            resolve(undefined);
          },
          reject: (error) => {
            settle();
            reject(error);
          },
        };
        turn.signal.addEventListener("abort", abort, { once: true });
        post({ type: "turn", id, agent, model: turn.model, text: turn.text });
      });
    },
    models(agent) {
      const id = randomUUID();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => lookups.get(id)?.reject(new Error("모델 목록을 받지 못했습니다.")), MODELS_WAIT_MS);
        lookups.set(id, {
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
          reject: (error) => {
            clearTimeout(timer);
            lookups.delete(id);
            reject(error);
          },
        });
        post({ type: "models", id, agent });
      });
    },
    reset() {
      if (socket) post({ type: "reset" });
    },
    accounts: () => accounts,
    access: () => (signIn ? "signin" : "view"),
    account(agent, action, code) {
      if (action === "logout") return Promise.reject(new Error("로그아웃은 PC에서 하세요."));
      if (action !== "check" && !signIn) return Promise.reject(new Error("PC의 연결기가 원격 로그인을 허용하지 않습니다."));
      if (socket) post({ type: "account", agent, action, ...(code !== undefined && { code }) });
      return Promise.resolve();
    },
    dispose() {
      socket?.terminate();
      return Promise.resolve();
    },
  };

  return {
    host,
    /** 토큰 검사를 통과한 연결만 넘겨받는다. 새 연결이 이전 연결을 대신한다. */
    attach(next: WebSocket) {
      const previous = socket;
      if (previous) {
        drop(previous);
        previous.terminate();
      }
      socket = next;
      let alive = true;
      const ping = setInterval(() => {
        if (!alive) {
          next.terminate();
          return;
        }
        alive = false;
        next.ping();
      }, PING_MS);
      next.on("pong", () => (alive = true));
      next.on("message", (data) => {
        void receive(next, (data as Buffer).toString("utf8")).catch((error: unknown) => {
          console.error("연결기 메시지를 처리하지 못했습니다.", error);
          next.close(1008);
        });
      });
      next.on("close", () => {
        clearInterval(ping);
        drop(next);
      });
    },
  };
}
