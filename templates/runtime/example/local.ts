// 로컬 서버 진입점. 데스크톱 셸은 AGENT_CHAT_READY 줄을 읽고 창을 연다.
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { authProviders } from "../src/agents/auth";
import { agyAgent } from "../src/agents/agy";
import { claudeAgent } from "../src/agents/claude";
import { codexAgent } from "../src/agents/codex";
import { startApp } from "../src/app";
import { installed, localHost } from "../src/host";
import { closeOnExit, savePort, savedPort } from "../src/lifecycle";
import { notesApp } from "./notes";

const { adapter } = notesApp();
const dataDir = join(homedir(), `.agent-chat-${adapter.serverName}`);
const cwd = join(dataDir, "agent-cwd");
const portFile = join(dataDir, "port");
const app = await startApp({
  adapter,
  webDir: process.env.AGENT_CHAT_WEB_DIR ?? resolve("web"),
  port: Number(process.env.AGENT_CHAT_PORT ?? 0) || (await savedPort(portFile)),
  host: (runTool, onChange) =>
    localHost(cwd, installed({ claude: claudeAgent, codex: codexAgent, agy: agyAgent }), adapter, runTool, { providers: authProviders(cwd), onChange }),
});
savePort(portFile, app.port);
console.log(`AGENT_CHAT_READY ${app.origin}`);
closeOnExit(() => app.close());
