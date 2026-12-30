import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import type { Account, AccountAccess, AccountAction, AgentId, ModelOption } from "./types";
import { accountManager, type AuthProviders } from "./accounts";
import { findBinary, type Agent, type AgentOptions, type Turn } from "./agents/common";
import { serveMcp, type ToolRunner, type ToolSpec } from "./mcp";

/** 서버가 작업자를 쓰는 창구. 같은 PC에서 실행하거나 터널 너머의 연결기에 맡긴다. */
export interface AgentHost {
  available: () => AgentId[];
  send: (agent: AgentId, turn: Turn) => Promise<void>;
  models: (agent: AgentId) => Promise<ModelOption[]>;
  reset: () => void;
  accounts: () => Partial<Record<AgentId, Account>>;
  access: () => AccountAccess;
  account: (agent: AgentId, action: AccountAction, code?: string) => Promise<void>;
  dispose: () => Promise<void>;
}

export type AgentFactories = Partial<Record<AgentId, (options: AgentOptions) => Agent>>;

/** 이 PC에 설치된 런타임만 남긴다. 나머지는 화면에서 꺼진다. */
export const installed = (factories: AgentFactories): AgentFactories =>
  Object.fromEntries(
    Object.entries(factories).filter(([id]) => {
      try {
        return !!findBinary(id as AgentId);
      } catch {
        return false;
      }
    }),
  );

/** 이 PC에서 CLI를 실행한다. 앱 도구는 루프백 MCP 서버로 제공한다. */
export async function localHost(
  cwd: string,
  factories: AgentFactories,
  spec: ToolSpec,
  runTool: ToolRunner,
  auth: { providers: AuthProviders; onChange: () => void } | null = null,
): Promise<AgentHost> {
  mkdirSync(cwd, { recursive: true });
  const token = randomBytes(32).toString("hex");
  const mcp = await serveMcp(spec, token, runTool);
  const { serverName, instructions } = spec;
  const options: AgentOptions = { mcpUrl: mcp.url, token, cwd, serverName, instructions, toolNames: spec.tools.map((t) => t.name) };
  const agents = new Map(Object.entries(factories).map(([id, create]) => [id as AgentId, create(options)]));
  const get = (id: AgentId) => {
    const agent = agents.get(id);
    if (!agent) throw new Error(`사용할 수 없는 작업자입니다: ${id}`);
    return agent;
  };
  // 계정이 바뀌면 이전 계정으로 연 프로세스와 대화를 버린다.
  const manager = accountManager(auth?.providers ?? {}, auth?.onChange ?? (() => undefined), (id) => {
    const create = factories[id];
    if (!create) return;
    agents.get(id)?.dispose();
    agents.set(id, create(options));
  });
  return {
    accounts: manager.list,
    access: () => "full",
    account: (id, action, code) => (agents.has(id) ? manager.run(id, action, code) : Promise.resolve()),
    available: () => [...agents.keys()],
    send: (id, turn) => get(id).send(turn),
    models: (id) => get(id).models(),
    reset: () => {
      for (const agent of agents.values()) agent.reset();
    },
    dispose: async () => {
      manager.dispose();
      for (const agent of agents.values()) agent.dispose();
      await mcp.close();
    },
  };
}
