# 현재 상태

기준: 2026-11-30, pre-alpha 0.0.0, 기능 브랜치. main/S1 PR #3/후속 연동 PR을 구분한다.

## 제품 기준
`PRODUCT.md`, `ROADMAP.md`, `ACCEPTANCE.md`에 원래 공공·기업 업무 플랫폼 목표를 완료 조건으로 연결했다.
eGovFrame 한 화면 실증을 완성형 Grid보다 먼저 수행한다. KRDS/Enterprise, Nexacro 점진 도입/원복,
IntelliJ 우선, 폐쇄망/상용 운영/인증 목표가 이제 각기 추적된다. 공식 채택을 현재 사실로 표현하지 않는다.

## 구현

- S0/S1: Scope, Dataset, 원본/변경 추적, 선택적 열 스키마, 입력 검증, Workbench 초안·오류·키보드 처리.
- S2-read: 고정 공식 eGovFrame 백엔드의 목록/제목검색/페이지 어댑터, 실제 연결용 읽기 화면,
  취소/늦은 응답/규격 오류/조회 중 데이터 변경 보호, 제한된 개발용 GET 연결 경계.
- 실제 HTTP URL용 브라우저 드라이버, 모의 DOM suite, 실제 공식 서버 기동 CI와 목록/검색/DOM smoke.
- 기존 core/data 공개 API, 외부 런타임 의존성, 잠금 파일은 변경하지 않았다.

## 검증 수준

로컬 Node/타입/정책/HTTP 검사: 기존 119개 + 52개 = **171개 통과** (후속 검사 추가 시 기록 갱신).
모의 계약·HTTP 검사는 실제 공식 백엔드 기동 증거와 다르다.
로컬 Chrome CLI는 root sandbox 제약/비root 실행 시간초과로 실제 URL 검사를 완료하지 못했다.
sandbox/관리자 정책을 비활성화하지 않았다. 이전 메모리 DOM 27개 통과 기록과 이번 실행을 혼동하지 않는다.
원격 CI의 Browser HTTP regression / Pinned eGovFrame read integration은 해당 PR/SHA의 실행 결과로 판단한다.
정확한 명령과 결과는 `verification/S2-egov-read.md` 및 PR 검증 댓글에 남긴다.

## 아직 미완료

**로그인·권한·편집·저장·재조회 흐름은 미구현**이므로 S2 전체 완료가 아니다.
Nexacro 실제 호스트/원복, 범용 Form/Grid, KRDS 테마/준수 검사, IntelliJ/VS Code,
실물 Windows IME/스크린리더, 오프라인 배포, 상용 지원/인증/LTS도 미완료다.
ADR-0003의 공개 API는 별도 검토 제안 상태. npm 게시/안정판 태그/기관 운영 적용은 하지 않았다.
