# E1 공개 게시판 조회 검증

대상: PR #3의 b3817c0를 기준으로 추가한 E1 예제. 2026-11-30.
상세 제품 인수 조건은 PRODUCT.md. 여기의 읽기 성공은 로그인/저장/혼용 완료가 아니다.

## 로컬
- Node 22.16.0 / npm 10.9.2 / 사전 설치 TypeScript 5.8.3.
- 변경 전 `npm run check`: 119/119.
- 변경 후 `npm run clean && npm run check`: 152/152. 기존 검사 119개 유지, 연동 검사 33개 추가.
- 성공 envelope/명시적 필드/전체 페이지 검증, 오류/늦은 응답/취소/시간초과/dirty/revision 보존,
  알림 실패의 committed 상태, 개발 프록시 주소·파라미터·쓰기·인증 헤더·리디렉션·응답 크기 제한,
  실제 Node HTTP의 모듈 그래프/CSP 구분을 검사했다.
- `npm ci --ignore-scripts --offline`은 TypeScript 캐시가 없어 ENOTCACHED로 실패했다.
  기존 설치된 정확한 버전의 컴파일러를 로컬 링크해 검사했다. 새 설치 성공으로 보고하지 않는다.
- 모의 서버는 테스트 경계의 결함 확인용이며 eGovFrame 실서버가 아니다.

## 원격 실서버 검증
`.github/workflows/egovframe.yml`은 공식 백엔드를 지정 SHA 그대로 checkout하고 JDK17/Maven으로 빌드,
임시 키·로컬 HSQL 설정으로 실행한 뒤 `tests/integration/egov-live.mjs`를 수행하도록 구성했다.
일반 조회에서 실제 seed 행과 Dataset clean 상태, 존재하지 않는 제목 검색에서 0건을 확인한다.
실행 성공 여부는 **해당 커밋의 eGovFrame read integration Checks**와 `egov-read-proof` artifact로 확인한다.
이 문서 작성 시점에 워크플로 정의만으로 성공을 선언하지 않는다. 실패/실행 결과는 PR 검증 댓글에 기록한다.
Maven 의존성 제공처의 상태가 빌드를 막으면 근거와 함께 별도 차단 사유로 남긴다.

## 남은 일
실제 URL 브라우저 E2E, 실물 한글 IME, 스크린리더, 인증/권한/CSRF, 편집/저장/재편집,
업무 Grid/KRDS/Nexacro 호스트 검증은 이 테스트가 증명하지 않는다.
