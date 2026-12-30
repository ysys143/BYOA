import { ArrowRight, Circle, CircleCheck, CircleDashed, Eye, Trash2 } from "lucide-react";
import { COLUMN_TITLES, type CardChange, type Column } from "../shared/types";

export const STATUS = { todo: Circle, doing: CircleDashed, review: Eye, done: CircleCheck };

function Status({ column }: { column: Column }) {
  const Icon = STATUS[column];
  return (
    <span className="status">
      <Icon size={12} />
      {COLUMN_TITLES[column]}
    </span>
  );
}

/** 카드 하단과 대화의 변경 목록이 같은 표기를 쓴다. */
export function Change({ change }: { change: CardChange }) {
  if (change.move)
    return (
      <span className="change">
        <Status column={change.move.from} />
        <ArrowRight size={12} className="to-arrow" />
        <span className="to">
          <Status column={change.move.to} />
        </span>
      </span>
    );
  if (change.deleted !== undefined)
    return (
      <span className="change">
        <span className="status danger-text strong">
          <Trash2 size={12} />
          삭제
        </span>
        <span className="deleted-title">{change.deleted}</span>
      </span>
    );
  return <span className="change to">{change.text}</span>;
}
