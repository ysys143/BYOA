// 화면과 서버가 함께 쓰는 타입. 앱의 데이터 타입은 여기에 두지 않는다.
export const AGENTS = ["claude", "codex", "agy"] as const;
export type AgentId = (typeof AGENTS)[number];
export const AGENT_TITLES: Record<AgentId, string> = { claude: "Claude", codex: "Codex", agy: "agy" };

/** 작업자가 바꾼 항목 하나. 화면의 변경 목록과 되돌리기에 쓴다. */
export interface Change {
  itemId: string;
  text: string;
  undone: boolean;
}

export type ChatItem =
  | { id: string; kind: "user"; text: string; selected: string[] }
  | { id: string; kind: "assistant"; text: string; agent: AgentId }
  | { id: string; kind: "tool"; text: string; ok: boolean; write: boolean; at: number; startedAt: number }
  | { id: string; kind: "receipt"; ops: { opId: number; changes: Change[] }[] }
  | { id: string; kind: "approval"; text: string; titles: string[]; itemIds: string[]; agent: AgentId; status: "pending" | "approved" | "denied" }
  | { id: string; kind: "notice"; text: string };

export interface ModelOption {
  id: string;
  title: string;
}

export interface Account {
  status: "checking" | "signedOut" | "signedIn" | "signingIn" | "error";
  label: string | null;
  plan: string | null;
  /** 로그인 중에 사용자가 열어야 하는 주소 */
  url: string | null;
  needsCode: boolean;
  error: string | null;
}

export type AccountAction = "check" | "login" | "code" | "cancel" | "logout";
/** full: 로그아웃까지, signin: 로그인까지, view: 상태만 */
export type AccountAccess = "full" | "signin" | "view";

export type ClientMessage =
  /** 앱 화면의 조작. 내용은 AppAdapter.handle이 검증한다. */
  | { type: "app"; action: unknown }
  | { type: "account"; agent: AgentId; action: AccountAction; code?: string }
  | { type: "undo"; opId: number | null; itemId?: string }
  | { type: "reset" }
  | { type: "send"; agent: AgentId; model: string | null; text: string }
  | { type: "stop" }
  | { type: "approve"; id: string; ok: boolean }
  | { type: "models"; agent: AgentId };

export type ServerMessage =
  | { type: "state"; app: unknown; chat: ChatItem[]; running: AgentId | null; agents: AgentId[]; remote: boolean; accounts: Partial<Record<AgentId, Account>>; access: AccountAccess }
  | { type: "models"; agent: AgentId; models: ModelOption[] }
  | { type: "error"; text: string };
