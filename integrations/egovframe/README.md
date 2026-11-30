# eGovFrame 첫 연동 · 공개 게시판 조회

**범위: G1a 읽기 전용 업무 예제 + 선택적 G1b-auth 인증 실험. 전체 eGovFrame 호환 제품/공식 프론트엔드가 아니다.**
대상은 `eGovFramework/egovframe-template-simple-backend`의
`8194e04822d439e204f0a21f2d2840c7ec0ec807` (pom 기준 5.1.0, Java 17)이다.
다른 버전·기관 커스텀 서버·Nexacro transaction 호환은 검증하지 않았다.

## 규격과 출처

공식 소스: https://github.com/eGovFramework/egovframe-template-simple-backend/tree/8194e04822d439e204f0a21f2d2840c7ec0ec807
검토한 정확한 파일 목록은 [upstream.json](upstream.json)을 따른다. 서버 소스를 이 저장소에 복사하지 않았다.
라이선스는 upstream Apache-2.0이며 외부 소스 이식 시 `docs/PROVENANCE.md` 절차를 별도로 따른다.

| 계층 | 계약 |
|---|---|
| 브라우저 → 예제 서버 | `GET /api/egov/board` |
| 예제 서버 → 공식 서버 | `GET /board` (root context) |
| Query | bbsId, pageIndex(1부터), searchCnd=0(제목), searchWrd |
| Envelope | 숫자 resultCode=200, result.resultList, result.resultCnt, result.paginationInfo |
| 페이지 | currentPageNo는 요청과 같아야 함. recordCountPerPage 1..1000. totalRecordCount와 resultCnt 일치 |
| 오류 | HTTP 실패 또는 resultCode!=200은 실패. 원문 resultMessage는 화면/로그에 반영하지 않음 |

| 공식 목록 DTO | 로컬 Dataset 열 |
|---|---|
| bbsId | boardId |
| nttId (Java long) | articleId (안전 정수, 범위 밖 거부) |
| nttSj | title |
| inqireCo | views |
| frstRegisterNm | author (null 가능) |
| frstRegisterPnttm | createdAt (그대로 문자열/null; 날짜 변환 없음) |

상속 DTO의 첨부파일·게시판 메타데이터나 user는 이 화면이 사용하지 않아 투영하지 않는다.
이는 Dataset의 unknown-column 거부 정책을 푸는 것이 아니다. wire DTO와 로컬 행 모델의 명시적 변환이다.
본문 1MiB/페이지 1000행/검색어 200 UTF-16 단위는 이 실험의 제한이다. 대용량/모든 스키마 지원이 아니다.
검색 값·제목은 HTML로 실행하지 않고 textContent로 표시한다. 자동 문자열→숫자 변환은 없다.

## 실행 — 외부/기관 서버가 아닌 폐기 가능한 공식 샘플만

1. 이 기능 브랜치에서 Node 22로 `npm ci --ignore-scripts && npm run check`를 실행한다.
2. Java 17, Maven을 준비하고 별도 터미널에서 다음 공식 샘플을 기동한다. 예시는 Bash다.

```sh
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git .upstream-egovframe
git -C .upstream-egovframe checkout --detach 8194e04822d439e204f0a21f2d2840c7ec0ec807
cd .upstream-egovframe
mvn -B -ntp -Dmaven.test.skip=true package
export EGOV_JWT_SECRET="$(openssl rand -hex 32)"
export EGOV_CRYPTO_KEY="$(openssl rand -hex 16)"
java -jar target/egovframe-boot-simple-backend-5.1.0.jar --server.address=127.0.0.1 --server.port=8080 --Globals.DbType=hsql
```

3. Stempeed 루트의 다른 터미널에서:

```sh
STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 npm run dev:egovframe
```

PowerShell에서는 `$env:STEMPEED_EGOV_BACKEND='http://127.0.0.1:8080'` 설정 후 `npm run dev:egovframe`.
브라우저에서 `http://127.0.0.1:4174`를 연다. backend 설정이 없으면 503이며 fixture로 대체하지 않는다.
기존 메모리 Workbench의 `npm run dev`/4173/`connect-src 'none'`는 그대로다.
실물 Windows 환경 전체 검증이 완료됐다는 뜻은 아니다.

## 재현 검사

- `npm run check`: 타입/정책, 합성 계약/경쟁/실패, Node HTTP 프록시 검사. 실제 Java 서버를 띄우지 않는다.
- `node scripts/smoke-browser.mjs`: 설치된 Chrome에서 기존 Workbench 27개 DOM 검사를 실제 URL/CSP로 실행.
- `STEMPEED_EGOV_DATASET=empty STEMPEED_EGOV_SOURCE=.upstream-egovframe STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 npm run test:egovframe:live`:
  수정하지 않은 공식 초기 DB의 빈 목록/빈 검색/2페이지/입력 오류 검사. 게시글 존재를 가정하지 않는다.
- 마지막 명령에 `STEMPEED_BROWSER_CHECK=1`을 설정하면 설치된 Chrome으로 실제 서버 목록 로딩과 인증 폼 흐름을 검사.
- CI `eGovFrame integration`은 고정 소스/Java17/내장 HSQL을 사용한다.
  upstream 전체 테스트는 실행하지 않는다. 빈 초기 DB와 합성 12행 DB를 별도 job으로 검사하고 성공 시 각각 `egovframe-live-report-empty` / `egovframe-live-report-seeded` 증거 artifact를 남긴다.

Chrome 검사는 CI의 허용된 브라우저 환경에서 실행한다. 관리 정책으로 탐색이 차단된 환경에서
플래그·주소 변경으로 정책을 우회하지 않는다. 실제 URL DOM 검사도 물리 한글 IME나 스크린리더 검증은 아니다.

## 다음 단계와 하지 않은 것

G1b-auth는 아래의 opt-in 인증 실험까지 구현했다. 다음은 ADR-0006의 저장 선행 조건을 충족하는 한 건 편집·저장·재조회다.
조회 예제의 credentials=omit·인증 헤더 미중계를 그대로 인증 연동에 사용하면 안 된다.
`acceptChanges()`를 비동기 저장 성공 시 무조건 호출해서 저장 중 추가 편집을 지우지 않는다.
쓰기 요청 재시도, idempotency, revision/부분 승인·충돌 처리는 별도 ADR/테스트로 먼저 확정한다.
기관 실데이터·자격 증명·내부 URL은 소스/fixture/로그에 넣지 않는다.


## 합성 DB 데이터가 있는 실서버 시나리오

공식 pin의 `src/main/resources/db/shtdb.sql`에는 게시판 초기 데이터는 있지만 게시글 INSERT가 없다.
따라서 비어 있지 않은 결과·실제 제목 검색·두 번째 페이지를 검증하려면 **격리된 내장 HSQL**에만 테스트 데이터를 별도로 넣는다.
`tests/fixtures/egovframe-seed.sql`의 가상 게시글 12개는 실제 Java/SQL 조회 경로를 통과한다. HTTP 응답을 mock으로 바꾸는 것이 아니다.
기관 DB에는 이 SQL을 실행하지 않는다. 명령은 Stempeed 루트에서 새로 기동할 폐기 가능한 샘플 서버만 대상으로 한다.

```sh
java -jar .upstream-egovframe/target/egovframe-boot-simple-backend-5.1.0.jar \
  --server.address=127.0.0.1 --server.port=8080 --Globals.DbType=hsql \
  --spring.sql.init.mode=always \
  "--spring.sql.init.data-locations=file:$PWD/tests/fixtures/egovframe-seed.sql" \
  --spring.sql.init.encoding=UTF-8
```

다른 터미널에서 기존 live 명령의 `STEMPEED_EGOV_DATASET=empty`를 `seeded`로 바꾼다.
seeded 검사는 전체 12건/첫 페이지 10건/특정 제목 1건/두 번째 페이지 2건/없는 검색 0건을 요구한다.
기존 서버를 먼저 종료하고 새 메모리 DB로 시작한다. Java 소스·공식 초기 SQL을 덮어쓰거나 인증/권한을 완화하지 않는다.
설정 근거: https://docs.spring.io/spring-boot/3.5/how-to/data-initialization.html

## 선택적 인증 실험 (G1b-auth)
격리된 공식 예제 서버에만 사용한다. 기존 GET 프록시는 계속 읽기 전용이다.
`STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 STEMPEED_EGOV_AUTH=1 npm run dev:egovframe`
(PowerShell에서는 각 `$env:...`를 설정한다.) 인증이 꺼져 있으면 폼에 비활성 이유를 표시한다.
상태 확인 → 로그인 → 서버 /auth/me → 로그아웃을 제공한다. 기관/실사용 계정 입력 금지.
JWT는 개발 서버 메모리만 사용한다. 브라우저 세션 쿠키는 HTTP loopback 전용이므로 Secure가 없으며 운영 사용 불가다.
로그아웃은 vault의 자격증명을 삭제한다. upstream JWT 자체의 서버측 폐기를 보장하지 않는다.
상세 계약/저장 제약: docs/decisions/0006-egovframe-auth-and-write-boundary.md.
