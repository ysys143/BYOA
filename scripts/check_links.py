"""커밋 대상 마크다운의 상대 링크가 실제 파일을 가리키는지 본다."""
import pathlib
import re
import subprocess
import sys

command = ["git", "ls-files", "-co", "--exclude-standard", "*.md"]
files = subprocess.run(command, capture_output=True, text=True, check=True).stdout.splitlines()
bad = []
for name in files:
    path = pathlib.Path(name)
    if not path.exists():
        continue
    for link in re.findall(r"\]\(([^)\s]+)\)", path.read_text()):
        target = link.split("#")[0]
        if target and not re.match(r"[a-z]+:", target) and not (path.parent / target).exists():
            bad.append(f"{name}: {link}")
print("\n".join(bad) or f"문서 {len(files)}개의 링크가 모두 맞다")
sys.exit(bool(bad))
