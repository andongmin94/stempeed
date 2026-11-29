# 현재 상태

현재 소스 단계: **S0 기반 + S1 선택적 열 스키마 / pre-alpha 0.0.0**.
S1 공개 API는 ADR-0003/PR 검토 대상이며 공식 안정화 또는 소유자 승인 완료를 뜻하지 않는다.

구현: Scope, 스칼라 Dataset, 원본/변경 추적, 로컬 accept/reject,
선택적 열 스키마, 외부 입력 parse/parseRows/parsePatch, 타입 추론, 구조화된 검증 오류,
실패한 삽입·수정·교체의 원자성, 기존 네이티브 DOM Workbench, 루프백 개발 서버,
의존성 정책 검사, API 타입 검사, Node 테스트 97개, Ubuntu/Windows CI 정의.

Workbench 화면은 기존 S0 UI를 유지한다. 검증 오류 표시 UI·Grid 편집기는 아직 붙이지 않았다.
미구현: 범용 UI 렌더러, 엔터프라이즈 Grid, 서버 Transaction, Nexacro Bridge,
Spring/eGovFrame 연동, IDE 플러그인, CLI 제품, MCP, 배포/업데이트/LTS.

S0 기록은 `VERIFICATION.md`, 이번 S1 결과와 한계는 `verification/S1-schema.md`가 기준이다.
HTTP 모듈 제공 경로는 검사했지만 브라우저 loopback 탐색은 관리 정책에 차단되어 E2E 미검증이다.
Windows 실물 IME도 미검증이며 CI 통과와 혼동하지 않는다. 원격 CI는 PR의 해당 SHA에서 확인한다.

다음 작업: `HANDOFF.md`. 안정판 태그·npm 게시·기관 운영 적용은 하지 않았다.
