# 연결 방식

| 대상 앱 | 방식 | 고칠 곳 |
| --- | --- | --- |
| 이미 로컬 서버가 있는 웹앱 | 그 서버에 런타임을 넣는다 | 기존 API를 `startApp`의 `api`로 넘긴다. 정적 파일과 `/ws`는 `startApp`이 맡는다 |
| 서버가 없는 웹앱(정적, SPA) | 로컬 서버를 추가하고 그 주소로 연다 | `example/local.ts`. 상태의 원본을 서버로 옮긴다 |
| Electron | main 프로세스나 자식 프로세스에서 런타임을 돌린다 | 화면은 IPC나 루프백 WS로 붙인다. renderer에서 CLI를 띄우지 않는다 |
| Tauri, Swift 등 Node가 아닌 앱 | Node 서버를 함께 넣고 자식 프로세스로 띄운다 | 아래 "데스크톱 앱". Tauri는 `templates/desktop-tauri`를 복사한다 |
| 인터넷에 올린 웹앱 | 원격 서버와 PC 연결기 | `example/relay.ts`, `example/connector.ts` |

기존 서버를 그대로 두고 싶으면 `startApp`이 하는 검사를 옮겨야 한다. Host와 Origin 검사가 빠지면 다른 웹사이트가 작업자를 조종하거나, 작업자가 읽을 글에 지시를 써 넣을 수 있다. 그래서 `api`로 넘긴 쓰기 요청도 다른 출처면 403을 낸다.

GUI로 연 앱은 로그인 셸의 PATH를 받지 않는다. `common.ts`의 `searchPath`가 흔한 설치 위치를 더하므로, CLI를 이름만으로 실행하지 않는다.

## 데스크톱 앱

- **상태와 명령을 Node 서버로 옮긴다.** 셸(Rust, Swift)에 있던 상태와 `invoke` 명령은 서버의 명령 함수가 되고, 화면은 서버가 보낸 상태를 그린다. 저장 파일의 위치와 형식은 그대로 두어 기존 데이터를 읽게 한다.
- **서버는 한 파일로 묶는다.** `esbuild server/index.ts --bundle --platform=node --format=esm --target=node20 --outfile=dist/server/index.mjs --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);"`. 배너가 없으면 CommonJS 의존성이 `require`를 찾지 못한다. `dist/server`와 `dist/web`을 번들 리소스로 넣는다.
- **Node는 둘 중 하나로 정한다.** 설치된 Node를 찾거나(앱이 작지만 Node가 필요하다), 실행 파일을 함께 넣는다(Tauri는 `externalBin`, 약 90MB 커진다). `templates/desktop-tauri/lib.rs`는 넣은 것을 먼저 쓰고 없으면 설치된 것을 찾는다.
- **셸은 서버를 바로 강제 종료하지 않는다.** 표준 입력을 닫고 기다리면 서버의 `closeOnExit`가 CLI를 정리한다. 셸이 강제 종료돼도 파이프가 닫혀 같은 정리가 돈다. 서버만 강제 종료되면 정리할 코드가 없어 Claude 프로세스가 한동안 남을 수 있다.
- **외부 링크는 시스템 브라우저로 넘긴다.** 웹뷰는 새 창 링크를 스스로 열지 않아 로그인 페이지가 뜨지 않는다.
- **포트를 다시 쓴다.** 실행할 때마다 포트가 바뀌면 화면의 출처가 달라져 `localStorage`가 사라진다. `savedPort`가 지난번 포트를 돌려준다.

## 원격 구성

PC가 바깥으로 WebSocket을 연다. PC에는 들어오는 포트가 없다. 앱 데이터와 도구 실행은 원격에 있고, 연결기는 CLI만 돌리며 도구 호출을 터널로 되돌린다.

- 원격 서버는 접속 키 로그인, 연결기는 별도 토큰을 쓴다. 두 값을 나눠야 화면 접속 권한으로 연결기를 사칭하지 못한다.
- 원격 서버는 지금 진행 중인 턴의 도구 호출만 실행한다.
- 연결기는 루프백이 아닌 `http`를 거절한다.
- 원격에서는 로그아웃을 받지 않고 이메일을 보내지 않는다. 로그인은 `AGENT_CHAT_REMOTE_LOGIN=1`일 때만 받는다. 이 검사는 원격이 아니라 연결기에 있어야 한다. 원격 서버는 믿을 수 없는 쪽이다.
- 배포는 공개 전환이므로 사용자 승인을 받는다. 두 프로세스를 한 PC에서 돌려 먼저 확인한다.
