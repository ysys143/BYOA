# 예시 앱: 칸반 보드

[`byoa`](../../SKILL.md) 스킬의 예시 앱이다. 칸반 보드의 카드와 화면을 채팅으로 조작하며, PC에 설치하고 로그인한 Claude Code, Codex, agy를 쓴다. 로컬 웹앱, 데스크톱 앱, 원격 웹앱의 세 가지로 실행할 수 있다.

![오른쪽 채팅 패널에서 Claude가 카드 두 장을 옮긴 뒤 삭제 승인을 기다리는 화면](screenshot.png)

## 실행

필요한 것: Node 20 이상, `claude`·`codex`·`agy` 중 쓰려는 CLI의 로그인. Tauri 빌드에는 Rust.

```bash
npm install
npm run dev              # http://127.0.0.1:18740
npm run build && npm start
npm run tauri build      # src-tauri/target/release/bundle/macos/Kanban.app
npm run tauri dev
```

Tauri 앱은 Node를 포함하지 않는다. 설치된 Node를 찾아 번들된 서버를 실행한다. 셸은 스킬의 `templates/desktop-tauri/lib.rs`를 그대로 쓴다.

## 구조

```text
React 화면  <-- WebSocket -->  Node 서버  <-- Agent SDK ---->  claude
                                  |      <-- app-server --->  codex
                                  |      <-- ACP ---------->  agy acp
                                  +------ /mcp (kanban 도구) <-- 세 작업자
```

- 보드, 화면 상태, 대화의 원본은 서버에 있다. 데이터는 `~/.byoa-kanban/board.json`에 저장한다.
- 채팅은 스킬의 템플릿을 그대로 쓴다. `agent/`가 복사본이고, 보드를 잇는 코드는 `server/kanban.ts`에 있다.
- 작업자는 `server/tools.ts`의 MCP 도구로만 보드를 바꾼다. 카드 변경에는 읽은 시점의 버전이 필요하다.
- 삭제 승인은 공급자 기능이 아니라 도구 안에서 앱이 받는다.
- 서버는 `127.0.0.1`에만 열고 Host, WebSocket Origin, MCP 토큰을 검사한다.
- 작업자 프로세스의 환경에서 API 키와 엔드포인트 변수를 뺀다.

## 원격 웹앱에 PC의 작업자 붙이기

```text
브라우저 --https--> 원격 서버(보드, 화면, 도구 실행) <==WebSocket 터널== PC의 연결기 --> claude, codex
                                                       (PC에서 바깥으로 연다)
```

PC에 들어오는 포트를 열지 않는다. CLI와 구독 로그인은 PC에 남고, 원격 서버에는 대화 내용과 보드가 저장된다.

```bash
export AGENT_CHAT_ACCESS_KEY=$(openssl rand -hex 12)        # 브라우저 로그인
export AGENT_CHAT_CONNECTOR_TOKEN=$(openssl rand -hex 32)   # 연결기 인증

# 원격 서버. TLS는 앞단(호스팅 플랫폼이나 리버스 프록시)에서 처리한다.
AGENT_CHAT_PUBLIC_URL=https://kanban.example.com AGENT_CHAT_BIND=0.0.0.0 npm run relay

# PC
AGENT_CHAT_RELAY_URL=https://kanban.example.com npm run connector
```

한 PC에서 시험할 때는 두 곳 모두 `http://127.0.0.1:8787`을 쓴다. `Dockerfile`은 원격 서버용이며 `/data`를 영구 볼륨으로 연결한다.

원격 서버가 탈취되면 연결기에 임의의 지시를 보낼 수 있다. 그래서 작업자의 도구를 줄였다.

| 작업자 | 남는 것 | 원격 기본값 |
| --- | --- | --- |
| Claude | kanban 도구만 (내장 도구 0개) | 켜짐 |
| Codex | 셸·앱 연결·플러그인·웹·화면 조작을 끔. 계획·이미지 생성 계열의 내부 도구는 남음 | 켜짐 |
| agy | **작업 폴더 밖 파일을 승인 없이 읽음(2026-12-29 확인)** | 꺼짐. `AGENT_CHAT_AGENTS=claude,codex,agy` |

## 구독 계정 로그인

채팅 위의 계정 버튼에서 Claude, Codex, agy의 로그인 상태를 보고 로그인과 로그아웃을 합니다. OAuth 교환과 토큰 보관은 각 공식 CLI가 맡습니다.

| 작업자 | 로그인 | 상태 확인 |
|---|---|---|
| Claude | `claude auth login --claudeai`, 필요하면 코드를 붙여넣음 | `claude auth status --json` |
| Codex | app-server `account/login/start`, 브라우저에서 끝남 | `account/read` |
| agy | `agy acp --login`, 코드나 이동한 주소를 붙여넣음 | ACP 세션을 열 수 있는지 |

- 브라우저의 `localStorage`(`agentChat.session`)에는 상태, 계정, 요금제, 확인 시각만 저장합니다. 토큰은 서버와 브라우저를 지나가지 않습니다.
- 터미널에서 쓰는 로그인과 같은 계정입니다. 앱에서 로그아웃하면 터미널도 로그아웃됩니다.
- 원격 구성에서는 상태만 보이고 이메일 주소는 보내지 않습니다. PC에서 `AGENT_CHAT_REMOTE_LOGIN=1`로 연결기를 실행하면 원격 화면에서 로그인을 시작할 수 있습니다. 원격 서버가 다른 계정의 코드를 넣으면 이후 요청이 그 계정으로 갈 수 있으므로 서버를 신뢰할 때만 켭니다. 로그아웃은 원격에서 할 수 없습니다.
- Anthropic은 제3자 개발자가 앱에 claude.ai 로그인을 제공하는 것을 허용하지 않습니다. 이 화면은 본인 PC의 원본 Claude Code를 실행하는 용도이며, 배포하기 전에 약관을 확인해야 합니다.

## 환경 변수

| 이름 | 용도 |
| --- | --- |
| `AGENT_CHAT_DATA_DIR`, `AGENT_CHAT_PORT` | 데이터 폴더, 로컬 앱의 포트. 원격 서버는 `PORT`(기본 8787) |
| `AGENT_CHAT_PUBLIC_URL`, `AGENT_CHAT_BIND` | 원격 서버의 공개 주소, 바인드 주소(기본 `127.0.0.1`) |
| `AGENT_CHAT_ACCESS_KEY`, `AGENT_CHAT_CONNECTOR_TOKEN`, `AGENT_CHAT_RELAY_URL`, `AGENT_CHAT_AGENTS`, `AGENT_CHAT_REMOTE_LOGIN` | 원격 구성의 인증과 연결기 설정 |
| `AGENT_CHAT_CLAUDE_BIN`, `AGENT_CHAT_CODEX_BIN`, `AGENT_CHAT_AGY_BIN`, `AGENT_CHAT_NODE_BIN` | 실행 파일 지정 |

## 시험

```bash
npm test                        # 도메인 규칙, 접속 차단, 승인, 터널 (모의 작업자)
npx tsx test/live.ts codex      # 실제 구독 작업자 호출. claude, agy도 같다
```

## 한계

- 대화 기록은 서버 메모리에만 있고, 작업자를 바꾸면 대화 내용은 넘어가지 않는다.
- 시안의 대화 이력 버튼, 파일 첨부, 프로젝트 전환은 구현하지 않았다.
- 실제 구독 사용량의 차감은 확인하지 않았다.
- Codex는 사용자의 `~/.codex/config.toml`을 따른다. 프록시를 설정했다면 그 경로를 거친다. 모델 목록에서는 `공급자/모델` 형태를 뺀다.
- agy는 로컬 앱에서도 파일을 읽을 수 있다. 카드에 적힌 문장이 지시로 작동하면 파일 내용이 카드에 들어갈 수 있다.
- 원격 서버는 사용자 한 명용이다. 로그인 세션은 메모리에 있어 재시작하면 다시 로그인한다.
- macOS에서만 확인했다. 원격 구성은 한 PC에서 Docker 이미지와 연결기로 확인했고, 인터넷에 배포해 보지는 않았다.
