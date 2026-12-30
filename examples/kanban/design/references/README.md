# 디자인 레퍼런스 (2026-12-29 수집)

이미지는 각 제품의 공개 자료이며 내부 참고용이다. 앱에 포함하거나 재배포하지 않는다. 저장소에도 커밋하지 않으므로, 필요하면 출처에서 다시 받는다.

| 파일 | 출처 | 가져올 점 |
| --- | --- | --- |
| vibe-kanban-overview.png | https://github.com/BloopAI/vibe-kanban | 보드 왼쪽, 작업자 대화 패널 오른쪽. 열 머리의 색 점, 패널 하단의 모델 선택·중지·대기 |
| vibe-kanban-workspace.png | 같은 저장소 | 대화 흐름 안에서 도구 실행을 한 줄로 접어 표시 |
| plane-agent-board.jpg | https://plane.so/ | 밝은 배경, 열 배경 틴트, 카드의 ID·제목·속성 칩 |
| linear-feature.png | https://linear.app/ | 어두운 화면, 공급자·모델 선택 메뉴, "Worked for N minutes" 요약 |
| linear-agent-1.png | https://linear.app/agents | 입력창에서 대상을 멘션으로 지정 |
| linear-agent-2.png | https://linear.app/agents | 담당자 아래에 작업자를 종속 표시 |
| dribbble-kanban.png | https://dribbble.com/search/kanban-board-desktop-app | 좌측 내비게이션과 보드의 밝은 배치 |

## 디자인 방향

- 라이트와 다크 두 테마를 제공하고 시스템 설정을 기본값으로 한다. 채팅으로도 테마를 바꿀 수 있게 한다.
- 데스크톱 2단 구성: 보드와 오른쪽 채팅 패널(380px 안팎).
- 카드에는 ID, 제목, 라벨, 마감일만 둔다. Plane의 속성 칩 전체는 가져오지 않는다.
- 선택한 카드는 테두리로 표시하고 입력창 위에 "선택 3장" 칩으로 보여 준다.
- 작업자 전환(Claude, Codex, agy)은 채팅 패널 머리에 둔다.
- 도구 실행은 한 줄로 접고, 삭제 같은 파괴적 명령은 승인 카드로 표시한다.
- 작업자가 바꾼 카드는 잠깐 강조하고 "되돌리기"를 제공한다.
