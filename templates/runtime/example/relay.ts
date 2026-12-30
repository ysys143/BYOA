// 원격 서버 진입점. 앱의 데이터와 도구는 여기에 있고 TLS는 앞단에서 처리한다.
import { resolve } from "node:path";
import { startApp } from "../src/app";
import { closeOnExit } from "../src/lifecycle";
import { notesApp } from "./notes";

const required = (name: string, min: number) => {
  const value = process.env[name];
  if (!value || value.length < min) throw new Error(`${name}을(를) ${min}자 이상으로 지정하세요.`);
  return value;
};
const app = await startApp({
  adapter: notesApp().adapter,
  webDir: resolve("web"),
  port: Number(process.env.PORT ?? 8787),
  remote: {
    publicUrl: required("AGENT_CHAT_PUBLIC_URL", 1),
    accessKey: required("AGENT_CHAT_ACCESS_KEY", 16),
    connectorToken: required("AGENT_CHAT_CONNECTOR_TOKEN", 32),
    bind: process.env.AGENT_CHAT_BIND ?? "127.0.0.1",
  },
});
console.log(`원격 서버: ${app.origin}`);
closeOnExit(() => app.close());
