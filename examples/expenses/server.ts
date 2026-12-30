import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { expensesApp } from "./agent/expenses";
import { agyAgent } from "./agent/src/agents/agy";
import { authProviders } from "./agent/src/agents/auth";
import { claudeAgent } from "./agent/src/agents/claude";
import { codexAgent } from "./agent/src/agents/codex";
import { startApp } from "./agent/src/app";
import { installed, localHost } from "./agent/src/host";
import { closeOnExit } from "./agent/src/lifecycle";

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const { adapter, commands } = expensesApp(path(process.env.DATA_FILE ?? "./data.json"), path("./data.sample.json"));
// 작업자를 실행하는 빈 폴더.
const cwd = path("./.agent-cwd");

/** 기존 REST API. 정적 파일, /ws, Host와 Origin 검사는 startApp이 맡는다. */
async function api(req: IncomingMessage, res: ServerResponse) {
  const [, prefix, kind, id] = (req.url ?? "/").split("/");
  if (prefix !== "api" || kind !== "expenses") return false;
  const json = (code: number, data: unknown) => void res.writeHead(code, { "Content-Type": "application/json" }).end(JSON.stringify(data));
  try {
    let text = "";
    for await (const chunk of req) text += String(chunk);
    const body = JSON.parse(text || "{}") as unknown;
    if (req.method === "GET") json(200, commands.list());
    else if (req.method === "POST") json(201, commands.create(body));
    else if (req.method === "PUT") json(200, (commands.update(id ?? "", body), {}));
    else if (req.method === "DELETE") json(200, (commands.remove(id ?? ""), {}));
    else json(405, {});
  } catch (error) {
    json(400, { error: (error as Error).message });
  }
  return true;
}

const app = await startApp({
  adapter,
  api,
  webDir: path("./public"),
  port: Number(process.env.PORT ?? 4300),
  host: (runTool, onChange) =>
    localHost(cwd, installed({ claude: claudeAgent, codex: codexAgent, agy: agyAgent }), adapter, runTool, { providers: authProviders(cwd), onChange }),
});
console.log(app.origin);
closeOnExit(() => app.close());
