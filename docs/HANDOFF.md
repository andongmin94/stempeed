# 다음 세션 인계

## 중단 복구 후 단일 개발 기준
**후속 개발은 PR #9 / work/egovframe-readonly-20261130에서 이어간다.**
응답 실패 뒤 PR #8, #9, #10에 같은 목적의 구현이 중복 생성된 것을 확인했다.
더 넓은 회귀/브라우저 검사를 가진 #9를 보존하고 실패 원인을 수정했다. #8/#10을 병합해 두 구현을 함께 넣지 않는다.
비교용 브랜치/커밋은 삭제하지 않는다. main과 PR #3은 그대로다. 시작 때 열린 PR 전체와 지정 기준을 확인한다.


## 읽고 확인
AGENTS → CONSTITUTION → PRODUCT → ROADMAP → ARCHITECTURE/API → PROGRESS → ADR-0003/0004/0005.
원격 main·PR #3·후속 PR과 실제 head를 먼저 확인한다. 원격 커밋과 작업 트리를 보존한다.
`npm ci --ignore-scripts && npm run check`를 실행한다. 설치 실패를 빌드 성공으로 덮어 보고하지 않는다.

## 이번 단위
제품 목표를 업무 화면 대체의 완료 조건(G0..G6)으로 연결했다. 완성형 Grid보다 실제 eGovFrame 연동을 앞당겼다.
고정 공식 백엔드의 GET /board를 위한 별도 예제/연결/검사를 추가했다. core/data 공개 API는 변경하지 않았다.
행은 Dataset이 소유하고 최신 요청만 반영한다. HTTP/업무/검증 실패, 취소, timeout, revision 충돌을 구분한다.
복구한 #9 원본 180개, 수정 후 183개 Node 검사 통과(기존 테스트 보존). 실제 URL DOM/공식 Java 서버 CI는 해당 SHA의 결과로 판단한다.
upstream pin은 `integrations/egovframe/upstream.json`, 실행은 해당 README, 증거는 `verification/G1a-egovframe.md`.
S1 API 승인이나 main 병합 완료로 간주하지 않는다.

## 바로 할 일
1. 기존 실서버 실패 원인은 공식 shtdb.sql에 게시글 초기 INSERT가 없는데 비어 있지 않다고 가정한 검사였다.
   실패한 검사를 삭제하지 않고 empty/seeded 두 시나리오로 나눴다. seeded는 실제 HSQL에 별도 합성 SQL 12행을 넣는다.
   이는 가짜 HTTP 서버가 아니다. upstream Java/SQL 소스는 수정하지 않는다.
   현재 SHA의 `CI`와 `eGovFrame read-only integration` 결과/로그/증거 artifact를 확인한다.
2. 실서버 또는 브라우저 실패가 있으면 원인/회귀를 먼저 수정한다. mock으로 대체하거나 필수 검사를 skip하지 않는다.
3. G1a 검증이 통과했으면 **G1b 로그인·권한·저장 계약 분석**으로 진행한다.
   먼저 같은 pin의 인증/쿠키/권한/CSRF와 게시물 쓰기 DTO를 읽고 지원 범위를 ADR로 정한다.
   요청 스냅샷/서버 버전/부분 승인으로 저장 중 추가 편집을 보존하는 계약부터 설계·테스트한다.
   후속 흐름은 로그인 → 목록 → 편집 → 서버 저장 → 재조회다. 로그인/저장은 아직 없다.
4. 기존 이슈 #1의 Windows 실물 한글 IME/스크린리더 검증은 별개로 남겨 둔다.

## 제품 방향을 잃지 말 것
G2는 특정 Nexacro 환경의 혼용/인증/해제/원복, G3는 재사용 가능한 Grid/Form과 KRDS/고밀도 테마다.
지원 환경을 고르지 않은 상태에서 무수정 백엔드/전체 XFDL 호환을 주장하지 않는다.
전체 변환기·독립 Studio·100개 컴포넌트부터 착수하지 않는다. IntelliJ 우선의 IDE 확장은 공통 규격 안정화 뒤다.

## 함정
- 조회 예제는 공개 GET만 허용한다. 개발 프록시의 Cookie/Authorization 미중계는 인증 연동이 아니다.
- `acceptChanges`는 서버 저장이 아니다. 저장 응답 이후 무조건 호출하면 저장 중 새 편집을 잃는다.
- DatasetNotificationError는 변경 완료, 검증 오류는 미변경이다. 자동 재시도하지 않는다.
- fixture 테스트, 실제 HTTP, 실제 Java 서버, 실제 URL 브라우저, 물리 IME를 구별한다.
- 예제 HTML 표는 엔터프라이즈 Grid가 아니다. KRDS 준수도 아직 없다.
- upstream/기관 원문 응답·비밀값을 오류 메시지나 artifact에 담지 않는다.
