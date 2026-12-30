import type { z } from "zod";
import type { AgentId, Change } from "./types";

export interface ToolContext {
  /** 메시지를 보낸 시점의 선택. 이후 화면 선택이 바뀌어도 유지한다. */
  selection: string[];
  signal: AbortSignal;
  /** 앱 화면에서 사용자에게 승인을 받는다. 모델의 말은 승인이 아니다. */
  approve: (text: string, titles: string[], itemIds: string[]) => Promise<boolean>;
}

export interface ToolResult {
  data: unknown;
  /** 채팅에 한 줄로 남기는 설명 */
  summary: string;
  /** 되돌릴 수 있는 변경을 했으면 그 작업 번호 */
  opId?: number;
  /** 되돌리기 도구였으면 되돌린 작업 번호 */
  undid?: number;
}

export interface Tool<S extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  description: string;
  input: S;
  run: (args: z.infer<z.ZodObject<S>>, ctx: ToolContext) => Promise<ToolResult> | ToolResult;
}

export const tool = <S extends z.ZodRawShape>(t: Tool<S>) => t as unknown as Tool;

/** 대상 앱이 구현하는 유일한 접점 */
export interface AppAdapter {
  /** MCP 서버 이름. 영문 소문자 */
  serverName: string;
  /** 작업자에게 주는 지침. 앱이 무엇인지와 모호할 때 되묻는 규칙을 적는다. */
  instructions: string;
  tools: Tool[];
  /** 화면에 보낼 앱 상태. 자주 불리므로 메모리에 있는 값을 바로 돌려준다. */
  snapshot: () => unknown;
  /** 지금 선택된 항목의 ID */
  selection: () => string[];
  describe: (opId: number) => Change[];
  /** itemId가 있으면 그 항목만 되돌린다. 되돌린 작업 번호를 돌려준다. */
  undo: (opId: number | null, itemId?: string) => number | Promise<number>;
  /** 화면의 앱 조작. 입력을 여기서 검증한다. */
  handle: (action: unknown) => void | Promise<void>;
  subscribe: (listener: () => void) => void;
  /** 요청을 시작할 때 작업자를, 새 대화를 시작할 때 null을 받는다. 이번 요청에서 바뀐 항목을 앱 화면에 표시할 때 쓴다. */
  onTurn?: (agent: AgentId | null) => void;
}
