import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { agyAgent } from "../agent/runtime/src/agents/agy";
import { authProviders } from "../agent/runtime/src/agents/auth";
import { claudeAgent } from "../agent/runtime/src/agents/claude";
import { codexAgent } from "../agent/runtime/src/agents/codex";
import { startApp } from "../agent/runtime/src/app";
import { installed, localHost } from "../agent/runtime/src/host";
import { closeOnExit, savePort, savedPort } from "../agent/runtime/src/lifecycle";
import { kanbanApp } from "./kanban";

const dataDir = process.env.AGENT_CHAT_DATA_DIR ?? join(homedir(), ".byoa-kanban");
const cwd = join(dataDir, "agent-cwd");
const portFile = join(dataDir, "port");
const { adapter } = kanbanApp(join(dataDir, "board.json"));
const app = await startApp({
  adapter,
  webDir: process.env.AGENT_CHAT_WEB_DIR ?? resolve("dist/web"),
  // 데스크톱 셸은 0을 넘긴다. 그때는 지난번 포트를 다시 쓴다.
  port: Number(process.env.AGENT_CHAT_PORT ?? 18740) || (await savedPort(portFile)),
  host: (runTool, onChange) =>
    localHost(cwd, installed({ claude: claudeAgent, codex: codexAgent, agy: agyAgent }), adapter, runTool, { providers: authProviders(cwd), onChange }),
});

savePort(portFile, app.port);
// Tauri 셸이 이 줄을 읽고 창을 연다.
console.log(`AGENT_CHAT_READY ${app.origin}`);

closeOnExit(() => app.close());
