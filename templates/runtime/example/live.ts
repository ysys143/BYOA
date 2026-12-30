// 실제 구독을 호출한다. npx tsx example/live.ts claude|codex|agy
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agyAgent } from "../src/agents/agy";
import { claudeAgent } from "../src/agents/claude";
import { codexAgent } from "../src/agents/codex";
import { localHost } from "../src/host";
import { AGENTS } from "../src/types";
import { notesApp } from "./notes";

const agent = AGENTS.find((a) => a === process.argv[2]) ?? "claude";
const { adapter, notes } = notesApp();
const signal = new AbortController().signal;
const host = await localHost(mkdtempSync(join(tmpdir(), "agent-chat-")), { claude: claudeAgent, codex: codexAgent, agy: agyAgent }, adapter, async (name, args) => {
  const found = adapter.tools.find((t) => t.name === name);
  if (!found) return { text: "없는 도구", isError: true };
  console.log("도구 호출:", name);
  const result = await found.run(args as never, { selection: [], signal, approve: () => Promise.resolve(false) });
  return { text: JSON.stringify(result.data), isError: false };
});
await host.send(agent, { text: "N-1의 제목을 '주말 장보기'로 바꿔 줘", model: null, signal, onDelta: (t) => process.stdout.write(t), onNotice: console.log });
console.log("\n", notes());
await host.dispose();
