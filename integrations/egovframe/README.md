# eGovFrame 첫 연동: 실제 백엔드 게시물 조회

**현재 범위는 익명 게시판 목록 GET / 제목 검색 / 페이지 이동뿐이다.**
로그인, 편집, 저장, 권한 연동, 서버 경쟁 갱신은 완료되지 않았다.
전체 eGovFrame 호환·공식 인증·KRDS 준수를 주장하지 않는다.

## 고정한 대상

`eGovFramework/egovframe-template-simple-backend` 커밋
`8194e04822d439e204f0a21f2d2840c7ec0ec807`, pom 표기 `5.1.0`, JDK 17.
최신 버전을 계속 따라가는 대신 `reference.json`의 커밋과 API 소스를 기준으로 검증한다.
단지 Spring을 쓴 임의 Node/Java 모의 서버를 공식 eGovFrame으로 부르지 않는다.

공식 소스: https://github.com/eGovFramework/egovframe-template-simple-backend/tree/8194e04822d439e204f0a21f2d2840c7ec0ec807

## 실제 실행

별도 터미널에서 공식 백엔드 소스를 해당 커밋으로 체크아웃한다.
JDK 17/Maven 및 의존성 다운로드가 필요하다. 기본 HSQL 개발 DB의 가상 시드를 사용한다.
업무기관의 DB·계정·주소를 사용하지 않는다.

```sh
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git
cd egovframe-template-simple-backend
git checkout --detach 8194e04822d439e204f0a21f2d2840c7ec0ec807
# 두 키는 서로 다른 임시 무작위 값. 저장소에 커밋하지 않는다.
export EGOV_JWT_SECRET="$(openssl rand -hex 32)"
export EGOV_CRYPTO_KEY="$(openssl rand -hex 24)"
mvn spring-boot:run -Dspring-boot.run.arguments="--server.address=127.0.0.1 --server.port=8080"
```

Stempeed 터미널(Linux/macOS/Git Bash):

```sh
npm ci --ignore-scripts
npm run check
EGOV_BACKEND_URL=http://127.0.0.1:8080 npm run dev
```

PowerShell에서는 `$env:EGOV_BACKEND_URL='http://127.0.0.1:8080'; npm run dev`.
브라우저에서 `http://127.0.0.1:4173/egovframe/`를 열고 **조회**를 누른다.
백엔드 설정이 없으면 503을 표시한다. 가상 성공 응답으로 전환하지 않는다.

## 계약

| 항목 | 확인한 규격 / 예제 처리 |
|---|---|
| 목록 | `GET /board` |
| 검색 | `bbsId`, `pageIndex`(1부터), `searchCnd=0`(제목), `searchWrd` |
| 성공 | HTTP 성공과 JSON `resultCode === 200`을 각각 확인 |
| 데이터 | `result.resultList`, `result.resultCnt`, `result.paginationInfo` |
| 필드 | bbsId, nttId, nttSj, inqireCo, frstRegisterNm, frstRegisterPnttm |
| 안전 정수 | Java long nttId가 JS 안전 정수 밖이면 거부. 이미 반올림된 ID를 문자열로 보존했다고 주장하지 않음 |
| 페이지 | 요청 페이지/응답 페이지, 총 건수, 중복 ID와 다른 게시판 행 검사 |
| 부가 정보 | user/첨부/게시판 메타데이터는 Dataset에 보관하거나 로그에 출력하지 않음 |
| 실패 | 기존 Dataset/원본/행 ID/revision 보존 |
| 경쟁 | 최신 조회만 적용. 취소·종료 후 응답 무시. 조회 중 revision이 바뀌면 덮어쓰기 금지 |

어댑터는 서버 응답 중 목록에 필요한 필드를 **명시적으로 투영**한다. 일반 Dataset의 알 수 없는 열
거부 정책을 바꾸는 것이 아니다. 날짜는 표시 문자열이며 달력·시간대를 검증하지 않는다.
문자열을 HTML로 렌더링하지 않는다. 저장 시 acceptChanges를 호출하는 구현은 없다.

## 개발 전용 연결 경계

`/api/egov/board`만 고정한 loopback 백엔드 `/board`로 전달한다.
GET만 허용하며 목적지/경로를 클라이언트가 지정할 수 없다. Host/Origin/Fetch Metadata,
파라미터 허용 목록·중복·길이, redirect 금지, 10초 제한, 2MB 응답 제한을 둔다.
쿠키·Authorization·Origin·forwarded 헤더를 백엔드에 전달하지 않고 Set-Cookie도 전달하지 않는다.
이것은 **인증 프록시가 아니며** 인증 기능을 켜려면 별도 세션·CSRF 계약이 필요하다.
기존 Workbench CSP는 connect-src 'none'을 유지하고 새 예제 페이지만 'self'를 허용한다.
운영용 리버스 프록시·XSS 전체 방어·인증 보안 검증을 완료한 것으로 취급하지 않는다.

## 검증 수준

- `npm run check`: 모의 응답 계약/실패/경쟁과 실제 로컬 HTTP 체인 검사. 공식 백엔드 실증과 다르다.
- `/tests/egovframe.html`: 모의 응답 DOM 검사.
- `EGOV_BACKEND_URL=... npm run test:egov`: 실행 중인 실제 개발용 백엔드의 시드 목록/제목 검색 검사.
- `CHROME_BIN=... npm run test:browser`: 실제 URL로 Workbench와 예제 DOM 회귀 검사.
- `CHROME_BIN=... EGOV_BACKEND_URL=... node scripts/check-browser.mjs --live-egov`: 실제 백엔드 → 프록시 → Dataset → DOM 검사.
- CI의 `Pinned eGovFrame read integration`은 고정 소스/JDK 17/HSQL로 직접 기동하며 모의 fallback이 없다.

정확한 성공 여부는 해당 커밋의 Checks와 `docs/verification/S2-egov-read.md`를 확인한다.
다른 버전·Nexacro 호스트·실물 Windows IME·스크린리더·로그인/저장 검증을 대신하지 않는다.
