# 런타임별 연결

2026-12-29에 Claude Code 2.1.358, codex-cli 0.179.0, agy 1.6.5로 확인했다. 인터페이스가 바뀔 수 있으므로 버전이 다르면 `--help`와 스키마(`codex app-server generate-json-schema --out <폴더>`)부터 본다.

| | Claude | Codex | agy |
| --- | --- | --- | --- |
| 연결 | Agent SDK `query`, 턴마다 실행하고 `resume` | `codex app-server` JSON-RPC | `agy acp` ACP |
| 도구 잠금 | `tools: []`, `settingSources: []`, `strictMcpConfig` | `environments: []`와 `LOCKDOWN` 설정 | 도구 목록을 줄이는 설정을 찾지 못함. 권한 요청만 거절 |
| 지침 | `systemPrompt` | `developerInstructions` | 첫 메시지 앞에 붙임 |
| 상태 | `claude auth status --json`(로그아웃이면 종료 코드 1) | `account/read` | 상태 명령이 없어 세션을 열어 봄 |
| 로그인 | `claude auth login --claudeai`, 코드 입력 | `account/login/start` | `agy acp --login`, 코드나 주소 입력 |
| 구독 확인 | init의 `apiKeySource` | `account.type`이 `chatgpt` | 확인할 값이 없음 |

## 함정

- **Codex는 잠그지 않으면 사용자의 앱 연결과 플러그인을 물려받는다.** 확인한 PC에서는 도구가 913개였고 잠근 뒤 24개였다. 사용자의 다른 MCP 서버는 `codex mcp list --json`에서 켜진 것만 끈다. 플러그인이 등록한 서버는 전송 방식을 함께 주지 않으면 설정 오류가 난다.
- **agy는 작업 폴더 밖의 파일을 권한 요청 없이 읽는다.** 막을 설정을 찾지 못했다. 로컬에서 켜 두면 앱 데이터에 숨은 지시로 파일이 읽힐 수 있다고 사용자에게 알린다.
- **agy는 사용자가 등록한 훅을 물려받는다.** `agy acp`가 사용자 훅의 프로세스(확인한 PC에서는 Python 두 개)를 띄우는 것을 보았다. 앱에서 끄는 방법은 찾지 못했다.
- **Codex는 턴이 도는 중에 SIGTERM을 받으면 십수 초 더 산다.** npm으로 설치한 codex는 래퍼가 본체를 자식으로 띄우므로 래퍼만 끄면 본체가 남는다. `RpcProcess.kill`이 프로세스 그룹에 신호를 보내고, 2초 뒤나 서버가 끝날 때 강제로 끈다.
- **Codex 로그인은 이 PC의 콜백 포트 하나를 함께 쓴다.** 두 곳에서 동시에 로그인하면 먼저 기다리던 쪽이 취소된다.
- **Codex 설정의 `openai_base_url` 같은 프록시는 그대로 따른다.** 구독 밖으로 갈 수 있으니 있으면 사용자에게 알린다. 모델 목록에서 `공급자/모델` 형태는 뺀다.
- **JSON-RPC 메시지의 `params`와 `result`는 없을 수 있다.** 필수로 검증하면 정상 응답을 버려 시작이 멈춘다.
- **로그인 확인용 app-server에도 잠금을 건다.** 빈 프로필에서 잠그지 않고 띄웠을 때 `git` 프로세스가 생기는 것을 보았다.
- **계정이 바뀌면 작업자를 새로 만든다.** 이전 계정으로 연 프로세스와 대화가 남는다.

## 남은 도구 확인

`example/audit.ts`를 복사하고 `notesApp()`을 앱의 어댑터로 바꾼다. 어댑터는 시험용 데이터로 연다. 작업자에게 묻지 말고 런타임의 출력으로 본다. 앱의 도구 기록에는 앱 도구만 남아서 내부 도구를 볼 수 없다. `npx tsx example/audit.ts claude|codex|agy`는 셸 실행과 작업 폴더 밖의 표시 파일 읽기를 시키고, 런타임이 보낸 원문에서 결과를 판단한다. Claude는 init의 도구 목록도 보여 준다. Codex와 agy는 전체 목록을 주지 않으므로 시킨 동작을 못 했다는 것까지만 확인된다. 원문에는 계정 정보가 섞일 수 있어 끝나면 지운다.

## 빈 프로필로 시험

사용자의 로그인을 건드리지 않고 로그인 흐름을 볼 때 쓴다. `CLAUDE_CONFIG_DIR`와 `CODEX_HOME`을 빈 폴더로 두고, agy는 `HOME`만 빈 폴더로 바꾸는 실행 파일을 만들어 `AGENT_CHAT_AGY_BIN`으로 지정한다. 끝나면 이 프로필만 로그아웃하고 폴더를 지운다.
