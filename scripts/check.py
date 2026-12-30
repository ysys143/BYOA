#!/usr/bin/env python3
"""스킬의 규칙과 템플릿을 검사한다. --rules는 문서만, --self-test는 규칙을 지웠을 때 실패하는지 본다."""
from __future__ import annotations

import hashlib
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from typing import Callable

ROOT = pathlib.Path(__file__).resolve().parent.parent
# (이름, 파일, 규칙, 이유). 이유가 지워지면 다음 수정에서 규칙도 지워지므로 함께 본다.
CLAIMS = [
    ("도구 잠금", "SKILL.md", r"앱이 준 도구만", r"지시로 읽힐"),
    ("앱이 받는 승인", "SKILL.md", r"승인은 앱이", r"승인이 아니다"),
    ("버전 검사", "SKILL.md", r"읽은 버전", r"사용자가 같은 항목을"),
    ("토큰 미저장", "SKILL.md", r"토큰을 앱이나 브라우저에 저장하지 않는다", r"공식 CLI가"),
    ("API 키 제거", "SKILL.md", r"API 키 환경 변수", r"키로 과금"),
    ("원격 기본값", "SKILL.md", r"agy와 원격 로그인을 기본으로 끈다", r"다른 계정"),
    ("약관", "SKILL.md", r"약관부터 확인", r"허용하지 않는다"),
    ("연결기 쪽 검사", "references/topology.md", r"연결기에 있어야", r"믿을 수 없는"),
    ("승인 뒤 재확인", "references/tool-surface.md", r"버전을 다시 확인", r"기다리는 동안"),
    ("Codex 잠금", "references/runtimes.md", r"잠그지 않으면", r"물려받는다"),
    ("agy 파일 읽기", "references/runtimes.md", r"권한 요청 없이 읽는다", r"숨은 지시"),
    ("출처 검사", "references/topology.md", r"Host와 Origin 검사", r"지시를 써 넣을"),
    ("공용 저장소", "references/tool-surface.md", r"되돌리기는 `createStore`로", r"버전이 맞는다"),
    ("조합 중 Enter", "references/ux.md", r"isComposing", r"조합 중"),
]


def rules(read: Callable[[str], str]) -> list[str]:
    bad = []
    for name, file, rule, why in CLAIMS:
        # 규칙과 이유가 같은 줄(항목)에 있어야 한다.
        if not any(re.search(rule, line) and re.search(why, line) for line in read(file).splitlines()):
            bad.append(f"{file}: '{name}' 규칙이나 이유가 없다")
    body = read("SKILL.md")
    for ref in set(re.findall(r"`((?:references|templates|scripts)/[\w./-]+)`", body)):
        if not (ROOT / ref).exists():
            bad.append(f"SKILL.md가 없는 파일을 가리킨다: {ref}")
    css = read("templates/agent-chat.css")
    if css.count("{") != css.count("}") or css.count("\n}") != 1:
        bad.append("agent-chat.css의 괄호가 맞지 않거나 .agent-chat 밖에 규칙이 있다")
    description = re.search(r'^description: "(.*)"$', body, re.M)
    width = sum(2 if ord(c) > 0x1100 else 1 for c in description.group(1)) if description else 999
    if width > 100:
        bad.append(f"description이 {width}칸이다(최대 100)")
    return bad


def templates() -> bool:
    with tempfile.TemporaryDirectory() as tmp:
        work = pathlib.Path(tmp)
        shutil.copytree(ROOT / "templates", work, dirs_exist_ok=True, ignore=shutil.ignore_patterns("node_modules"))
        package = json.loads((work / "runtime/package.json").read_text())
        package["devDependencies"] |= {"react": "^19", "react-dom": "^19", "lucide-react": "^1", "@types/react": "^19", "@types/react-dom": "^19"}
        (work / "package.json").write_text(json.dumps(package))
        config = json.loads((work / "runtime/tsconfig.json").read_text())
        config["compilerOptions"] |= {"lib": ["es2023", "dom", "dom.iterable"], "jsx": "react-jsx"}
        config["include"] = ["ui-react"]
        (work / "tsconfig.json").write_text(json.dumps(config))

        def step(name: str, cwd: pathlib.Path, cmd: list[str]) -> bool:
            done = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, check=False)
            print(f"{'통과' if done.returncode == 0 else '실패'}: {name}")
            if done.returncode:
                print((done.stdout + done.stderr)[-3000:])
            return done.returncode == 0

        # 의존성이 같으면 앞서 설치한 것을 다시 쓴다. 하루가 지나면 새로 받아 최신 호환 버전으로 본다.
        key = hashlib.sha256((work / "package.json").read_bytes()).hexdigest()[:16]
        cache = pathlib.Path(tempfile.gettempdir()) / f"byoa-skill-{key}"
        done = cache / "done"
        if not done.exists() or time.time() - done.stat().st_mtime > 86400:
            fresh = pathlib.Path(tempfile.mkdtemp(prefix="byoa-skill-install-"))
            shutil.copy(work / "package.json", fresh)
            if not step("설치", fresh, ["npm", "install", "--silent", "--no-audit", "--no-fund"]):
                return False
            (fresh / "done").touch()
            shutil.rmtree(cache, ignore_errors=True)
            fresh.replace(cache)
        (work / "node_modules").symlink_to(cache / "node_modules")
        # 설치 뒤의 단계는 서로 기다릴 필요가 없다.
        steps = [
            ("런타임 타입 검사", work / "runtime", ["npx", "tsc", "--noEmit"]),
            ("화면 타입 검사", work, ["npx", "tsc", "--noEmit"]),
            ("시험", work / "runtime", ["npm", "test", "--silent"]),
            ("바닐라 패널 문법", work, ["node", "--check", "ui-vanilla/agent-chat.js"]),
        ]
        with ThreadPoolExecutor() as pool:
            return all(list(pool.map(lambda s: step(*s), steps)))


def read(file: str) -> str:
    return (ROOT / file).read_text()


def main() -> int:
    if "--self-test" in sys.argv:
        missed = []
        for name, file, rule, why in CLAIMS:
            for pattern in (rule, why):

                def cut(f: str, target: str = file, p: str = pattern) -> str:
                    return re.sub(p, "", read(f)) if f == target else read(f)

                if not any(name in b for b in rules(cut)):
                    missed.append(name)
        print("놓친 변이:", missed or "없음", f"(변이 {len(CLAIMS) * 2}개)")
        return 1 if missed else 0
    bad = rules(read)
    print("\n".join(bad) if bad else f"통과: 규칙 {len(CLAIMS)}개")
    ok = "--rules" in sys.argv or templates()
    return 0 if ok and not bad else 1


sys.exit(main())
