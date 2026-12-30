#!/bin/sh
# 스킬과 예시 앱을 모두 검사한다. 예시 앱마다 npm install을 먼저 해 둔다. ruff가 필요하다.
set -u
cd "$(dirname "$0")/.."
out=$(mktemp -d)
run() { # 이름, 폴더, 명령...
  name=$1; dir=$2; shift 2
  (cd "$dir" && "$@") >"$out/$name.log" 2>&1 && echo "통과: $name" || { echo "실패: $name"; tail -30 "$out/$name.log"; touch "$out/failed"; }
}
run 스킬 . python3 scripts/check.py &
run 스킬-변이 . python3 scripts/check.py --self-test &
run 템플릿-일치 . scripts/sync-examples.sh --check &
run 가계부-타입 examples/expenses npm run -s typecheck &
run 가계부-린트 examples/expenses npm run -s lint &
run 가계부-시험 examples/expenses npm test &
run 칸반-타입 examples/kanban npm run -s typecheck &
run 칸반-린트 examples/kanban npm run -s lint &
run 칸반-시험 examples/kanban npm test &
run 파이썬-린트 . ruff check &
run 문서-링크 . python3 scripts/check_links.py &
wait
[ ! -e "$out/failed" ]
