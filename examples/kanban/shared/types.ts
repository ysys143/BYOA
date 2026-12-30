import type { AgentId, Change } from "../agent/runtime/src/types";

export const COLUMNS = ["todo", "doing", "review", "done"] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_TITLES: Record<Column, string> = { todo: "할 일", doing: "진행 중", review: "검토", done: "완료" };

export type Theme = "system" | "light" | "dark";

export interface Card {
  id: string;
  title: string;
  description: string;
  labels: string[];
  due: string | null;
  column: Column;
  version: number;
}

export interface Filter {
  text: string;
  label: string | null;
  due: "all" | "overdue" | "week";
}

/** 카드 변경. 채팅 패널의 Change에 보드 표기용 정보를 더한다. */
export interface CardChange extends Change {
  /** 열만 옮긴 변경 */
  move?: { from: Column; to: Column };
  /** 삭제한 카드의 제목 */
  deleted?: string;
}

export interface UiState {
  selected: string[];
  /** 작업자가 이번 턴에 바꾼 카드 */
  changed: Record<string, CardChange & { agent: AgentId }>;
  openCardId: string | null;
  filter: Filter;
  theme: Theme;
}

export interface BoardState {
  cards: Card[];
  ui: UiState;
}

/** 화면이 서버에 보내는 보드 조작 */
export type BoardAction =
  | { type: "ui"; patch: Partial<Omit<UiState, "changed">> }
  | { type: "create"; column: Column; title: string }
  | { type: "update"; id: string; patch: Partial<Pick<Card, "title" | "description" | "labels" | "due">> }
  | { type: "move"; ids: string[]; column: Column; beforeId: string | null }
  | { type: "delete"; ids: string[] };
