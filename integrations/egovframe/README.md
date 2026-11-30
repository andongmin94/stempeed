# eGovFrame 첫 연결 · 공개 게시판 조회 (E1)

현재 범위는 **조회만**이다. `/egov/` 화면 → 선택적 개발 프록시 → 공식 샘플 `/board` →
명시적 DTO 검증 → 자체 Dataset 흐름을 구현한다. 가짜 데이터/가짜 저장 성공으로 폴백하지 않는다.
로그인, 글 편집·저장, 첨부파일, KRDS, 공식 인증, Nexacro 호환은 완료하지 않았다.

## 고정한 서버 계약
- 저장소: https://github.com/eGovFramework/egovframe-template-simple-backend
- 커밋: `8194e04822d439e204f0a21f2d2840c7ec0ec807` (main 소스의 pom 5.1.0, JDK 17)
- 기계 판독 기준: `target.json`. 5.x 전체/공식 릴리스의 호환 보장이 아니다.
- GET `/board?bbsId=BBSMSTR_AAAAAAAAAAAA&pageIndex=1&searchCnd=0&searchWrd=`
- 성공: HTTP 성공 **그리고** 정수 `resultCode === 200`; 데이터는 `result` 아래에 있다.
- `resultList`: bbsId, nttId(long), nttSj, inqireCo, frstRegisterNm, frstRegisterPnttm을 읽는다.
- `resultCnt`와 paginationInfo의 currentPageNo, recordCountPerPage, totalRecordCount를 검증한다.
- 명시적 DTO 필드만 보관한다. 서버의 user/기타 메타데이터를 통째로 Dataset에 저장하지 않는다.
- 목록 항목과 전체 페이지 검증이 끝나야 교체한다. 실패/취소/늦은 응답은 기존 행을 보존한다.

출처 파일 (위 커밋 고정, Java 코드 복사 없음):
`src/main/java/egovframework/let/cop/bbs/controller/EgovBBSManageApiController.java`,
`.../cop/bbs/dto/response/BbsManageListResponseDTO.java`, `BbsManageListItemResponseDTO.java`, `BbsDetailResponseDTO.java`,
`src/main/java/egovframework/com/cmm/service/IntermediateResultVO.java`, `.../cmm/ResponseCode.java`,
`pom.xml`, `src/main/resources/application.properties`.

## 실행 (운영 서버가 아닌 개인 PC의 폐기 가능한 공식 예제)

별도 폴더에 공식 저장소를 받고 지정한 SHA로 checkout한다. 해당 README의 JDK/환경변수 절차를 따른다.
샘플 계정/DB/보안 기본값을 운영에 배포하지 않는다. 서버 소스/컨트롤러/보안 코드는 바꾸지 않는다.

```sh
git clone https://github.com/eGovFramework/egovframe-template-simple-backend.git
git -C egovframe-template-simple-backend checkout 8194e04822d439e204f0a21f2d2840c7ec0ec807
# 별도 터미널, 위 프로젝트 폴더에서 임시 키 환경변수를 설정한 뒤 실행
mvn spring-boot:run -Dspring-boot.run.arguments="--server.address=127.0.0.1 --server.port=8080"
```

Stempeed 폴더에서:

```sh
npm ci --ignore-scripts
npm run check
# Bash
EGOV_BASE_URL=http://127.0.0.1:8080 npm run dev
# PowerShell에서는 $env:EGOV_BASE_URL='http://127.0.0.1:8080'; npm run dev
```

`http://127.0.0.1:4173/egov/`에서 조회한다. 환경변수가 없거나 서버가 중단됐으면 오류를 표시한다.
`npm run test:egov:live`도 같은 환경변수를 요구하며 **가동 중인 실제 서버**를 검사한다.
Node HTTP 통합 성공과 브라우저에서 렌더링까지 성공한 것은 각각 따로 기록한다.

## 안전 경계 / 제한
개발 프록시는 **리터럴 127.0.0.1의 고정 포트**, 공개 `/board`의 제목 검색 GET만 전달한다.
임의 URL/리디렉션/쓰기/쿠키·토큰 전달은 지원하지 않는다. 인증 우회를 위한 도구가 아니다.
서버 결과는 textContent로 출력한다. HTML 엔터티를 임의로 풀어 innerHTML에 넣지 않는다.
서버 페이징을 이용하며 가상 스크롤이나 완성형 Grid는 아니다. Java long 안전 정수 범위 밖 ID는 거부한다.

## 다음 단계
E2의 로그인/세션 만료/403/multipart 수정 계약 및 CSRF를 별도 설계한다. 실제 공식 프론트와 비교한다.
E3의 요청 스냅샷/부분 승인/저장 중 초안 보존 없이는 비동기 응답 후 acceptChanges를 호출하지 않는다.
