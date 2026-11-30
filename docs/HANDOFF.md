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
1. PR #9의 최신 CI와 empty/seeded 공식 Java/Chrome 인증 결과부터 확인한다. G1b-auth.md 참조.
   이전 183개를 유지하고 204개로 늘렸다. 새 인증 코드를 이전 SHA의 성공으로 평가하지 않는다.
2. 로그인은 opt-in 개발 경계(STEMPEED_EGOV_AUTH=1)다. 정상 실행은 기관 계정이 아닌 격리된 예제 계정만 사용한다.
3. 다음은 **안전한 한 건 저장 계약**이다. ADR-0006의 upstream PUT 손실 위험을 먼저 읽는다.
   현재 상세 DTO는 게시기간/작성자 ID 일부를 반환하지 않지만 UPDATE는 그 열도 덮어쓴다.
   버전 조건도 없어 단순 GET/PUT로 동시 저장을 보호할 수 없다. 임의 기본값을 넣어 통과시키지 않는다.
   제목/본문 한정 조건부 PATCH를 별도 Java 연동 예제로 설계하고 서버 권한/조건부 UPDATE를 검증한다.
   이 변경을 기존 백엔드 무수정 지원으로 주장하지 않는다. 기존 upstream은 그대로 유지한다.
4. 서버 계약이 정해지면 요청 스냅샷/부분 승인으로 새 편집을 보존하는 클라이언트를 붙인다.
   무조건 acceptChanges 호출 금지. 원본/새편집/서버 반영 실패 및 불확실한 응답을 분리한다.
5. Windows 실물 한글 IME/스크린리더는 여전히 별개 검증이다.

## 제품 방향을 잃지 말 것
G2는 특정 Nexacro 환경의 혼용/인증/해제/원복, G3는 재사용 가능한 Grid/Form과 KRDS/고밀도 테마다.
지원 환경을 고르지 않은 상태에서 무수정 백엔드/전체 XFDL 호환을 주장하지 않는다.
전체 변환기·독립 Studio·100개 컴포넌트부터 착수하지 않는다. IntelliJ 우선의 IDE 확장은 공통 규격 안정화 뒤다.

## 함정
- 공개 GET 경로는 계속 익명이다. 별도 auth 경계만 서버 메모리의 upstream 쿠키를 사용한다. 브라우저 JWT 직접 보관/일반 헤더 중계로 확장하지 않는다.
- `acceptChanges`는 서버 저장이 아니다. 저장 응답 이후 무조건 호출하면 저장 중 새 편집을 잃는다.
- DatasetNotificationError는 변경 완료, 검증 오류는 미변경이다. 자동 재시도하지 않는다.
- fixture 테스트, 실제 HTTP, 실제 Java 서버, 실제 URL 브라우저, 물리 IME를 구별한다.
- 예제 HTML 표는 엔터프라이즈 Grid가 아니다. KRDS 준수도 아직 없다.
- upstream/기관 원문 응답·비밀값을 오류 메시지나 artifact에 담지 않는다.
