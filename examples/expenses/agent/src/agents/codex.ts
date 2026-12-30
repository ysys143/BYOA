import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import type { ModelOption } from "../types";
import { RpcProcess, findBinary, subscriptionEnv, type Agent, type AgentOptions, type Turn } from "./common";

const servers = z.array(z.object({ name: z.string(), enabled: z.boolean(), transport: z.object({ type: z.string() }) }));
const elicitation = z.object({ serverName: z.string() });
const notification = z.object({
  threadId: z.string().optional(),
  delta: z.string().optional(),
  item: z.object({ type: z.string() }).optional(),
  turn: z.object({ status: z.string(), error: z.object({ message: z.string() }).nullish() }).optional(),
});
const account = z.object({ account: z.object({ type: z.string() }).nullish() });
const thread = z.object({ thread: z.object({ id: z.string() }) });
const startedTurn = z.object({ turn: z.object({ id: z.string() }) });
const modelList = z.object({ data: z.array(z.object({ model: z.string(), displayName: z.string(), hidden: z.boolean().optional() })) });

/** 셸은 environments: []로 막는다. 이 설정은 메일·드라이브 같은 앱 연결, 플러그인, 웹, 화면 조작 도구를 뺀다. */
export const LOCKDOWN = [
  "features.apps=false",
  "features.plugins=false",
  "features.remote_plugin=false",
  "features.browser_use=false",
  "features.browser_use_external=false",
  "features.computer_use=false",
  "features.image_generation=false",
  "features.multi_agent=false",
  "features.memories=false",
  "features.hooks=false",
  'web_search="disabled"',
];

/** codex app-server에 연결한다. 사용자의 다른 MCP 서버는 이 프로세스에서만 끈다. */
export function codexAgent({ mcpUrl, token, cwd, serverName: ownServer, instructions }: AgentOptions): Agent {
  let rpc: RpcProcess | null = null;
  let threadId = "";
  let active: { turn: Turn; turnId: string; done: (error?: Error) => void } | null = null;

  async function disableOthers(bin: string): Promise<string[]> {
    const { stdout } = await promisify(execFile)(bin, ["mcp", "list", "--json"], { env: subscriptionEnv(), cwd });
    // 플러그인이 등록한 서버는 설정에 항목이 없어, 전송 방식을 함께 주지 않으면 설정 오류가 된다.
    return servers
      .parse(JSON.parse(stdout))
      .filter((s) => s.enabled && s.name !== ownServer)
      .flatMap((s) => [
        s.transport.type === "stdio" ? `mcp_servers.${s.name}.command="true"` : `mcp_servers.${s.name}.url="http://127.0.0.1:9"`,
        `mcp_servers.${s.name}.enabled=false`,
      ]);
  }

  async function connect(): Promise<RpcProcess> {
    if (rpc && !rpc.exited) return rpc;
    threadId = "";
    const bin = findBinary("codex");
    const config = [
      `mcp_servers.${ownServer}.url=${JSON.stringify(mcpUrl)}`,
      `mcp_servers.${ownServer}.bearer_token_env_var="AGENT_CHAT_MCP_TOKEN"`,
      `mcp_servers.${ownServer}.tool_timeout_sec=600`,
      ...LOCKDOWN,
      ...(await disableOthers(bin)),
    ];
    const next = new RpcProcess(bin, ["app-server", ...config.flatMap((c) => ["-c", c])], cwd, subscriptionEnv({ AGENT_CHAT_MCP_TOKEN: token }));
    next.onExit = (error) => active?.done(error);
    next.onRequest = (method, params) => {
      if (method === "mcpServer/elicitation/request") {
        // 삭제 같은 위험한 명령의 승인은 앱이 도구 안에서 따로 받는다.
        return { action: elicitation.parse(params).serverName === ownServer ? "accept" : "decline", content: {} };
      }
      throw new Error(`허용하지 않는 요청: ${method}`);
    };
    next.onNotification = (method, params) => {
      const parsed = notification.safeParse(params);
      if (!active || !parsed.success || parsed.data.threadId !== threadId) return;
      const { delta, item, turn } = parsed.data;
      if (method === "item/agentMessage/delta" && delta) active.turn.onDelta(delta);
      else if (method === "item/started" && item?.type === "agentMessage") active.turn.onDelta("\n\n");
      else if (method === "turn/completed" && turn) {
        active.done(turn.status === "failed" ? new Error(turn.error?.message ?? "Codex 실행 실패") : undefined);
      }
    };
    try {
      await next.request("initialize", { clientInfo: { name: "agent-chat", version: "0.1.0" }, capabilities: { experimentalApi: true } });
      next.notify("initialized");
      const read = account.parse(await next.request("account/read", { refreshToken: false }));
      if (read.account?.type !== "chatgpt") throw new Error("ChatGPT 구독 로그인이 확인되지 않았습니다. `codex login`을 실행하세요.");
    } catch (error) {
      next.kill();
      throw error;
    }
    return (rpc = next);
  }

  return {
    async send(turn: Turn) {
      const server = await connect();
      if (!threadId) {
        const started = await server.request("thread/start", {
          cwd,
          ephemeral: true,
          environments: [],
          sandbox: "read-only",
          approvalPolicy: "on-request",
          developerInstructions: instructions,
        });
        threadId = thread.parse(started).thread.id;
      }
      if (turn.signal.aborted) return;
      let onAbort: (() => void) | undefined;
      await new Promise<void>((resolve, reject) => {
        const current = {
          turn,
          turnId: "",
          done(error?: Error) {
            active = null;
            if (error) reject(error);
            else resolve();
          },
        };
        active = current;
        onAbort = () => {
          if (!current.turnId) return;
          void server.request("turn/interrupt", { threadId, turnId: current.turnId }).catch(() => {
            // 이미 끝난 턴이면 중단할 것이 없다.
          });
        };
        turn.signal.addEventListener("abort", onAbort, { once: true });
        server
          .request("turn/start", {
            threadId,
            input: [{ type: "text", text: turn.text, text_elements: [] }],
            ...(turn.model && { model: turn.model }),
          })
          .then((response) => {
            current.turnId = startedTurn.parse(response).turn.id;
            if (turn.signal.aborted) onAbort?.();
          })
          .catch((error: unknown) => current.done(error instanceof Error ? error : new Error(String(error))));
      }).finally(() => {
        if (onAbort) turn.signal.removeEventListener("abort", onAbort);
      });
    },
    async models(): Promise<ModelOption[]> {
      const { data } = modelList.parse(await (await connect()).request("model/list", {}));
      // 프록시가 끼워 넣은 "공급자/모델" 항목은 ChatGPT 구독 밖으로 과금될 수 있어 뺀다.
      return data.filter((m) => !m.hidden && !m.model.includes("/")).map((m) => ({ id: m.model, title: m.displayName }));
    },
    reset: () => void (threadId = ""),
    dispose: () => rpc?.kill(),
  };
}
