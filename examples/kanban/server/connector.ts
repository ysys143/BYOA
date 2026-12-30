import { homedir } from "node:os";
import { join } from "node:path";
import { agyAgent } from "../agent/runtime/src/agents/agy";
import { authProviders } from "../agent/runtime/src/agents/auth";
import { claudeAgent } from "../agent/runtime/src/agents/claude";
import { codexAgent } from "../agent/runtime/src/agents/codex";
import { installed, type AgentFactories } from "../agent/runtime/src/host";
import { startConnector } from "../agent/runtime/src/remote/connector";
import { AGENTS } from "../agent/runtime/src/types";
import { closeOnExit } from "../agent/runtime/src/lifecycle";
import { kanbanApp } from "./kanban";

const relayUrl = process.env.AGENT_CHAT_RELAY_URL;
const token = process.env.AGENT_CHAT_CONNECTOR_TOKEN;
if (!relayUrl || !token) throw new Error("AGENT_CHAT_RELAY_URL과 AGENT_CHAT_CONNECTOR_TOKEN을 지정하세요.");

// agy는 작업 폴더 밖의 파일을 승인 없이 읽는다. 원격 서버의 지시를 받는 구성에서는 직접 켜야만 쓴다.
const wanted = (process.env.AGENT_CHAT_AGENTS ?? "claude,codex").split(",").map((a) => a.trim());
const all: Required<AgentFactories> = { claude: claudeAgent, codex: codexAgent, agy: agyAgent };
const agents = installed(Object.fromEntries(AGENTS.filter((a) => wanted.includes(a)).map((a) => [a, all[a]])));
if (wanted.includes("agy")) console.warn("주의: agy는 이 PC의 파일을 읽을 수 있습니다. 원격 서버를 신뢰할 때만 켜세요.");

const cwd = join(homedir(), ".byoa-kanban", "connector-cwd");
const remoteLogin = process.env.AGENT_CHAT_REMOTE_LOGIN === "1";
if (remoteLogin) console.warn("주의: 원격 화면에서 이 PC의 CLI 로그인을 시작할 수 있습니다. 원격 서버를 신뢰할 때만 켜세요.");
const connector = await startConnector({ relayUrl, token, cwd, agents, spec: kanbanApp(null).adapter, auth: authProviders(cwd), remoteLogin });
closeOnExit(() => connector.close());
