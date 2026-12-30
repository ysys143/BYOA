import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { sameSecret } from "../mcp";

const SESSION_MS = 7 * 86_400_000;
const WINDOW_MS = 60_000;
const MAX_FAILURES = 5;

// 로그인 전에는 정적 파일을 내주지 않으므로 화면에 필요한 것을 문서 안에 둔다.
const STYLE = `
:root{color-scheme:light dark;--bg:#fbfcfd;--lane:#f0f2f5;--line:#d9dde2;--card:#fff;--text:#171a1e;--sub:#5c6570;--accent:#1d5fd1;--on:#fff;--danger:#bf2338}
@media (prefers-color-scheme:dark){:root{--bg:#131518;--lane:#1a1d21;--line:#31363d;--card:#212429;--text:#eceef1;--sub:#8e97a2;--accent:#6ea2ff;--on:#0e1a30;--danger:#ff8791}}
*{box-sizing:border-box}
body{font:14px/1.5 "IBM Plex Sans KR",sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--bg);color:var(--text)}
.lanes{position:fixed;inset:16px;display:grid;grid-template-columns:repeat(4,1fr);gap:12px;z-index:-1}
.lanes i{border-radius:10px;background:var(--lane)}
main{width:100%;max-width:340px;padding:28px 24px;border:1px solid var(--line);border-radius:14px;background:var(--card);box-shadow:0 12px 32px #0000001f}
.dots{display:flex;gap:4px}.dots i{width:12px;height:12px;border-radius:3px}
h1{margin:14px 0 2px;font-size:20px;text-wrap:balance}
p{margin:0;color:var(--sub);font-size:13px}
form{display:grid;gap:8px;margin:22px 0 16px}
label{font-weight:600;font-size:13px}
input,button{font:inherit;width:100%;height:38px;border-radius:8px}
input{padding:0 12px;border:1px solid var(--line);background:var(--card);color:var(--text)}
input[aria-invalid]{border-color:var(--danger)}
button{margin-top:6px;border:0;background:var(--accent);color:var(--on);font-weight:600;cursor:pointer}
button:hover{filter:brightness(1.08)}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.error{color:var(--danger)}
`;

const escape = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

const page = (name: string, message: string) => `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escape(name)} 로그인</title>
<style>${STYLE}</style></head>
<body><div class="lanes" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
<main><div class="dots" aria-hidden="true"><i style="background:#c26a15"></i><i style="background:#21795c"></i><i style="background:#6e4fc4"></i></div>
<h1 translate="no">${escape(name)}</h1><p>원격으로 앱을 열려면 접속 키를 입력하세요.</p>
<form method="post" action="/login"><label for="key">접속 키</label>
<input id="key" name="key" type="password" autocomplete="current-password" placeholder="접속 키 붙여넣기…" required${message ? ' aria-invalid="true" aria-describedby="error"' : ""}>
<p class="error" id="error" role="alert">${message}</p><button>들어가기</button></form>
<p>이 브라우저에서 7일 동안 로그인이 유지됩니다.</p></main></body></html>`;

/** 사용자 한 명의 접속 키 로그인. 세션은 메모리에만 둔다. */
export function createAuth(accessKey: string, secure: boolean, name = "Agent Chat") {
  const sessions = new Map<string, number>();
  let failures: number[] = [];
  const cookieName = secure ? "__Host-agentchat" : "agentchat";

  const session = (req: IncomingMessage) => {
    const prefix = `${cookieName}=`;
    const found = (req.headers.cookie ?? "").split(";").map((c) => c.trim()).find((c) => c.startsWith(prefix));
    const expires = sessions.get(found?.slice(prefix.length) ?? "");
    return expires !== undefined && expires > Date.now();
  };

  const html = (res: ServerResponse, status: number, message: string) =>
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" }).end(page(name, message));

  async function login(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== "POST") return void html(res, 200, "");
    failures = failures.filter((t) => t > Date.now() - WINDOW_MS);
    if (failures.length >= MAX_FAILURES) return void html(res, 429, "잠시 뒤에 다시 시도하세요.");
    let body = "";
    for await (const chunk of req) {
      body += String(chunk);
      if (body.length > 4096) return void res.writeHead(413).end();
    }
    if (!sameSecret(new URLSearchParams(body).get("key") ?? "", accessKey)) {
      failures.push(Date.now());
      return void html(res, 401, "접속 키가 다릅니다.");
    }
    const id = randomBytes(32).toString("hex");
    sessions.set(id, Date.now() + SESSION_MS);
    const flags = `Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${secure ? "; Secure" : ""}`;
    res.writeHead(303, { "Set-Cookie": `${cookieName}=${id}; ${flags}`, Location: "/" }).end();
  }

  return { session, login };
}
