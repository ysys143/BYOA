/** 로컬 날짜 기준. toISOString은 자정 부근에서 하루 어긋난다. */
export const dateKey = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("sv-SE");

const monthDay = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" });

export const shortDay = (due: string) => monthDay.format(new Date(`${due}T00:00:00`));

const LABEL_COLORS: Record<string, string> = { 디자인: "design", 백엔드: "feature", 문서: "release", 프론트: "security", 인프라: "bug" };
const FALLBACK = ["feature", "bug", "design", "security", "release"];

export const labelColor = (label: string) =>
  `var(--label-${LABEL_COLORS[label] ?? FALLBACK[Array.from(label, (c) => c.codePointAt(0) ?? 0).reduce((sum, n) => sum + n, 0) % FALLBACK.length]})`;
