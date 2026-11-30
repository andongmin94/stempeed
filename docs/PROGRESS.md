# 현재 상태

현재 단계: **S1 기반 + E1 eGovFrame 공개 게시판 조회 첫 연결 / pre-alpha 0.0.0, 기능 브랜치**.
E1 브랜치: work/egovframe-proof-20261130 (PR #3의 b3817c0 기반).
main, S1 PR #3, E1 후속 브랜치를 구분한다. ADR-0003의 공개 API는 계속 검토 제안 상태다.

구현: Scope, 스칼라 Dataset, 원본·변경 추적, 로컬 accept/reject, 선택적 열 스키마,
외부 입력 parse/parseRows/parsePatch, 구조화된 검증 오류, 네이티브 DOM Workbench.
이번 후속 작업은 이름/부서 검증, 입력 초안, Enter/blur 반영, Escape/전체 취소,
오류 설명·ARIA 연결, IME 조합 보류, 유효하지 않은 초안의 로컬 확정 차단이다.
core/data 공개 API나 런타임 의존성은 추가 변경하지 않았다.

이전 S1 검증: 기존 97개를 보존하고 Node 검사 22개를 추가해 119/119 통과.
메모리 로딩한 Chromium DOM 검사 27/27, 네이티브 Enter/Tab/Escape 흐름,
390px 본문 넘침/표 내부 스크롤 확인. HTTP 모듈 그래프 검사는 별도로 통과했다.
실제 URL E2E는 관리자 정책으로 차단되어 미검증, Windows 실물 한글 IME도 미검증이다.
`verification/S1-workbench.md`와 해당 PR/SHA의 Checks를 기준으로 판단한다.

추가 구현: 공식 simple-backend 8194e048 고정 GET /board DTO 어댑터, /egov/ 읽기 화면,
명시적 응답 검증, 요청 취소/순번/타임아웃/로컬 변경 보존, 선택적 고정 루프백 GET 프록시.
제품 요구사항 추적(PRODUCT)과 서버 우선 로드맵(ADR-0005)을 추가했다. 기존 core/data 공개 API 변경 없음.
로컬 Node/타입/정책/HTTP 검사는 총 152개 통과. 실서버 CI 결과는 해당 SHA의 Checks/PR 댓글을 따른다.
새 화면의 실제 URL 브라우저·인증·편집·저장은 완료하지 않았다. 기존 27개 DOM 결과는 이전 Workbench 결과다.

미구현: 범용 UI 렌더러, 엔터프라이즈 Grid, 서버 Transaction, Nexacro Bridge,
Spring/eGovFrame 인증·저장 연동, IDE 플러그인, CLI 제품, MCP, 배포/업데이트/LTS.
검증 페이지와 예제 화면은 제품 Studio나 완성형 Grid가 아니다.

다음 작업: `HANDOFF.md`. npm 게시·안정판 태그·기관 운영 적용·공식 채택은 하지 않았다.
