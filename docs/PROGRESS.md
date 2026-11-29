# 현재 상태

현재 단계: **S0 초기 기반 / pre-alpha 0.0.0**.

구현: Scope, 스칼라 Dataset, 원본/변경 추적, 로컬 accept/reject,
입력 조합 처리를 포함한 네이티브 DOM Workbench, 루프백 개발 서버,
의존성 정책 검사, API 타입 검사, Node 테스트 44개, CI 정의.

미구현: 범용 UI 렌더러, 엔터프라이즈 Grid, 서버 Transaction, Nexacro Bridge,
Spring/eGovFrame 연동, IDE 플러그인, CLI 제품, MCP, 배포/업데이트/LTS.

검증 결과와 한계는 `VERIFICATION.md`를 기준으로 한다.
브라우저 DOM 점검과 HTTP 경로 테스트는 각각 수행했지만 환경 제약으로 합친 E2E는 미검증.
CI 정의와 원격 CI 실행 결과를 혼동하지 않는다. 원격 실행은 Actions에서 해당 SHA로 확인한다.

다음 작업: `HANDOFF.md`. 안정판 태그·npm 게시·기관 운영 적용은 하지 않았다.
