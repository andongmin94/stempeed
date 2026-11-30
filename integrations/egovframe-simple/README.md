# eGovFrame simple-backend 조회 실증

**범위: upstream.json으로 고정한 공식 예제의 GET /board.** 로그인·상세·수정·저장·모든 eGovFrame 버전 호환을 제공하지 않는다.
현재 레퍼런스는 5.1.0 소스의 특정 커밋이다. 이전 채팅의 4.x/5.0 언급을 이 어댑터의 지원 버전으로 간주하지 않는다.

## 실제 서버로 실행

공식 샘플을 기관 서비스와 분리된 개발 폴더에 준비한다. 아래 checkout은 신규 clone한 폴더에서 실행한다.

```sh
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git egovframe-pilot-backend
cd egovframe-pilot-backend
git checkout 8194e04822d439e204f0a21f2d2840c7ec0ec807
# Java 17과 Maven을 준비한다. 운영 키/계정/업무 데이터는 넣지 않는다.
# EGOV_JWT_SECRET/EGOV_CRYPTO_KEY는 공식 README에 따라 서로 다른 난수로 주입한다.
mvn spring-boot:run -Dspring-boot.run.arguments="--server.address=127.0.0.1 --server.port=8080"
```

다른 터미널의 Stempeed 폴더에서:

```sh
npm ci --ignore-scripts
# Linux/macOS
EGOV_BACKEND_ORIGIN=http://127.0.0.1:8080 npm run dev
# PowerShell은 아래 두 줄을 대신 사용
# $env:EGOV_BACKEND_ORIGIN='http://127.0.0.1:8080'
# npm run dev
```

`http://127.0.0.1:4173/egovframe`을 연다. 미설정 시 503이며 가상 데이터로 대체하지 않는다.
기관 내부 URL/실제 개인정보/실제 인증 쿠키를 사용하지 않는다. 중계는 loopback GET만 허용한다.
워크벤치 루트의 메모리 편집 데모와 `/egovframe`의 실제 HTTP 조회 화면을 혼동하지 않는다.

## 자동 검사

`npm run check`: 가상 JSON/로컬 fixture 서버로 계약·오류·응답 경쟁·프록시 제한을 확인한다.

`EGOV_BACKEND_ORIGIN=http://127.0.0.1:8080 npm run test:egovframe-live`:
실행 중인 실제 샘플의 초기 목록, Dataset 로딩, 같은 출처 중계, 빈 검색 결과를 확인한다. 환경변수/서버가 없으면 실패한다.
이 CLI만으로 서버 소스의 SHA를 입증할 수는 없다. CI는 upstream.json의 SHA로 checkout하여 빌드한다.

`.github/workflows/egovframe-integration.yml`: 고정한 공식 소스의 Java 서버를 실제로 빌드/기동한 후 동일 검사를 실행한다.
이 검사는 Node HTTP 통합 검사이며 브라우저 CORS/CSP/DOM/실물 IME 검사가 아니다.

## 데이터 계약과 출처

`GET /board?bbsId=...&pageIndex=1&searchCnd=0&searchWrd=...`.
이번 어댑터의 제한: 게시판 ID 영숫자/하이픈/밑줄 1~64자, 페이지 1~100000, 검색어 200 UTF-16 코드 단위 이하.
이 제한은 실증 범위이며 서버 전체의 지원 범위를 정의하지 않는다. 페이지 크기는 서버 paginationInfo를 따른다.

성공: HTTP 2xx와 숫자 resultCode=200. result.resultList/resultCnt/paginationInfo를 검사한다.
nttId/조회수/건수는 안전 정수로 처리하고 제목/작성자/날짜 문자열은 HTML로 해석하지 않는다.
불필요한 DTO 필드는 명시적으로 버린 뒤 기존 스칼라 Dataset 스키마에 넣는다.

[고정 소스](https://github.com/eGovFramework/egovframe-template-simple-backend/tree/8194e04822d439e204f0a21f2d2840c7ec0ec807).
필드/경로/응답 코드는 upstream.json의 Controller·DTO·ResponseCode를 읽고 독립 구현했다. Java 구현 코드를 복사하지 않았다.
브라우저 렌더링과 업무 엔진에는 React/Vue/Effect UI/Vercel UI SDK를 추가하지 않았다.
