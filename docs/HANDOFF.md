# 다음 세션 인계

## 시작
AGENTS → CONSTITUTION → PRODUCT → ARCHITECTURE/API → ROADMAP/ACCEPTANCE → PROGRESS → ADR-0003~0005.
현재 main/PR #3/후속 연동 PR과 커밋을 조회한다. 다른 사람의 커밋을 덮어쓰지 않는다.
CI의 verified-source 아티팩트는 PR merge commit을 담을 수 있다. source-revision과 tree를 비교하고
원격 기능 브랜치 head/base tree와 차이를 확인한다. 대화의 "통과"보다 저장소와 해당 SHA의 Checks가 우선이다.

## 최신 구현

S1 기반 위에 S2-read 익명 목록 조회를 붙였다. 예제 내부 코드이며 공개 Transaction API가 아니다.
`examples/egovframe`, `integrations/egovframe/reference.json`의 고정 소스와 README를 확인한다.
업무 값은 Dataset 하나, BoardQuery는 요청 세대/취소만 소유한다. 현재 프록시는 인증 정보를 전달하지 않는다.
실패·늦은 응답·취소·조회 중 지역 변경으로 이전 데이터가 덮이지 않도록 검사했다.
main/기존 PR을 자동 병합하거나 ADR-0003을 승인 완료로 바꾸지 않았다.

## 검증

`npm ci --ignore-scripts && npm run check` 후 현재 CI를 확인한다.
- `check`: Node/타입/HTTP/정책. 기록 기준 171개.
- `browser`: 저장된 Workbench 27개 + eGov 예제 8개 DOM 검사를 실제 HTTP URL로 실행.
- `egov-read`: 공식 pinned Java17/HSQL 백엔드를 실제 빌드/기동하고 Node 조회/검색, 실제 backend→DOM 검사.
명령을 만들었다는 것과 성공을 확인했다는 것은 다르다. 실패 시 실제 로그를 확인하고 수정한다.
로컬 Chrome sandbox/시간초과 한계는 검증 문서에 기록했다. 보안 제한을 우회하지 않는다.
실물 Windows IME/스크린리더는 어떤 자동 검사 성공으로도 완료 처리하지 않는다.

## 다음 작업 — 제품 관문을 유지

1. 현재 후속 PR의 브라우저/실제 backend CI를 확인해 실패하면 우선 재현/수정한다.
2. S2-auth: 같은 pinned backend의 인증·프론트 1차 해시·HttpOnly cookie·CSRF·만료/로그아웃을
   실제 소스에서 확인하고 작은 로그인/종료 화면과 계약 검사를 구현한다. 임의 토큰 localStorage/추측 API 금지.
3. S2-write: 한 건 편집/저장/재조회, 요청 스냅샷/결과 불명/실패/후속 편집 보존 계약부터 정한다.
   저장 응답 뒤 무조건 acceptChanges 호출 금지. 서버에 충돌 제어가 없으면 있다고 주장하지 않는다.
4. 이 한 화면 완료 후 Nexacro 환경 하나의 혼용/원복으로 진행한다. 대형 Grid/IDE를 먼저 확장하지 않는다.

KRDS/Enterprise는 PRODUCT와 수용표 기준으로 병행 설계하되 현재 자체 CSS를 KRDS라고 표시하지 않는다.
모든 범위를 동시에 착수하지 않는다. 테스트 수보다 업무 화면 관문 달성을 우선한다.
