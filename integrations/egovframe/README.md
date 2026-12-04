# eGovFrame 게시판 조회·인증·편집 예제

**G1a는 공식 백엔드의 공개 게시판을 조회한다. G1b는 예제 계정으로 로그인하고 선택적 Java 확장에서 게시글 한 건의 제목·본문을 편집한다.**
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
제목은 `textContent`로 표시한다. 준비된 Java 서버는 BFF의 `X-Stempeed-Board-Text: exact` 요청에서 원문으로 제목을 검색하고 JSON으로 반환한다. 따라서 `"`가 들어간 제목과 문자 그대로 `&quot;`가 들어간 제목을 구분한다. 수정하지 않은 공식 서버는 두 제목을 같은 문자열로 반환할 수 있다.

## 실행 — 외부/기관 서버가 아닌 폐기 가능한 공식 샘플만

1. Stempeed 루트에서 Node 22로 `npm ci --ignore-scripts && npm run check`를 실행한다.
2. Java 17, Maven을 준비하고 별도 터미널에서 다음 공식 샘플을 기동한다. 예시는 Bash다.

```sh
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git .upstream-egovframe
git -C .upstream-egovframe checkout --detach 8194e04822d439e204f0a21f2d2840c7ec0ec807
scratch_dir="$(mktemp -d)"
node integrations/egovframe/editor/prepare.mjs .upstream-egovframe "$scratch_dir/server"
cd "$scratch_dir/server"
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
- `node scripts/smoke-browser.mjs`: 설치된 Chrome에서 Workbench DOM 검사를 실제 URL/CSP로 실행.
- `STEMPEED_EGOV_DATASET=empty STEMPEED_EGOV_SOURCE=.upstream-egovframe STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 npm run test:egovframe:live`:
  수정하지 않은 공식 초기 DB의 빈 목록/빈 검색/2페이지/입력 오류 검사. 게시글 존재를 가정하지 않는다.
- 마지막 명령에 `STEMPEED_BROWSER_CHECK=1`을 설정하면 설치된 Chrome으로 실제 서버 목록 로딩과 인증 폼 흐름을 검사.
- CI `eGovFrame integration`은 고정 소스/Java17/내장 HSQL을 사용한다.
  upstream 전체 테스트는 실행하지 않는다. 빈 초기 DB와 합성 12행 DB를 별도 job으로 검사하고 성공 시 각각 `egovframe-live-report-empty` / `egovframe-live-report-seeded` 증거 artifact를 남긴다.

Chrome 검사는 CI의 허용된 브라우저 환경에서 실행한다. 관리 정책으로 탐색이 차단된 환경에서
플래그·주소 변경으로 정책을 우회하지 않는다. 실제 URL DOM 검사도 물리 한글 IME나 스크린리더 검증은 아니다.

## 합성 DB 데이터가 있는 실서버 시나리오

공식 pin의 `src/main/resources/db/shtdb.sql`에는 게시판 초기 데이터는 있지만 게시글 INSERT가 없다.
따라서 비어 있지 않은 결과·실제 제목 검색·두 번째 페이지를 검증하려면 **격리된 내장 HSQL**에만 테스트 데이터를 별도로 넣는다.
`tests/fixtures/egovframe-seed.sql`의 가상 게시글 12개는 실제 Java/SQL 조회 경로를 통과한다. HTTP 응답을 mock으로 바꾸는 것이 아니다.
기관 DB에는 이 SQL을 실행하지 않는다. 앞의 서버를 종료한 뒤 같은 셸에서 Stempeed 루트로 돌아가 준비된 JAR를 실행한다.

```sh
java -jar "$scratch_dir/server/target/egovframe-boot-simple-backend-5.1.0.jar" \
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
JWT는 개발 서버 메모리만 사용한다. 루프백 개발 서버를 서로 다른 포트에서 실행하면 각각 별도의 로그인 세션을 사용한다. 같은 포트의 Nexacro 호스트와 업무 화면은 한 세션을 공유한다. 브라우저 세션 쿠키는 HTTP loopback 전용이므로 Secure가 없으며 운영 사용 불가다.
로그아웃은 vault의 자격증명을 삭제한다. upstream JWT 자체의 서버측 폐기를 보장하지 않는다.
인증 및 저장 계약은 [ADR-0006](../../docs/decisions/0006-egovframe-auth-and-write-boundary.md)에 있다.

## 선택적 게시글 편집 실행

Java 17, Maven, Node.js 22, Git, tar, OpenSSL이 필요하다. Stempeed 루트에서 Bash로 실행한다.
공식 소스와 확장 빌드 디렉터리를 각각 새로 만들고, 별도 JAR와 폐기 가능한 내장 HSQL에 마이그레이션과 합성 게시글 12건을 적용한다.

```bash
set -euo pipefail
repo_dir="$(pwd -P)"
scratch_dir="$(mktemp -d)"
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git "$scratch_dir/upstream"
git -C "$scratch_dir/upstream" checkout --detach 8194e04822d439e204f0a21f2d2840c7ec0ec807
node integrations/egovframe/editor/prepare.mjs "$scratch_dir/upstream" "$scratch_dir/server"
cd "$scratch_dir/server"
mvn -B -ntp -Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest package
export EGOV_JWT_SECRET="$(openssl rand -hex 32)"
export EGOV_CRYPTO_KEY="$(openssl rand -hex 16)"
java -jar target/egovframe-boot-simple-backend-5.1.0.jar \
  --server.address=127.0.0.1 --server.port=8080 --stempeed.editor.enabled=true \
  --Globals.DbType=hsql --spring.sql.init.mode=always --spring.sql.init.encoding=UTF-8 \
  "--spring.sql.init.data-locations=file:$repo_dir/integrations/egovframe/editor/migration.sql,file:$repo_dir/tests/fixtures/egovframe-seed.sql,file:$repo_dir/tests/fixtures/egovframe-assignment-seed.sql,file:$repo_dir/tests/fixtures/egovframe-assignment-load-seed.sql"
```

두 번째 터미널에서 Stempeed 루트로 이동해 다음을 실행한다.

```bash
npm ci --ignore-scripts
STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 \
  STEMPEED_EGOV_AUTH=1 STEMPEED_EGOV_EDITOR=1 npm run dev:egovframe
```

`http://127.0.0.1:4174`에서 격리된 공식 샘플 관리자 계정으로 로그인하고, 게시글을 열어 제목이나 본문을 수정한다.
저장 후 서버 버전을 확인하면 현재 제목·본문·버전을 다시 조회한다. Java 서버는 최초 작성자와 관리자에게만 편집용 상세 조회와 저장을 허용한다.
`If-Match`가 오래되면 412를 반환한다. 충돌이나 응답 유실 뒤에는 서버 값을 다시 읽고 초안을 비교한다.
같은 DB에 기존 클라이언트가 무조건 PUT을 보내면 이후 편집을 덮어쓸 수 있다. 실행 환경과 검증 범위는 [현재 상태](../../docs/PROGRESS.md)에서 확인한다.

같은 화면에서 **업무 배정표 열기**를 선택하면 로그인한 사용자가 조회할 수 있는 업무가 표시된다. 업무명과 예상 시간을 편집한 뒤 저장하고 다시 조회한다. 일반 계정은 자기 배정만, 관리자는 전체 배정을 조회·수정할 수 있다. 메뉴나 탭으로 게시판에 돌아가도 검색어와 편집 중인 값은 보존된다. 같은 출처의 Nexacro 폼에서도 이 두 화면을 연다. [Nexacro 실행 안내](../nexacro24/README.md)

### 업무 배정표 XLSX와 인쇄

1. **업무 배정표 열기**에서 업무명이나 번호로 검색한 뒤 **조회 결과 XLSX 내보내기**를 선택한다. 파일에는 현재 검색 결과와 표에 반영된 미저장 수정이 포함된다.
2. Excel에서 `업무 배정표` 시트의 **업무명**과 **예상 시간**을 수정한다. 첫 행의 열 제목과 **배정 ID**, **버전**의 텍스트 값을 유지한다. 업무명은 공백만으로 채울 수 없으며 최대 80 UTF-16 단위다. 시간은 0~999의 정수 또는 빈 칸으로 입력한다.
3. **XLSX 가져오기**로 파일을 선택한다. 오류가 표시되면 해당 셀을 고친다. 최신 서버 버전과 계정의 조회 범위를 통과한 변경은 **파일 변경 적용**으로 표에 반영한 뒤 **배정표 저장**으로 저장한다. 일반 사용자는 자기 배정만 수정할 수 있으며 관리자는 전체를 수정할 수 있다.
4. **조회 결과 인쇄**를 선택하면 현재 검색 조건, 건수와 표가 브라우저 인쇄 화면에 표시된다. 미저장 수정이 포함된 경우 보고서에 표시한다.

가져오기는 서버 기준에서 파일이 바꾼 셀을 적용하고, 다른 셀의 화면 초안은 유지한다. 파일과 화면에서 같은 셀을 서로 다르게 수정하면 셀 주소를 표시하고 파일 변경을 적용하지 않는다. 예상 시간에는 백분율·날짜·시각·기간 서식을 사용할 수 없다.

내보내기와 인쇄는 실행할 때마다 서버의 최신 조회 범위를 확인한다. 세션이 끝났거나 권한 또는 조회 결과를 확인할 수 없으면 파일과 보고서 생성을 중단한다.

가져오기는 내보낸 형식의 단일 시트 `.xlsx`를 사용한다. 빈 서식 행을 제외한 배정 최대 1,000건, 파일 1 MiB, ZIP 해제 크기 합계 2 MiB까지 처리한다. 수식이 있는 셀과 유형·권한·버전 오류를 발견하면 파일의 변경을 적용하지 않는다.
