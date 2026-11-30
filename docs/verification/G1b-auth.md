# G1b-auth 검증 기록 · 2026-11-30

기준: PR #9의 37c5756 위에 추가한 선택적 인증 경계. main 병합/공개 패키지 배포 아님.
검증용 원본 artifact의 SHA256 dbd22b96abd8603768b6352123ba3865e0b02a5c6c8a23d1477f40f70a156a2b,
소스 tree 6490971a9c718f601ba9cb9b7051823f75d75c9a를 복원 후 대조했다.

## 직접 실행
- 기존 검사 183/183 통과.
- npm run clean && npm run check: strict TS/타입 계약/정책 + Node **204/204 통과**.
- 인증 서버 13개, 인증 클라이언트/검사 경계 8개 추가. 기존 183개 보존.
- Linux Node22.16.0/npm10.9.2/TypeScript5.8.3. npm ci --ignore-scripts --offline은 ENOTCACHED로 실패;
  사전 설치된 동일 컴파일러를 연결해 검사했다. 신규 설치 성공을 주장하지 않는다.
- auth 모듈을 포함한 HTTP import graph 검사. 기존 count 6을 새 모듈 2개를 포함한 8로 갱신하고 경로까지 검사한다.

검사: 익명 세션, 쿠키 속성/회전, 외부 헤더 미전달, 최소 사용자 투영, CSRF/Origin/Fetch Metadata,
로그인 실패, 비정상/초과 JSON, redirect 차단, HTTP/업무 인증 실패, 만료/용량/횟수 제한,
세션간 CSRF, 지연 로그인 중 로그아웃, client dispose/timeout/세대 보호, 비밀번호 digest 규격.

## 실제 서버/브라우저

기존 empty/seeded 공식 Java/HSQL CI를 유지하고 같은 실행에 authSmoke를 추가했다.
실제 공개 테스트 계정의 실패 로그인, 관리자/일반 사용자 로그인, 역할 투영, 재확인, 로그아웃을 검사한다.
Chrome 테스트는 실제 예제 HTML의 폼을 조작해 입력 즉시 삭제, 실패/재확인/로그인/로그아웃,
JS 쿠키 비노출·영구 저장소 미사용·dispose를 12개 이상 확인한다.
검사 페이지는 authTests 옵션으로만 제공한다. 정상 개발 서버에서는 404다.
**16ee080의 실제 Java/Chrome CI 46385743049에서 empty/seeded 양쪽 성공을 확인했다.**
후속 테스트 대기 수정의 전체 CI는 PR #9의 해당 커밋 Checks/검증 댓글에서 별도로 확인한다.
기존 커밋 성공이나 테스트 정의를 새 코드의 실제 서버 성공으로 간주하지 않는다.

## 미검증/미구현

업무 쓰기·권한 거부 경로·동시 저장 충돌·저장 중 재편집 보호·기관 SSO·운영 인증,
실물 Windows IME/스크린리더/다른 브라우저, Nexacro/KRDS는 이 단위로 완료되지 않는다.
저장 API의 보이지 않는 열 덮어쓰기와 버전 조건 부재는 ADR-0006을 따른다.

## 첫 원격 실행과 검사 대기 방식 보강
1425e43의 실제 Java 인증은 empty/seeded에서 진행됐으며 empty의 전체 브라우저 검사도 통과했다.
seeded는 브라우저 인증 완료 확인에서 실패했다(실행46384192817). raw DOM/비밀번호는 로그에 내보내지 않았다.
가상 시간 DOM snapshot만으로 비동기 Web Crypto/네트워크 완료를 판단하지 않도록,
허용된 CI Chrome의 실제 wall-clock CDP awaitPromise(45초 상한)로 테스트 완료를 기다리게 바꿨다.
모든 기존 폼 assertion을 유지하며 실패 단계/검사 수만 안전하게 보고한다. sandbox/CSP를 해제하지 않는다.
참고: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-evaluate
추가된 검사 실행기 입력 경계 1개를 포함해 로컬204개 통과. 보강 후 실제 결과는 해당 SHA로 확인한다.

16ee080의 Ubuntu 검사에서 지연 응답 테스트가 Web Crypto 완료를 10ms로 가정하여
`release is not a function`으로 실패했다. 실제 mocked 요청 진입을 Promise로 기다리도록 고쳤다.
동일한 직렬화/로그아웃 후 응답 무시 assertion은 유지하고, pending rejection을 즉시 관찰한다.
런타임 코드는 변경하지 않았으며 204개 검사를 다시 실행했다. 인증 클라이언트 검사도 추가 10회 반복 통과했다.
