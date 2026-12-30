import { join, resolve } from "node:path";
import { startApp } from "../agent/runtime/src/app";
import { closeOnExit } from "../agent/runtime/src/lifecycle";
import { kanbanApp } from "./kanban";

function required(name: string, minLength = 1): string {
  const value = process.env[name];
  if (!value || value.length < minLength) throw new Error(`${name}을(를) ${minLength}자 이상으로 지정하세요.`);
  return value;
}

const app = await startApp({
  adapter: kanbanApp(join(process.env.AGENT_CHAT_DATA_DIR ?? resolve("data"), "board.json")).adapter,
  webDir: process.env.AGENT_CHAT_WEB_DIR ?? resolve("dist/web"),
  port: Number(process.env.PORT ?? 8787),
  remote: {
    publicUrl: required("AGENT_CHAT_PUBLIC_URL"),
    accessKey: required("AGENT_CHAT_ACCESS_KEY", 16),
    connectorToken: required("AGENT_CHAT_CONNECTOR_TOKEN", 32),
    name: "Kanban",
    bind: process.env.AGENT_CHAT_BIND ?? "127.0.0.1",
  },
});
console.log(`원격 서버: ${app.origin} (포트 ${app.port})`);

closeOnExit(() => app.close());
