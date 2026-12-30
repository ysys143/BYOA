import { z } from "zod";
import { tool, type Tool } from "../agent/runtime/src/adapter";
import { COLUMNS, COLUMN_TITLES } from "../shared/types";
import { BoardError, type Board } from "./board";

const column = z.enum(COLUMNS).describe("todo=할 일, doing=진행 중, review=검토, done=완료");
const ref = z.object({ id: z.string(), version: z.number().int().describe("직전에 읽은 카드 버전") });
const due = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

export const boardTools = (board: Board): Tool[] => [
  tool({
    name: "get_board",
    description: "모든 카드와 현재 필터·테마를 읽는다. 카드를 바꾸기 전에 버전을 확인하는 데 쓴다.",
    input: {},
    run: () => {
      const { cards, ui } = board.state();
      const today = new Date().toISOString().slice(0, 10);
      return { data: { today, cards, filter: ui.filter, theme: ui.theme }, summary: `보드 읽기 (카드 ${cards.length}장)` };
    },
  }),
  tool({
    name: "get_selection",
    description: "사용자가 메시지를 보낼 때 선택해 둔 카드를 읽는다. '이것', '선택한 것'은 이 카드들이다.",
    input: {},
    run: (_args, { selection }) => {
      const cards = selection.map((id) => board.get(id)).filter(Boolean);
      return { data: { cards }, summary: `선택 읽기 (${cards.length}장)` };
    },
  }),
  tool({
    name: "create_cards",
    description: "카드를 한 장 이상 만든다.",
    input: {
      cards: z
        .array(
          z.object({
            title: z.string().min(1),
            column,
            description: z.string().optional(),
            labels: z.array(z.string()).optional(),
            due: due.optional(),
          }),
        )
        .min(1),
    },
    run: ({ cards }) => {
      const { opId, ids } = board.create(cards);
      return { data: { ids }, summary: `카드 ${ids.length}장 생성 (${ids.join(", ")})`, opId };
    },
  }),
  tool({
    name: "update_card",
    description: "카드 한 장의 제목, 설명, 라벨, 마감일을 바꾼다.",
    input: {
      card: ref,
      title: z.string().min(1).optional(),
      description: z.string().optional(),
      labels: z.array(z.string()).optional(),
      due: due.optional(),
    },
    run: ({ card, ...patch }) => {
      const opId = board.update(card, patch);
      return { data: { card: board.get(card.id) }, summary: `${card.id} 수정`, opId };
    },
  }),
  tool({
    name: "move_cards",
    description: "카드를 다른 열로 옮긴다.",
    input: { cards: z.array(ref).min(1), column },
    run: ({ cards, column }) => {
      const opId = board.move(cards, column, null);
      return { data: { moved: cards.map((c) => board.get(c.id)) }, summary: `${cards.length}장을 ${COLUMN_TITLES[column]}(으)로 이동`, opId };
    },
  }),
  tool({
    name: "delete_cards",
    description: "카드를 삭제한다. 앱이 사용자에게 승인을 받는다. 제목이 같은 후보가 여럿이면 먼저 사용자에게 어느 카드인지 묻는다.",
    input: { cards: z.array(ref).min(1) },
    run: async ({ cards }, { approve, signal }) => {
      const targets = board.check(cards);
      const ok = await approve(
        `카드 ${targets.length}장을 삭제할까요?`,
        targets.map((c) => `${c.id} ${c.title} (${COLUMN_TITLES[c.column]})`),
        targets.map((c) => c.id),
      );
      if (!ok) return { data: { deleted: false, reason: "사용자가 거절했습니다." }, summary: "삭제 거절됨" };
      if (signal.aborted) throw new BoardError("작업이 중지되었습니다.");
      // 승인을 기다리는 동안 바뀐 카드는 remove의 버전 검사에서 거절된다.
      const opId = board.remove(cards);
      return { data: { deleted: true }, summary: `카드 ${targets.length}장 삭제`, opId };
    },
  }),
  tool({
    name: "set_view",
    description: "화면만 바꾼다(데이터는 그대로). 필터, 카드 상세 열기, 선택, 라이트/다크 테마. 지정한 항목만 바뀐다.",
    input: {
      filterText: z.string().optional(),
      filterLabel: z.string().nullable().optional(),
      filterDue: z.enum(["all", "overdue", "week"]).optional(),
      openCardId: z.string().nullable().optional(),
      selected: z.array(z.string()).optional(),
      theme: z.enum(["system", "light", "dark"]).optional(),
    },
    run: (args) => {
      for (const id of [...(args.selected ?? []), ...(args.openCardId ? [args.openCardId] : [])]) {
        if (!board.get(id)) throw new BoardError(`카드가 없습니다: ${id}`);
      }
      const filter = { ...board.ui.filter };
      if (args.filterText !== undefined) filter.text = args.filterText;
      if (args.filterLabel !== undefined) filter.label = args.filterLabel;
      if (args.filterDue !== undefined) filter.due = args.filterDue;
      board.setUi({
        filter,
        ...(args.openCardId !== undefined && { openCardId: args.openCardId }),
        ...(args.selected !== undefined && { selected: args.selected }),
        ...(args.theme !== undefined && { theme: args.theme }),
      });
      return { data: { filter, theme: board.ui.theme }, summary: "화면 변경" };
    },
  }),
  tool({
    name: "undo",
    description: "마지막 카드 변경을 되돌린다.",
    input: {},
    run: () => {
      const opId = board.undo(null);
      return { data: { undone: true }, summary: "마지막 변경 되돌리기", undid: opId };
    },
  }),
];
