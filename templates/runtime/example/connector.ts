// PC 연결기 진입점. agy는 PC의 파일을 읽을 수 있어 원격 구성에서는 직접 켜야 한다.
import { homedir } from "node:os";
import { join } from "node:path";
import { authProviders } from "../src/agents/auth";
import { agyAgent } from "../src/agents/agy";
import { claudeAgent } from "../src/agents/claude";
import { codexAgent } from "../src/agents/codex";
import { installed, type AgentFactories } from "../src/host";
import { closeOnExit } from "../src/lifecycle";
import { startConnector } from "../src/remote/connector";
import { notesApp } from "./notes";

const { AGENT_CHAT_RELAY_URL: relayUrl, AGENT_CHAT_CONNECTOR_TOKEN: token } = process.env;
if (!relayUrl || !token) throw new Error("AGENT_CHAT_RELAY_URL과 AGENT_CHAT_CONNECTOR_TOKEN을 지정하세요.");
const all: Required<AgentFactories> = { claude: claudeAgent, codex: codexAgent, agy: agyAgent };
const wanted = (process.env.AGENT_CHAT_AGENTS ?? "claude,codex").split(",");
const agents = installed(Object.fromEntries(Object.entries(all).filter(([id]) => wanted.includes(id))));
const cwd = join(homedir(), ".agent-chat-connector");
const connector = await startConnector({
  relayUrl,
  token,
  cwd,
  agents,
  spec: notesApp().adapter,
  auth: authProviders(cwd),
  remoteLogin: process.env.AGENT_CHAT_REMOTE_LOGIN === "1",
});
closeOnExit(() => connector.close());
