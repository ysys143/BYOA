# BYOA (Bring Your Own Agent)

English | [한국어](README_ko.md)

> **Add an AI chat panel to your app, powered by the agent you already subscribe to.**

[Quick start](#quick-start) · [Example apps](#example-apps) · [How it works](#how-it-works) · [Limitations](#limitations) · [Blog post](https://jaesolshin.com/posts/byoa-bring-your-own-agent-chat-panel/)

BYOA is a skill for coding agents. Ask your agent to add an AI chat to your app, and it builds a side panel where you control the app by chatting. The panel runs Claude Code, Codex, or agy (Antigravity CLI) on your own computer under your own subscription, so the app needs no API key.

| Kanban board | Expense tracker |
| --- | --- |
| ![Kanban board with a chat panel, where Claude has moved two cards and is waiting for approval to delete one](examples/kanban/screenshot.png) | ![Expense tracker with a chat panel, where Codex is waiting for approval to delete an expense](examples/expenses/screenshot.png) |

## TL;DR

Give this prompt to your coding agent (Claude Code or Codex) to install the skill:

```text
Clone https://github.com/ysys143/BYOA and install the byoa skill with scripts/install.sh,
into ~/.claude/skills for Claude Code and ~/.agents/skills for Codex.
```

Then open a new session in your app's folder and ask:

```text
Add an AI chat to this app.
```

## What you get

- **No API key.** The panel uses the subscription you already have. You can start sign-in from the panel, and the official CLI keeps the tokens.
- **A choice of agents.** Switch between Claude Code, Codex, and agy in the panel.
- **Control by chat.** The agent changes the app through the same commands as the UI, and the screen updates right away.
- **Approval and undo.** The app itself asks before actions such as deletion, and you can undo each of the agent's changes from the panel.
- **Only the app's tools.** Runtime settings turn off the shell, files, web, and other connected tools, with the exceptions listed under [Limitations](#limitations).

## Quick start

### 1. Install the skill

```bash
git clone https://github.com/ysys143/BYOA.git
cd BYOA
scripts/install.sh ~/.claude/skills    # Claude Code
scripts/install.sh ~/.agents/skills    # Codex
```

### 2. Add the panel to your app

Open your agent in the app's folder and ask it to "add an AI chat to this app". You can also call the skill directly with `/byoa` in Claude Code or `$byoa` in Codex.

The skill works with any app whose source you can change. It takes your agent through the whole job: inspect the app, choose how to connect it, design the tools, wire up the agents, build the panel, and verify the result. The skill's instructions and the panel's default text are in Korean.

### 3. Run the app

You need Node.js 20 or later and at least one of `claude`, `codex`, or `agy` installed and signed in.

## Example apps

Each example has its own README, in Korean, that explains how to run it and how it is built.

| Example | Stack | What it shows |
| --- | --- | --- |
| [Kanban board](examples/kanban/README.md) | React, TypeScript, Tauri | The panel in a local web app, a desktop app, and a remote web app |
| [Expense tracker](examples/expenses/README.md) | Plain JavaScript UI, no framework or bundler | A panel added to an existing app with the skill |

## How it works

```text
Panel (app UI) ── App server (state, tools, approval, undo) ── CLI (claude, codex, agy)
                      └── MCP server exposing only app tools ◄──────┘
```

1. You type a request in the panel, and the app server passes it to the CLI on your computer.
2. The agent calls the app's tools through the MCP server.
3. The app server runs each tool, asks for your approval when needed, and records the change so you can undo it.

The CLI always runs on the user's computer, so the setup depends on the kind of app:

| App | How it connects |
| --- | --- |
| Local web app | The app server starts the CLI |
| Desktop app | The desktop app runs the app server locally, which starts the CLI |
| Remote web app | A connector on the user's computer opens an outbound connection to the server and runs the CLI |

## Limitations

**BYOA is meant for your own subscription on your own computer.** Before you distribute a product built with it, check each provider's terms. Anthropic [does not permit](https://code.claude.com/docs/en/legal-and-compliance) third-party developers to offer claude.ai login in their apps or to route requests through users' subscription credentials on their behalf.

- **agy can read files outside its working folder without asking.** We found no setting that prevents it. The panel shows a warning, and remote setups leave agy off by default.
- **Codex keeps a few internal tools** that we could not turn off, such as planning and image generation.
- **The OAuth consent screen** opens in the system browser, not in the panel.
- **Tested on macOS only**, on 2026-12-29, with Claude Code 2.1.358, codex-cli 0.179.0, and agy 1.6.5.

## Development

Edit the skill in this repository, not in an installed copy.

<details>
<summary>Repository layout</summary>

The repository root is the skill folder.

| Path | Contents |
| --- | --- |
| `SKILL.md`, `references/` | The skill's procedure and detailed guidance |
| `templates/` | Runtime, panel, and Tauri shell code to copy into an app |
| `examples/` | Example apps. The skill works without them |
| `scripts/install.sh` | Installs the skill |
| `scripts/sync-examples.sh` | Copies the templates into the example apps |
| `scripts/check.sh` | Runs every check |
| `scripts/check.py` | Checks the skill |

The installer copies only `SKILL.md`, `LICENSE`, `references/`, `templates/`, and `scripts/check.py`.

</details>

<details>
<summary>Running the checks</summary>

Install [Ruff](https://docs.astral.sh/ruff/), run `npm install` in both example apps and in `templates/runtime` (add `--no-package-lock` there), and then run:

```bash
scripts/check.sh
```

Both example apps contain copies of the templates. After you change a template, run `scripts/sync-examples.sh` to update the copies. The check fails if they differ.

</details>

## License

[MIT](LICENSE)

## Feedback

[Issues](https://github.com/ysys143/BYOA/issues), suggestions, and pull requests are welcome.
