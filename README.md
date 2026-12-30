# BYOA (Bring Your Own Agent)

BYOA is an agent skill that adds an AI chat side panel to an app. The app doesn't supply a model. Users bring the agent they already subscribe to and control the app by chatting with it, without leaving the app.

The agent is Claude Code, Codex, or agy (Antigravity CLI), running on the user's own computer under their subscription. No API keys are used.

## Install

```bash
scripts/install.sh ~/.claude/skills    # Claude Code
scripts/install.sh ~/.agents/skills    # Codex
```

Open your agent in the target app's folder and ask it to "add an AI chat to this app", or call the skill directly with `/byoa` (`$byoa` in Codex). To run the finished app, you need Node.js 20 or later and at least one of `claude`, `codex`, or `agy` installed and signed in.

The skill's instructions and the panel's default text are in Korean.

## What the skill does

[`SKILL.md`](SKILL.md) walks your agent through the whole job: inspect the app, choose how to connect it, design the tools, wire up the runtimes, build the panel, and verify the result. The skill comes with code to copy into the app, and it works with any kind of app whose source you can change.

```text
Panel (app UI) ── App server (state, tools, approval, undo) ── CLI (claude, codex, agy)
                      └── MCP server exposing only app tools ◄──────┘
```

- The agent gets only the app's tools. Runtime settings turn off the shell, files, web, and any other tools the user has connected, with the exceptions listed under [Limitations](#limitations).
- The app itself asks the user to approve actions such as deletion. Users can undo each of the agent's changes from the panel.
- Users start sign-in from the panel, but the official CLI keeps the tokens. The app and the browser never receive them.
- The skill covers local web apps, desktop apps, and remote web apps. For a remote web app, a connector on the user's computer opens an outbound connection to the server.

## Limitations

- agy reads files outside its working folder without asking, and we found no setting that prevents it. The panel shows a warning, and remote setups leave agy off by default.
- Codex keeps a few internal tools that we could not turn off, such as planning and image generation.
- BYOA is meant for your own subscription on your own computer. Before you distribute a product built with it, check each provider's terms. Anthropic [does not permit](https://code.claude.com/docs/en/legal-and-compliance) third-party developers to offer claude.ai login in their apps or to route requests through users' subscription credentials on their behalf.
- The OAuth consent screen opens in the system browser.
- We tested it on macOS on 2026-12-29 with Claude Code 2.1.358, codex-cli 0.179.0, and agy 1.6.5.

## Example apps

Two apps show the chat panel in use. Each has its own README, in Korean, that explains how to run it and how it is built. The skill works without them, and the installer doesn't copy them.

| Example | Stack | What it shows |
| --- | --- | --- |
| [Kanban board](examples/kanban/README.md) | React, TypeScript, Tauri | Local web app, desktop app, and remote server with a connector on the user's computer |
| [Expense tracker](examples/expenses/README.md) | Plain JavaScript UI, no framework or bundler | A panel added to an existing app with the skill |

## Repository layout

The repository root is the skill folder.

| Path | Contents |
| --- | --- |
| `SKILL.md`, `references/` | The skill's procedure and detailed guidance |
| `templates/` | Runtime, panel, and Tauri shell code to copy into an app |
| `examples/` | Example apps |
| `scripts/` | `install.sh` installs the skill, `sync-examples.sh` copies the templates into the example apps, `check.sh` runs every check, `check.py` checks the skill |

The installer copies only `SKILL.md`, `LICENSE`, `references/`, `templates/`, and `scripts/check.py`.

## Development

Edit the skill here, not in an installed copy. To run every check, install [Ruff](https://docs.astral.sh/ruff/), run `npm install` in both example apps and in `templates/runtime` (add `--no-package-lock` there), and then run:

```bash
scripts/check.sh
```

Both example apps contain copies of the templates. After you change a template, run `scripts/sync-examples.sh` to update the copies. The check fails if they differ.

## License

[MIT](LICENSE)
