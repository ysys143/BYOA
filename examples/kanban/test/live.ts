/** 실제 구독 작업자를 호출한다. 실행: npx tsx test/live.ts claude|codex|agy */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { agyAgent } from "../agent/runtime/src/agents/agy";
import { claudeAgent } from "../agent/runtime/src/agents/claude";
import { codexAgent } from "../agent/runtime/src/agents/codex";
import { startApp } from "../agent/runtime/src/app";
import { localHost } from "../agent/runtime/src/host";
import type { AgentId, ServerMessage } from "../agent/runtime/src/types";
import { kanbanApp } from "../server/kanban";
import type { BoardState } from "../shared/types";

const agent = process.argv[2] as AgentId;
const prompts = process.argv.slice(3);
if (!prompts.length) prompts.push("이것들을 완료로 옮겨 줘.", "화면을 다크 테마로 바꿔 줘.");

const dataDir = mkdtempSync(join(tmpdir(), "kb-live-"));
const { adapter } = kanbanApp(join(dataDir, "board.json"));
const app = await startApp({
  adapter,
  webDir: "dist/web",
  port: 0,
  host: (runTool) => localHost(join(dataDir, "cwd"), { claude: claudeAgent, codex: codexAgent, agy: agyAgent }, adapter, runTool),
});
const socket = new WebSocket(`${app.origin.replace("http", "ws")}/ws`, { origin: app.origin });
let sent = 0;
let busy = false;
let last: Extract<ServerMessage, { type: "state" }> | undefined;
const timer = setTimeout(() => finish("시간 초과"), 240_000);

function finish(note: string) {
  clearTimeout(timer);
  const board = last?.app as BoardState | undefined;
  const column = (id: string) => board?.cards.find((c) => c.id === id)?.column;
  console.log(note, JSON.stringify({ chat: last?.chat, theme: board?.ui.theme, K1: column("K-1"), K3: column("K-3") }, null, 1));
  socket.close();
  void app.close().then(() => process.exit(0));
}

const next = () => {
  busy = false;
  socket.send(JSON.stringify({ type: "send", agent, model: null, text: prompts[sent++] }));
};
socket.on("open", () => {
  socket.send(JSON.stringify({ type: "app", action: { type: "ui", patch: { selected: ["K-1", "K-3"] } } }));
  next();
});
socket.on("message", (data) => {
  const message = JSON.parse((data as Buffer).toString()) as ServerMessage;
  if (message.type === "error") {
    finish(`오류: ${message.text}`);
    return;
  }
  if (message.type !== "state") return;
  last = message;
  const users = message.chat.filter((i) => i.kind === "user").length;
  if (message.running) busy = true;
  else if (busy && users === sent) {
    if (sent < prompts.length) next();
    else finish("완료");
  }
});
