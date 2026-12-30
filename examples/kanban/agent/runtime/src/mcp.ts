import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { AppAdapter } from "./adapter";

export type ToolSpec = Pick<AppAdapter, "serverName" | "instructions" | "tools">;

export type ToolRunner = (name: string, args: unknown) => Promise<{ text: string; isError: boolean }>;

export const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

/** 루프백에만 여는 MCP 서버. 작업자 프로세스만 토큰을 안다. */
export async function serveMcp(spec: ToolSpec, token: string, run: ToolRunner) {
  let host = "";
  const server = createServer((req, res) => {
    if (req.headers.host !== host || req.url !== "/mcp") return void res.writeHead(403).end();
    if (!sameSecret(req.headers.authorization ?? "", `Bearer ${token}`)) return void res.writeHead(401).end();
    void handle(req, res, spec, run).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    url: `http://${host}/mcp`,
    close: () => {
      server.closeAllConnections();
      return new Promise<void>((done) => server.close(() => done()));
    },
  };
}

/** 요청마다 새 서버를 만드는 무상태 처리 */
async function handle(req: IncomingMessage, res: ServerResponse, spec: ToolSpec, run: ToolRunner) {
  if (req.method !== "POST") {
    res.writeHead(405, { Allow: "POST" }).end();
    return;
  }
  const server = new McpServer({ name: spec.serverName, version: "0.1.0" });
  for (const tool of spec.tools) {
    server.registerTool(tool.name, { description: tool.description, inputSchema: tool.input }, async (args: unknown) => {
      const result = await run(tool.name, args);
      return { content: [{ type: "text" as const, text: result.text }], isError: result.isError };
    });
  }
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  await server.connect(transport);
  await transport.handleRequest(req, res);
}
