# BYOA (Bring Your Own Agent)

[English](README.md) | 한국어

> **이미 구독 중인 에이전트로 내 앱에 AI 채팅 패널을 붙입니다.**

[빠른 시작](#빠른-시작) · [예시 앱](#예시-앱) · [작동 방식](#작동-방식) · [한계](#한계) · [블로그 글](https://jaesolshin.com/posts/byoa-bring-your-own-agent-chat-panel/ko/)

BYOA는 코딩 에이전트용 스킬입니다. 에이전트에게 앱에 AI 채팅을 붙여 달라고 하면, 채팅으로 앱을 조작할 수 있는 사이드 패널을 만들어 줍니다. 패널은 사용자의 PC에서 본인 구독으로 Claude Code, Codex, agy(Antigravity CLI)를 실행하므로 앱에 API 키가 필요하지 않습니다.

| 칸반 보드 | 가계부 |
| --- | --- |
| ![칸반 보드의 채팅 패널에서 Claude가 카드 두 장을 옮긴 뒤 다른 카드의 삭제 승인을 기다리는 화면](examples/kanban/screenshot.png) | ![가계부의 채팅 패널에서 Codex가 지출 삭제 승인을 기다리는 화면](examples/expenses/screenshot.png) |

## TL;DR

코딩 에이전트(Claude Code 또는 Codex)에게 다음 문구를 붙여 넣으면 스킬을 설치합니다.

```text
https://github.com/ysys143/BYOA 를 클론하고 scripts/install.sh로 byoa 스킬을 설치해 줘.
Claude Code용은 ~/.claude/skills, Codex용은 ~/.agents/skills에 설치하면 돼.
```

그다음 앱 폴더에서 새 세션을 열고 요청합니다.

```text
이 앱에 AI 채팅을 붙여 줘.
```

## 장점

- **API 키가 필요 없습니다.** 이미 쓰고 있는 구독으로 동작합니다. 로그인은 패널에서 시작할 수 있고, 토큰은 공식 CLI가 보관합니다.
- **에이전트를 고를 수 있습니다.** 패널에서 Claude Code, Codex, agy를 바꿔 가며 씁니다.
- **채팅으로 앱을 조작합니다.** 에이전트는 화면과 같은 명령으로 앱을 바꾸고, 결과가 화면에 바로 나타납니다.
- **승인하고 되돌릴 수 있습니다.** 삭제 같은 작업은 앱이 직접 승인을 받고, 에이전트가 바꾼 내용은 패널에서 하나씩 되돌릴 수 있습니다.
- **에이전트는 앱의 도구만 씁니다.** 셸, 파일, 웹과 그 밖에 연결된 도구는 런타임 설정으로 끕니다. 예외는 [한계](#한계)에 정리했습니다.

## 빠른 시작

### 1. 스킬 설치

```bash
git clone https://github.com/ysys143/BYOA.git
cd BYOA
scripts/install.sh ~/.claude/skills    # Claude Code
scripts/install.sh ~/.agents/skills    # Codex
```

### 2. 앱에 패널 붙이기

앱 폴더에서 에이전트를 열고 "이 앱에 AI 채팅을 붙여 줘"라고 요청합니다. Claude Code에서는 `/byoa`, Codex에서는 `$byoa`로 스킬을 직접 부를 수도 있습니다.

소스를 고칠 수 있는 앱이라면 어디에나 쓸 수 있습니다. 에이전트는 스킬의 안내에 따라 앱을 조사하고, 연결 방식을 고르고, 도구를 설계하고, 에이전트를 연결하고, 패널을 만든 뒤 결과를 검증합니다. 스킬의 안내문과 패널의 기본 문구는 한국어입니다.

### 3. 앱 실행

Node.js 20 이상이 필요하고, `claude`, `codex`, `agy` 중 하나 이상이 설치되어 로그인된 상태여야 합니다.

## 예시 앱

실행 방법과 구조는 각 예시 앱의 README에 있습니다.

| 예시 | 기술 | 보여 주는 것 |
| --- | --- | --- |
| [칸반 보드](examples/kanban/README.md) | React, TypeScript, Tauri | 로컬 웹앱, 데스크톱 앱, 원격 웹앱에 붙인 패널 |
| [가계부](examples/expenses/README.md) | 프레임워크와 번들러가 없는 JavaScript 화면 | 이미 있던 앱에 스킬로 붙인 패널 |

## 작동 방식

```text
패널(앱 화면) ── 앱 서버(상태, 도구, 승인, 되돌리기) ── CLI(claude, codex, agy)
                     └── 앱 도구만 제공하는 MCP 서버 ◄──────┘
```

1. 패널에 요청을 입력하면 앱 서버가 PC에 있는 CLI로 전달합니다.
2. 에이전트가 MCP 서버를 통해 앱의 도구를 호출합니다.
3. 앱 서버가 도구를 실행합니다. 필요하면 사용자의 승인을 받고, 되돌릴 수 있도록 변경 내용을 기록합니다.

CLI는 항상 사용자의 PC에서 실행되므로 앱의 종류에 따라 연결 방식이 다릅니다.

| 앱 | 연결 방식 |
| --- | --- |
| 로컬 웹앱 | 앱 서버가 CLI를 실행합니다 |
| 데스크톱 앱 | 데스크톱 앱이 앱 서버를 로컬에서 실행하고, 앱 서버가 CLI를 실행합니다 |
| 원격 웹앱 | 사용자 PC의 연결기가 서버로 나가는 연결을 열고 CLI를 실행합니다 |

## 한계

**BYOA는 본인 PC에서 본인 구독으로 쓰는 용도입니다.** BYOA로 만든 제품을 배포하려면 먼저 각 공급자의 약관을 확인해야 합니다. Anthropic은 제3자 개발자가 앱에 claude.ai 로그인을 제공하거나, 사용자를 대신해 구독 자격 증명으로 요청을 보내는 것을 [허용하지 않습니다](https://code.claude.com/docs/en/legal-and-compliance).

- **agy는 작업 폴더 밖의 파일을 승인 없이 읽을 수 있습니다.** 이를 막는 설정은 찾지 못했습니다. 패널에 경고가 나오고, 원격 구성에서는 agy가 기본으로 꺼져 있습니다.
- **Codex에는 끌 수 없는 내부 도구가 몇 가지 남습니다.** 계획과 이미지 생성 도구 등입니다.
- **OAuth 동의 화면은 시스템 브라우저에서 열립니다.** 패널 안에서는 열리지 않습니다.
- **macOS에서만 시험했습니다.** 2026-12-29에 Claude Code 2.1.358, codex-cli 0.179.0, agy 1.6.5로 확인했습니다.

## 개발

스킬은 설치된 사본이 아니라 이 저장소에서 고칩니다.

<details>
<summary>저장소 구조</summary>

저장소 루트가 스킬 폴더입니다.

| 경로 | 내용 |
| --- | --- |
| `SKILL.md`, `references/` | 스킬의 절차와 세부 안내 |
| `templates/` | 앱에 복사할 런타임, 패널, Tauri 셸 코드 |
| `examples/` | 예시 앱. 없어도 스킬은 동작합니다 |
| `scripts/install.sh` | 스킬 설치 |
| `scripts/sync-examples.sh` | 템플릿을 예시 앱에 복사 |
| `scripts/check.sh` | 모든 검사 실행 |
| `scripts/check.py` | 스킬 검사 |

설치 스크립트는 `SKILL.md`, `LICENSE`, `references/`, `templates/`, `scripts/check.py`만 복사합니다.

</details>

<details>
<summary>검사 실행</summary>

[Ruff](https://docs.astral.sh/ruff/)를 설치하고, 두 예시 앱과 `templates/runtime`에서 `npm install`을 실행합니다. `templates/runtime`에서는 `--no-package-lock`을 붙입니다. 그다음 아래 명령을 실행합니다.

```bash
scripts/check.sh
```

두 예시 앱에는 템플릿의 사본이 들어 있습니다. 템플릿을 고친 뒤에는 `scripts/sync-examples.sh`로 사본을 갱신합니다. 사본이 템플릿과 다르면 검사가 실패합니다.

</details>

## 라이선스

[MIT](LICENSE)

## 피드백

[이슈](https://github.com/ysys143/BYOA/issues), 제안, PR을 환영합니다.
