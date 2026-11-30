# 다음 세션 인계

## 시작
AGENTS.md → CONSTITUTION.md → ARCHITECTURE.md → API.md → PROGRESS.md → ADR-0003/0004를 읽는다.
현재 브랜치/커밋/작업 트리와 열린 PR을 확인한다. E1은 work/egovframe-proof-20261130이며
PR #3의 S1 브랜치를 기반으로 한다. main의 S0, PR #3의 S1, E1 후속 브랜치를 혼동하지 않는다.
`npm ci --ignore-scripts && npm run check`를 실행하고 해당 SHA의 CI 결과를 확인한다.
ADR-0003은 여전히 공개 API 검토 제안이다. 세부 API 승인을 임의로 기록하거나 자동 병합하지 않는다.

## 완료한 후속 단위
Workbench에 스키마 검증과 입력 초안을 연결했다. TextDraft/members/workbench는 예제 내부 모듈이며
새로운 공개 프레임워크 API나 별도 업무 저장소가 아니다. core/data 소스는 이번에 바꾸지 않았다.
입력은 초안, Enter/blur는 검사 후 반영, Escape는 칸 초안 취소, 변경 취소는 전체 기준 복구다.
오류 초안만 존재할 때도 취소 가능하다. 조합 중에는 커밋/전체 명령을 보류한다.
오류 칸으로 포커스를 이동해도 다른 초안을 부수적으로 반영하지 않도록 회귀 검사를 추가했다.

## 이전 S1 검증 기록
기준 97개 → S1의 119개 Node 검사 통과. 메모리 Chromium DOM 검사 27개 통과.
Enter/Tab/Escape·오류 후 포커스 이동·전체 취소와 390px 레이아웃을 추가 확인했다.
환경/명령/실제 URL과 메모리 로딩의 차이는 `verification/S1-workbench.md`에 있다.
브라우저 관리 정책의 ERR_BLOCKED_BY_ADMINISTRATOR를 우회하지 않았다. 실제 URL과 실물 Windows IME는
여전히 이슈 #1의 미완료 영역이다. `/tests/workbench.html`에서 같은 27개 DOM 검사를 재실행할 수 있다.

## 다음 한정된 구현 후보 — 제품 목표 재정렬
소유자가 기획 대조 후 eGovFrame 실증 우선 방향을 지시했다. PRODUCT/ROADMAP/ADR-0005를 먼저 읽는다.
E1: examples/egovframe의 실제 공개 게시판 조회와 고정 DTO/안전한 개발 GET 프록시를 구현했다.
로컬 152개 검사 통과. `eGovFrame read integration` 워크플로 결과/egov-read-proof artifact를 먼저 확인한다.
공식 백엔드 8194e048/JDK17을 그대로 빌드한다. 실패한 환경·의존성 문제를 mock 성공으로 대체하지 않는다.

다음 핵심은 E2/E3: 인증·수정·저장 한 화면. 공식 로그인/쿠키/CSRF/multipart API와 권한 실패를
고정 커밋의 소스로 확인한다. 현재 읽기 프록시에 쿠키/쓰기부터 무작정 붙이지 않는다.
저장 요청 스냅샷/재편집 보존 계약부터 설계하고, 실제 공식 서버로 저장 후 재조회를 검증한다.
실제 URL 브라우저 자동 검증도 제품 게이트로 유지한다. 전체 Grid가 끝날 때까지 서버를 미루지 않는다.
N1은 지원할 Nexacro 버전/NRE·WRE/OS/origin/인증 환경 확보부터, K1은 기준 KRDS 버전/요구사항 매핑부터 진행한다.
미확보 호스트를 추측해 호환 완료라고 기록하지 않는다. 한 번에 여러 공개 API를 확장하지 않는다.

## 주의
- 문자열 길이는 UTF-16 기준, 공백 자동 제거·금액 소수·날짜·enum·교차 열 검증은 아직 없다.
- TextDraft는 미반영 값만 가진다. 업무 값/원본은 Dataset에서 읽는다.
- 정상 사용자 blur는 즉시 Dataset에 반영하므로 전체 폼의 원자적 일괄 반영이라고 부르지 않는다.
- notification 오류는 이미 변경된 상태다. 같은 입력/삽입을 자동 재시도하지 않는다.
- acceptChanges는 서버 저장이 아니고 서버 경쟁 응답/부분 승인 계약도 아직 없다.
- 새 모듈은 루프백 개발 서버 allowlist와 HTTP import 그래프 검사에 포함해야 한다.
- 무의존성·테스트 통과를 상용 품질/접근성 인증/대용량 성능으로 표현하지 않는다.
