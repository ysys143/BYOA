// 가계부 표. 상태는 서버가 보낸 것만 그린다. 채팅 패널은 agent-chat.js.
import { startChat } from "./agent-chat.js";

let data = { rows: [], filter: "", selected: [] };
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => "&#" + c.charCodeAt(0) + ";");

function render(next, marks) {
  data = next;
  const { rows, filter } = data;
  const cats = [...new Set(rows.map((r) => r.category))];
  if (filter && !cats.includes(filter)) cats.push(filter);
  $("#cat").innerHTML = '<option value="">모든 분류</option>' + cats.map((c) => `<option ${c === filter ? "selected" : ""}>${esc(c)}</option>`).join("");
  const shown = rows.filter((r) => !filter || r.category === filter);
  $("#sum").textContent = shown.reduce((a, r) => a + r.amount, 0).toLocaleString() + "원";
  $("#rows").innerHTML = shown
    .map((r) => {
      const mark = marks.approving.has(r.id) ? "approving" : marks.changed.has(r.id) ? "changed" : "";
      return `<tr data-id="${esc(r.id)}" class="${mark}"><td><input type="checkbox" aria-label="선택" ${data.selected.includes(r.id) ? "checked" : ""}></td><td>${esc(r.date)}</td><td>${esc(r.title)}</td><td>${esc(r.category)}</td><td class="n">${r.amount.toLocaleString()}</td><td><button class="del">삭제</button></td></tr>`;
    })
    .join("");
}

const chat = startChat({
  mount: $("#panel"),
  toggle: $("#chat-toggle"),
  suggestions: ["이번 달 식비 합계 알려 줘", "선택한 항목 분류를 식비로 바꿔 줘", "교통비만 보여 줘"],
  onApp: render,
  selectedOf: (app) => app.rows.filter((r) => app.selected.includes(r.id)),
  deselect: (ids) => chat.send({ type: "app", action: { select: data.selected.filter((id) => !ids.includes(id)) } }),
});

$("#cat").onchange = (e) => chat.send({ type: "app", action: { filter: e.target.value } });
$("#add").onsubmit = async (e) => {
  e.preventDefault();
  const d = Object.fromEntries(new FormData(e.target));
  const res = await fetch("/api/expenses", { method: "POST", body: JSON.stringify({ ...d, amount: Number(d.amount) }) });
  if (res.ok) e.target.reset();
};
$("#rows").onclick = async (e) => {
  const id = e.target.closest("tr")?.dataset.id;
  if (!id) return;
  if (e.target.type === "checkbox") {
    const select = e.target.checked ? [...data.selected, id] : data.selected.filter((s) => s !== id);
    chat.send({ type: "app", action: { select } });
  }
  if (e.target.className === "del") await fetch("/api/expenses/" + id, { method: "DELETE" });
};
