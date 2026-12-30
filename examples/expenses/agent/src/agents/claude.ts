import { query, type Options } from "@anthropic-ai/claude-agent-sdk";
import type { ModelOption } from "../types";
import { findBinary, subscriptionEnv, trace, type Agent, type AgentOptions, type Turn } from "./common";

/** Claude Agent SDK로 설치된 Claude Code를 실행한다. 턴마다 실행하고 세션 ID로 잇는다. */
export function claudeAgent({ mcpUrl, token, cwd, serverName, toolNames, instructions }: AgentOptions): Agent {
  let session: string | undefined;
  const base = (): Options => ({
    pathToClaudeCodeExecutable: findBinary("claude"),
    cwd,
    env: subscriptionEnv({ MCP_TOOL_TIMEOUT: "600000" }),
    tools: [],
    settingSources: [],
    strictMcpConfig: true,
  });
  return {
    async send({ text, model, signal, onDelta }: Turn) {
      const abortController = new AbortController();
      signal.addEventListener("abort", () => abortController.abort(), { once: true });
      const stream = query({
        prompt: text,
        options: {
          ...base(),
          abortController,
          systemPrompt: instructions,
          includePartialMessages: true,
          mcpServers: { [serverName]: { type: "http", url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } },
          allowedTools: toolNames.map((n) => `mcp__${serverName}__${n}`),
          // 허용 목록에 없는 도구는 묻지 않고 거절한다.
          permissionMode: "dontAsk",
          ...(session && { resume: session }),
          ...(model && { model }),
        },
      });
      let streamed = false;
      for await (const message of stream) {
        if (message.type === "system" && message.subtype === "init") {
          trace(JSON.stringify({ tools: message.tools, mcp: message.mcp_servers.map((s) => s.name), auth: message.apiKeySource }));
          if (message.apiKeySource !== "none" && message.apiKeySource !== "oauth") {
            throw new Error(`구독 로그인이 아닌 인증(${message.apiKeySource})이라 중단했습니다.`);
          }
          session = message.session_id;
        } else if (message.type === "stream_event") {
          const event = message.event;
          if (event.type === "content_block_start" && event.content_block.type === "text" && streamed) onDelta("\n\n");
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            streamed = true;
            onDelta(event.delta.text);
          }
        } else if (message.type === "result" && (message.subtype !== "success" || message.is_error)) {
          throw new Error(message.subtype === "success" ? message.result : `Claude 실행 실패: ${message.subtype}`);
        }
      }
    },
    async models(): Promise<ModelOption[]> {
      // 입력을 끝내지 않는 스트림으로 초기화만 하고 모델 목록을 읽는다.
      let release: (() => void) | undefined;
      const idle = new Promise<IteratorReturnResult<undefined>>((resolve) => {
        release = () => resolve({ done: true, value: undefined });
      });
      const stream = query({ prompt: { [Symbol.asyncIterator]: () => ({ next: () => idle }) }, options: base() });
      try {
        return (await stream.supportedModels()).map((m) => ({ id: m.value, title: m.displayName }));
      } finally {
        release?.();
        stream.close();
      }
    },
    reset: () => void (session = undefined),
    dispose: () => {
      // 턴마다 프로세스가 끝나므로 정리할 것이 없다.
    },
  };
}
