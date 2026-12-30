#!/bin/sh
# 이 리포에서 스킬에 필요한 파일만 복사한다. 사용법: scripts/install.sh [--force] <스킬 폴더>...
# 예: scripts/install.sh ~/.agents/skills   (Codex)
#     scripts/install.sh ~/.claude/skills   (Claude Code)
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
force=
if [ "${1:-}" = "--force" ]; then force=1; shift; fi
[ $# -gt 0 ] || { sed -n '2,4p' "$0"; exit 2; }
skill=$(mktemp -d)
trap 'rm -rf "$skill"' EXIT
mkdir "$skill/scripts"
rsync -a --exclude node_modules "$root/SKILL.md" "$root/LICENSE" "$root/references" "$root/templates" "$skill/"
cp -p "$root/scripts/check.py" "$skill/scripts/"
for target in "$@"; do
  dest="$target/byoa"
  # 설치한 쪽에서 고친 내용을 말없이 지우지 않는다.
  if [ -e "$dest" ] && [ -z "$force" ] && ! diff -r -x .agents-skill-source "$skill" "$dest" >/dev/null; then
    echo "내용이 다릅니다. 확인한 뒤 --force로 덮어쓰세요: $dest" >&2
    diff -rq -x .agents-skill-source "$skill" "$dest" >&2 || true
    exit 1
  fi
  mkdir -p "$dest"
  rsync -a --delete --exclude node_modules --exclude __pycache__ --exclude .agents-skill-source "$skill/" "$dest/"
  echo "설치함: $dest"
done
