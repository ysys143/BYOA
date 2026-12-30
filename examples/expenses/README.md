# 예시 앱: 가계부

프레임워크와 빌드 도구가 없는 가계부 웹앱에 [`byoa`](../../SKILL.md) 스킬로 채팅 패널을 붙인 예시 앱이다. 사전 설명을 듣지 않은 에이전트가 스킬만 읽고 붙였고, 그 과정에서 나온 문제를 스킬에 반영한 뒤 고친 템플릿으로 다시 맞췄다.

![오른쪽 채팅 패널에서 Codex가 지출 삭제 승인을 기다리는 화면](screenshot.png)

## 실행

필요한 것: Node 20 이상, `claude`·`codex`·`agy` 중 쓰려는 CLI의 로그인.

```bash
npm install
npm start          # http://127.0.0.1:4300
npm test
npm run lint
npx tsx agent/audit.ts claude   # 앱 도구 말고 남은 것이 있는지 확인. 실제 구독을 한 번 쓴다
```

첫 실행은 `data.sample.json`으로 시작하고, 바꾼 내용은 `data.json`에 저장한다.

## 구조

| 파일 | 역할 |
| --- | --- |
| `server.ts` | 기존 REST API를 `startApp`에 넘긴다. 원래는 순수 JS 서버였다 |
| `agent/expenses.ts` | 가계부의 상태, 명령, 작업자 도구 |
| `agent/src/` | 스킬의 런타임 템플릿 복사본 |
| `public/app.js` | 표. 서버가 보낸 상태만 그린다 |
| `public/agent-chat.js`, `public/agent-chat.css` | 스킬의 패널 템플릿 복사본. 색은 `style.css` 끝에서 가계부 색에 연결한다 |

## 한계

agy는 이 PC의 파일을 승인 없이 읽을 수 있어, 고르면 패널에 경고가 나온다.
