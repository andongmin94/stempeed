# G1a eGovFrame 공개 조회 검증

범위: ADR-0005에 따라 추가한 조회 예제와 제품 완료 기준. 작성일 2026-11-30.
실제 원격 결과는 이 파일을 포함한 커밋의 CI/PR 증거 댓글과 artifact를 함께 확인한다.

## 로컬에서 직접 실행한 것

- GitHub 검증 소스 artifact에서 시작했다. 초기 전체 tree는 `bf27f38e55e4e412b63b7a71afa25b80dfe9b874`,
  기능 브랜치 head `b3817c050cd7f4c2da3d43fa109ad46e2e97f655`의 tree와 일치함을 확인했다.
- 변경 전 `npm run clean && npm run check`: 119/119 성공.
- 변경 후 같은 명령: **180/180 성공**. 기존 테스트를 삭제/완화하지 않았다.
- 환경: Linux, Node 22.16.0, npm 10.9.2, TypeScript 5.8.3.
- `npm ci --ignore-scripts --fetch-retries=0 --fetch-timeout=12000`는 registry.npmjs.org EAI_AGAIN으로 실패.
  사전 설치된 동일 TypeScript를 사용했다. 새로운 의존성·잠금 파일 변경은 없다.
- 소스 guard/엄격한 TS, HTTP 모듈 경로, 실제 Node HTTP 합성 backend↔개발 proxy↔Dataset 테스트를 수행했다.
- 이것은 **공식 Java 서버 통합 성공의 증거가 아니다**. fixture는 `tests/fixtures/egovframe.mjs`에 명시적으로 표시되어 있다.

## 추가된 회귀 범위

정확한 resultCode와 DTO 필드, null·안전 정수·페이지·중복 ID·다른 게시판 거부,
원문 오류/인증 객체를 보관하지 않는 변환, JSON 미디어 타입/본문 크기/UTF-8,
취소·timeout·역순 응답·신규 요청 loading 보존·수정 중 응답 폐기·이미 반영된 구독자 오류,
동일 origin/Host·허용 경로/query·읽기 전용·쿠키/인증 미전달·redirect 거부.

## 실행 정의와 성공 판정은 별개

- `CI`의 Ubuntu 작업에 `node scripts/smoke-browser.mjs`를 추가했다.
  설치된 Chrome의 새 프로필로 실제 HTTP URL을 열고 27개 이상 DOM 검사가 모두 실행됐는지 확인한다.
  이전에 막혔던 로컬 관리 정책을 변경하거나 우회하지 않는다.
- `eGovFrame read-only integration`은 official revision `8194e04822d439e204f0a21f2d2840c7ec0ec807`을
  수정 없이 Java17/Maven으로 빌드한 뒤 내장 HSQL 샘플 서버를 loopback에서 실행한다.
  upstream 전체 테스트는 생략하며 그 성공을 주장하지 않는다.
- 실서버 smoke는 revision/health/공개 목록/검색/두 번째 페이지/입력 오류를 확인하고,
  Chrome에서 실제 목록 화면까지 확인한 경우에만 `egovframe-live-report`를 남긴다.
- workflow 파일 존재만으로 통합 성공을 주장하지 않는다. 정확한 run 결과는 PR에 기록한다.

## 미검증/미지원
로그인·인증 상태·권한 변경·서버 쓰기·저장 충돌/재편집·CSRF 통합,
Windows 실물 한글 IME, 스크린리더, 여러 브라우저, 대량 행, Nexacro 실제 삽입/원복,
KRDS 대응·운영 보안·공공 인증·폐쇄망 빌드. 어떤 것도 G1a 성공으로 완료 처리하지 않는다.


## 2026-11-30 중단 복구 후 수정

PR #9 소스 artifact의 SHA-256은 `578ec47bfb61f69fb29fad611294461625e1e45a3b82c092555b2d7fca59a70e`이며,
원본 tree `2825da3819367b978ae044898882bcb08108a7a1`과 일치함을 확인했다. PR #8/#10은 비교 이력으로 보존한다.
원본 `npm run clean && npm run check` 180/180 재확인, 수정 후 183/183 통과. 환경은 Node22.16.0/TS5.8.3이다.

이전 원격 실패: run `46369754916`, 실제 Java 빌드/기동은 성공했지만 게시글이 있을 것이라는 assertion이 실패했다.
공식 `shtdb.sql` (blob `13ce27ab48cbc3387efbd52261644a98a07bcac8`)에 게시글 INSERT가 없음을 확인했다.
실제 API가 성공한 빈 목록을 반환하는 것은 잘못이 아니다. 이 경우를 성공적인 빈 목록 시나리오로 명시적으로 검사한다.
비어 있지 않은 화면·검색·페이지 검사를 포기하지 않고 별도 합성 게시글 12행을 실제 내장 HSQL에 초기화하는 seeded job을 추가했다.
upstream Java/공식 초기 SQL은 변경하지 않으며, Spring의 명시적 테스트용 data-locations 설정을 사용한다.
추가 회귀: 누락/불일치 pagination.totalRecordCount 거부, 일치하는 빈 두 번째 페이지 허용, SQL fixture의 12개 INSERT 범위 확인.

수정 후 원격 결과는 해당 SHA의 CI/PR 댓글/empty·seeded artifact에서 확인한다. 워크플로 정의만으로 성공 처리하지 않는다.
로컬 브라우저 실행 파일 부재로 이 세션의 실제 브라우저 검사는 원격 CI에 맡긴다. 기존 27 DOM 검사도 유지한다.
