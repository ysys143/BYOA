import type { ReactNode } from "react";

/** 굵게와 인라인 코드만 서식으로 바꾼다. 모델 출력은 HTML로 해석하지 않는다. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{inline(part.slice(2, -2))}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    return part;
  });
}

/** 빈 줄은 문단을 나누고, "- "나 "* "로 시작하는 줄은 목록으로 묶는다. */
export function Reply({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  let split = true;
  for (const line of text.split("\n")) {
    if (!line.trim()) {
      split = true;
      continue;
    }
    const item = /^\s*[-*•]\s+(.*)$/.exec(line)?.[1];
    const list = item !== undefined;
    const last = blocks.at(-1);
    const content = item ?? line.replace(/^#{1,6}\s+/, "");
    if (last && !split && last.list === list) last.lines.push(content);
    else blocks.push({ list, lines: [content] });
    split = false;
  }
  return blocks.map((block, i) =>
    block.list ? (
      <ul key={i}>
        {block.lines.map((line, j) => (
          <li key={j}>{inline(line)}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{inline(block.lines.join("\n"))}</p>
    ),
  );
}
