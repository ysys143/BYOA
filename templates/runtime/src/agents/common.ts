import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { accessSync, appendFileSync, constants, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { createInterface } from "node:readline";
import { z } from "zod";
import type { AgentId, ModelOption } from "../types";

export interface AgentOptions {
  mcpUrl: string;
  token: string;
  /** 작업자를 실행하는 빈 작업 폴더 */
  cwd: string;
  /** MCP 서버 이름과 그 서버의 도구 이름 */
  serverName: string;
  toolNames: string[];
  instructions: string;
}

export interface Turn {
  text: string;
  model: string | null;
  signal: AbortSignal;
  onDelta: (text: string) => void;
  onNotice: (text: string) => void;
}

export interface Agent {
  send: (turn: Turn) => Promise<void>;
  models: () => Promise<ModelOption[]>;
  /** 새 대화를 시작한다. */
  reset: () => void;
  dispose: () => void;
}

/** 런타임이 보낸 원문을 남긴다. example/audit.ts가 남은 도구를 확인할 때만 켠다. 계정 정보가 섞일 수 있다. */
export function trace(line: string) {
  if (process.env.AGENT_CHAT_TRACE) appendFileSync(process.env.AGENT_CHAT_TRACE, `${line}\n`, { mode: 0o600 });
}

/** API 키 과금으로 넘어가지 않도록 자식 프로세스 환경에서 키와 엔드포인트를 뺀다. */
export function subscriptionEnv(extra: Record<string, string> = {}): Record<string, string> {
  const blocked = /^(ANTHROPIC_|OPENAI_|GEMINI_API_KEY|GOOGLE_API_KEY|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_AGENT_|AGENT_CHAT_CONNECTOR_TOKEN$|AGENT_CHAT_ACCESS_KEY$)/;
  const env = Object.fromEntries(
    Object.entries(process.env).filter((e): e is [string, string] => e[1] !== undefined && !blocked.test(e[0])),
  );
  return { ...env, PATH: searchPath().join(delimiter), ...extra };
}

/** GUI로 실행하면 로그인 셸의 PATH를 받지 못하므로 흔한 설치 위치를 더한다. */
function searchPath(): string[] {
  const home = homedir();
  const nvm = join(home, ".nvm/versions/node");
  let versions: string[] = [];
  try {
    versions = readdirSync(nvm).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  } catch {
    // nvm을 쓰지 않는 환경이다.
  }
  return [
    ...(process.env.PATH ?? "").split(delimiter),
    join(home, ".local/bin"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    ...versions.map((v) => join(nvm, v, "bin")),
  ].filter(Boolean);
}

export function findBinary(agent: AgentId): string {
  const override = process.env[`AGENT_CHAT_${agent.toUpperCase()}_BIN`];
  for (const path of override ? [override] : searchPath().map((dir) => join(dir, agent))) {
    try {
      accessSync(path, constants.X_OK);
      return path;
    } catch {
      // 다음 후보를 본다.
    }
  }
  throw new Error(`${agent} 실행 파일을 찾지 못했습니다. 설치와 PATH를 확인하세요.`);
}

const message = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string().optional(),
  params: z.unknown().optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string().optional() }).nullish(),
});

interface Waiter {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

/** 줄 단위 JSON-RPC를 쓰는 자식 프로세스. 받은 값은 호출자가 검증한다. */
export class RpcProcess {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly pending = new Map<number, Waiter>();
  private nextId = 1;
  exited = false;
  private killed = false;
  onNotification: (method: string, params: unknown) => void = () => {
    // 알림이 필요 없는 호출자는 그대로 둔다.
  };
  onRequest: (method: string, params: unknown) => unknown = () => {
    throw new Error("지원하지 않는 요청");
  };
  onExit: (error: Error) => void = () => {
    // 대기 중인 요청은 pending에서 따로 거절한다.
  };

  constructor(command: string, args: string[], cwd: string, env: Record<string, string>) {
    this.child = spawn(command, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"], detached: process.platform !== "win32" });
    let stderr = "";
    this.child.stderr.on("data", (d: Buffer) => (stderr = (stderr + d.toString()).slice(-2000)));
    this.child.stdin.on("error", () => {
      // 종료된 프로세스에 쓴 경우다. exit 처리에서 알린다.
    });
    const fail = (reason: string) => {
      if (this.exited) return;
      this.exited = true;
      const error = new Error(`${reason}${stderr ? `\n${stderr.trim()}` : ""}`);
      for (const p of this.pending.values()) p.reject(error);
      this.pending.clear();
      this.onExit(error);
    };
    this.child.on("error", (e) => fail(e.message));
    this.child.on("exit", (code) => fail(`프로세스가 종료되었습니다(코드 ${code ?? "없음"}).`));
    createInterface({ input: this.child.stdout }).on("line", (line) => void this.receive(line));
  }

  private async receive(line: string) {
    trace(line);
    let received: z.infer<typeof message>;
    try {
      received = message.parse(JSON.parse(line));
    } catch {
      return; // 프로토콜이 아닌 출력
    }
    const { id, method, params } = received;
    if (method === undefined) {
      if (typeof id !== "number") return;
      const waiter = this.pending.get(id);
      if (!waiter) return;
      this.pending.delete(id);
      if (received.error) waiter.reject(new Error(received.error.message ?? "요청 실패"));
      else waiter.resolve(received.result);
    } else if (id === undefined) {
      this.onNotification(method, params);
    } else {
      try {
        this.write({ id, result: await this.onRequest(method, params) });
      } catch (error) {
        this.write({ id, error: { code: -32601, message: (error as Error).message } });
      }
    }
  }

  private write(body: object) {
    if (!this.exited) this.child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...body })}\n`);
  }

  request(method: string, params: object): Promise<unknown> {
    if (this.exited) return Promise.reject(new Error("프로세스가 종료되었습니다."));
    const id = this.nextId++;
    this.write({ id, method, params });
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  notify(method: string, params?: object) {
    this.write({ method, params });
  }

  /** npm으로 설치한 codex는 래퍼가 본체를 자식으로 띄운다. 래퍼만 끄면 본체가 남아 그룹째 보낸다. */
  private signal(name: NodeJS.Signals) {
    const { pid } = this.child;
    if (pid === undefined) return;
    try {
      if (process.platform === "win32") this.child.kill(name);
      else process.kill(-pid, name);
    } catch {
      // 이미 끝난 프로세스다.
    }
  }

  /** codex app-server는 턴이 도는 중에 SIGTERM을 받으면 십수 초 더 산다. 우리가 끝나거나 2초가 지나면 강제로 끈다. */
  kill() {
    if (this.killed) return;
    this.killed = true;
    const force = () => this.signal("SIGKILL");
    process.once("exit", force);
    // 래퍼가 먼저 끝나도 본체가 남을 수 있어, 자식이 끝났는지와 관계없이 그룹에 보낸다.
    setTimeout(() => {
      process.off("exit", force);
      force();
    }, 2000).unref();
    this.signal("SIGTERM");
  }
}
