# 다음 세션 인계

## 시작
AGENTS.md → CONSTITUTION.md → ARCHITECTURE.md → API.md → PROGRESS.md → ADR-0003/0004를 읽는다.
현재 브랜치/커밋/작업 트리와 PR #3을 확인한다. main의 S0와 기능 브랜치의 S1을 혼동하지 않는다.
`npm ci --ignore-scripts && npm run check`를 실행하고 해당 SHA의 CI 결과를 확인한다.
ADR-0003은 여전히 공개 API 검토 제안이다. 세부 API 승인을 임의로 기록하거나 자동 병합하지 않는다.

## 완료한 후속 단위
Workbench에 스키마 검증과 입력 초안을 연결했다. TextDraft/members/workbench는 예제 내부 모듈이며
새로운 공개 프레임워크 API나 별도 업무 저장소가 아니다. core/data 소스는 이번에 바꾸지 않았다.
입력은 초안, Enter/blur는 검사 후 반영, Escape는 칸 초안 취소, 변경 취소는 전체 기준 복구다.
오류 초안만 존재할 때도 취소 가능하다. 조합 중에는 커밋/전체 명령을 보류한다.
오류 칸으로 포커스를 이동해도 다른 초안을 부수적으로 반영하지 않도록 회귀 검사를 추가했다.

## 검증 기록
기준 97개 → 현재 119개 Node 검사 통과. 메모리 Chromium DOM 검사 27개 통과.
Enter/Tab/Escape·오류 후 포커스 이동·전체 취소와 390px 레이아웃을 추가 확인했다.
환경/명령/실제 URL과 메모리 로딩의 차이는 `verification/S1-workbench.md`에 있다.
브라우저 관리 정책의 ERR_BLOCKED_BY_ADMINISTRATOR를 우회하지 않았다. 실제 URL과 실물 Windows IME는
여전히 이슈 #1의 미완료 영역이다. `/tests/workbench.html`에서 같은 27개 DOM 검사를 재실행할 수 있다.

## 다음 한정된 구현 후보
실제 URL 브라우저 CI를 재현 가능하게 만드는 테스트 도구 경계를 먼저 검토한다.
현재 브라우저 검사는 저장소에 있지만 `npm run check`는 Node/타입/HTTP 검사만 수행한다.
CI에서 browser suite가 자동 실행된 것처럼 보고하지 않는다. 실물 IME는 브라우저 자동화와 별개다.
그 이후에는 업무 데이터의 숫자/nullable 입력 편집 계약 하나만 설계해 기존 TextDraft와 비교한다.
여러 새 UI 체계를 추가하거나 Grid/Transaction/IDE를 동시에 만들지 않는다.

## 주의
- 문자열 길이는 UTF-16 기준, 공백 자동 제거·금액 소수·날짜·enum·교차 열 검증은 아직 없다.
- TextDraft는 미반영 값만 가진다. 업무 값/원본은 Dataset에서 읽는다.
- 정상 사용자 blur는 즉시 Dataset에 반영하므로 전체 폼의 원자적 일괄 반영이라고 부르지 않는다.
- notification 오류는 이미 변경된 상태다. 같은 입력/삽입을 자동 재시도하지 않는다.
- acceptChanges는 서버 저장이 아니고 서버 경쟁 응답/부분 승인 계약도 아직 없다.
- 새 모듈은 루프백 개발 서버 allowlist와 HTTP import 그래프 검사에 포함해야 한다.
- 무의존성·테스트 통과를 상용 품질/접근성 인증/대용량 성능으로 표현하지 않는다.
