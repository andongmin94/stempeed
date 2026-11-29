# 다음 세션 인계

## 시작
`AGENTS.md` → `CONSTITUTION.md` → `ARCHITECTURE.md` → `API.md` → `PROGRESS.md` → ADR-0003 순서로 읽는다.
현재 브랜치·커밋·열린 PR·작업 트리를 확인한다. S1 기능 브랜치와 main을 혼동하거나 중복 구현하지 않는다.
`npm ci --ignore-scripts && npm run check`를 실행한다. 원격 CI는 해당 PR/SHA의 Checks를 확인한다.

## 이번 단위
선택적 열 스키마, defineSchema/InferSchema, parse/parseRows/parsePatch, 구조화된 검증 오류를 구현했다.
Dataset 생성·삽입·수정·교체에 선택적으로 적용한다. 기존 호출과 단일 업무 상태 소유권은 유지한다.
기존 44개 테스트를 보존한 채 전체 97개 로컬 검사 및 타입 계약이 통과했다.
정확한 방법·환경 제약은 `verification/S1-schema.md`에 있다. 외부 런타임 의존성 및 타 프로젝트 코드 이식은 없다.
ADR-0003은 검토 제안이다. PR의 공개 API 검토 상태를 임의로 승인 완료로 바꾸지 않는다.

## 남은 검증
실제 URL 브라우저 탐색은 Chromium 관리 정책의 ERR_BLOCKED_BY_ADMINISTRATOR로 다시 차단되었다.
정책을 변경하거나 주소를 바꿔 우회하지 않았다. Node HTTP 모듈 그래프 검사는 통과했지만 E2E와 다르다.
정상 개발 환경의 실제 브라우저 실행 및 Windows 한글 IME는 이슈 #1/VERIFICATION.md를 따른다.

## 다음 한정된 구현 후보
**Workbench 한 화면에 스키마 오류 표시와 편집 초안 처리**를 연결한다.
기존 화면을 스키마로 바꾸기 전에 빈 입력·한글 조합 중 문자열·실패한 편집의 초안을 어디에 둘지 정한다.
확정된 업무 값은 Dataset에만 두고, 입력 중 문자열·검증 메시지는 UI 지역 상태로 유지한다.
실패 시 원본 값·포커스 보존, aria-invalid/설명 연결, 오류 해제, Enter/Tab/취소 동작을 브라우저에서 검증한다.
렌더러·대용량 Grid·Transaction·IDE를 동시에 확장하지 않는다.

## 주의
- nullable은 열 생략 허용이 아니다. default는 완전한 행의 누락 키에만 적용하며 patch에는 미적용이다.
- integer는 안전 정수만 허용한다. decimal·날짜 형식·교차 열·비동기 validator는 미지원이다.
- DatasetValidationError.committed=false와 DatasetNotificationError.committed=true를 구분한다.
- acceptChanges는 서버 저장이 아니며 저장 중 재편집을 합치는 계약도 아직 없다.
- Dataset ID는 인스턴스 로컬이며 DB 키가 아니다.
- 새 런타임 모듈을 만들면 개발 서버 allowlist와 HTTP 모듈 그래프 검사를 함께 확인한다.
- npm 게시·운영 적용·공식 채택·성능 인증을 주장하지 않는다.
