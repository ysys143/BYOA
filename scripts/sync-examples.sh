#!/bin/sh
# 스킬의 템플릿을 예시 앱의 복사본에 맞춘다. --check는 바꾸지 않고 다른 곳만 알린다.
set -eu
cd "$(dirname "$0")/.."
if [ "${1:-}" = "--check" ]; then
  copy() { diff -r "$1" "$2"; }
else
  copy() { if [ -d "$1" ]; then rsync -a --checksum --delete "$1/" "$2/"; else cp "$1" "$2"; fi; }
fi
copy templates/runtime/src examples/expenses/agent/src
copy templates/agent-chat.css examples/expenses/public/agent-chat.css
copy templates/ui-vanilla/agent-chat.js examples/expenses/public/agent-chat.js
copy templates/runtime/src examples/kanban/agent/runtime/src
copy templates/agent-chat.css examples/kanban/agent/agent-chat.css
copy templates/ui-react examples/kanban/agent/ui-react
copy templates/desktop-tauri/lib.rs examples/kanban/src-tauri/src/lib.rs
