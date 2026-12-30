import { z } from "zod";
import type { ModelOption } from "../types";
import { RpcProcess, findBinary, subscriptionEnv, type Agent, type AgentOptions, type Turn } from "./common";

const sessionUpdate = z.object({
  update: z.object({ sessionUpdate: z.string(), content: z.unknown().optional() }),
});
const textContent = z.object({ type: z.literal("text"), text: z.string() });
const permission = z.object({
  toolCall: z.looseObject({ title: z.string().nullish() }).optional(),
  options: z.array(z.object({ optionId: z.string(), kind: z.string() })),
});
const choice = z.object({ value: z.string(), name: z.string() });
const created = z.object({
  sessionId: z.string(),
  configOptions: z
    .array(
      z.object({
        id: z.string(),
        category: z.string().nullish(),
        options: z.array(z.union([choice, z.object({ options: z.array(choice) })])).optional(),
      }),
    )
    .nullish(),
  models: z.object({ availableModels: z.array(z.object({ modelId: z.string(), name: z.string() })) }).nullish(),
});
const prompted = z.object({ stopReason: z.string() });

/** `agy acp`에 ACP로 연결한다. */
export function agyAgent({ mcpUrl, token, cwd, serverName, toolNames, instructions }: AgentOptions): Agent {
  let rpc: RpcProcess | null = null;
  let session: { id: string; models: ModelOption[]; modelConfigId: string | null; model: string | null; primed: boolean } | null = null;
  let turn: Turn | null = null;

  async function connect() {
    if (rpc && !rpc.exited && session) return { server: rpc, session };
    rpc?.kill();
    session = null;
    const next = new RpcProcess(findBinary("agy"), ["acp"], cwd, subscriptionEnv());
    next.onNotification = (method, params) => {
      const parsed = sessionUpdate.safeParse(params);
      if (method !== "session/update" || !turn || !parsed.success) return;
      const { update } = parsed.data;
      const content = textContent.safeParse(update.content);
      if (update.sessionUpdate === "agent_message_chunk" && content.success) turn.onDelta(content.data.text);
    };
    next.onRequest = (method, params) => {
      if (method !== "session/request_permission") throw new Error(`허용하지 않는 요청: ${method}`);
      const { toolCall, options } = permission.parse(params);
      const call = JSON.stringify(toolCall ?? {});
      const ours = call.includes(serverName) && toolNames.some((n) => call.includes(n));
      const option = options.find((o) => o.kind === (ours ? "allow_once" : "reject_once"));
      if (!ours) turn?.onNotice(`허용하지 않은 도구 요청을 거절했습니다: ${toolCall?.title ?? "이름 없음"}`);
      return { outcome: option ? { outcome: "selected", optionId: option.optionId } : { outcome: "cancelled" } };
    };
    try {
      await next.request("initialize", {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      });
      const opened = created.parse(
        await next.request("session/new", {
          cwd,
          mcpServers: [{ type: "http", name: serverName, url: mcpUrl, headers: [{ name: "Authorization", value: `Bearer ${token}` }] }],
        }),
      );
      const config = opened.configOptions?.find((o) => o.category === "model" || o.id === "model");
      const models: ModelOption[] = config?.options
        ? config.options.flatMap((o) => ("options" in o ? o.options : [o])).map((o) => ({ id: o.value, title: o.name }))
        : (opened.models?.availableModels ?? []).map((m) => ({ id: m.modelId, title: m.name }));
      session = { id: opened.sessionId, models, modelConfigId: config?.id ?? null, model: null, primed: false };
    } catch (error) {
      next.kill();
      const message = (error as Error).message;
      throw new Error(/auth/i.test(message) ? "agy 로그인이 필요합니다. 터미널에서 `agy`를 실행해 로그인하세요." : message);
    }
    rpc = next;
    return { server: next, session };
  }

  return {
    async send(current: Turn) {
      const { server, session } = await connect();
      if (current.model && current.model !== session.model) {
        if (session.modelConfigId) {
          await server.request("session/set_config_option", { sessionId: session.id, configId: session.modelConfigId, value: current.model });
        } else {
          await server.request("session/set_model", { sessionId: session.id, modelId: current.model });
        }
        session.model = current.model;
      }
      if (current.signal.aborted) return;
      const cancel = () => server.notify("session/cancel", { sessionId: session.id });
      current.signal.addEventListener("abort", cancel, { once: true });
      turn = current;
      try {
        // ACP에는 시스템 지침 자리가 없어 세션의 첫 메시지 앞에 붙인다.
        const text = session.primed ? current.text : `${instructions}\n\n${current.text}`;
        const { stopReason } = prompted.parse(await server.request("session/prompt", { sessionId: session.id, prompt: [{ type: "text", text }] }));
        session.primed = true;
        if (stopReason === "refusal") throw new Error("agy가 요청을 거절했습니다.");
      } finally {
        turn = null;
        current.signal.removeEventListener("abort", cancel);
      }
    },
    async models() {
      return (await connect()).session.models;
    },
    reset() {
      rpc?.kill();
      session = null;
    },
    dispose: () => rpc?.kill(),
  };
}
