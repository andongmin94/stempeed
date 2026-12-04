# ADR-0006: G1b 인증 실험과 안전한 저장의 선행 조건

상태: 예제/개발 서버 내부 구현. 공개 런타임 API 채택이나 운영 보안 승인이 아니다.
인증 실험은 PR #9에서 시작했고 `main`에서 게시글 편집을 추가했다. ADR-0003의 설계 상태는 제안 단계다.

## 확인한 upstream 계약

고정 backend 8194e04822d439e204f0a21f2d2840c7ec0ec807:
- POST /auth/login-jwt: id, password(1차 digest), userSe=USR. 성공 resultCode는 문자열 "200", 실패는 "300".
- 1차 digest는 Base64(SHA-256(UTF8(id + password))). 서버가 다시 해싱한다. 이 digest도 재사용 가능한 자격증명이므로 로그/저장 금지.
- ACCESS_TOKEN HttpOnly 쿠키로 JWT 발급. /auth/me는 HTTP 200 안에 문자열 "401"을 줄 수도 있으므로 본문 코드를 검사한다.
- /auth/logout은 쿠키를 지운다. JWT 서버측 폐기 기능이라고 주장하지 않는다.
- SecurityConfig는 stateless JWT이고 Spring CSRF 필터를 disable한다. 이를 운영 보안 완료로 해석하지 않는다.

## 구현 범위

STEMPEED_EGOV_AUTH=1일 때만 loopback 개발 서버에 session/login/logout 세 경로를 연다.
브라우저에는 독립적인 HttpOnly/SameSite=Strict 세션 핸들만 주고, upstream JWT는 서버 메모리에만 둔다.
세션 64개, 절대 수명 30분, 로그인 시 핸들/CSRF 회전. 로그아웃/만료/종료 시 자격증명을 제거한다.
JSON + 커스텀 헤더 + 세션별 CSRF + 정확한 POST Origin + Host/Fetch Metadata 검사. CORS 허용 없음.
요청/응답 용량, 전체 요청 시간, 세션/전체 로그인 버스트를 제한한다. 클라이언트 Cookie/Authorization은 임의 전달하지 않는다.
조회 GET /board는 종전대로 익명이며 역할을 클라이언트 권한 판정에 사용하지 않는다.
세션 상태 실패는 unknown으로 표시한다. 늦은 응답으로 로그아웃/종료 뒤 UI가 인증됨으로 바뀌지 않도록 세대를 검사한다.
브라우저 영구 저장소에 비밀번호/digest/JWT/세션 상태를 저장하지 않는다. 비밀번호 입력은 제출 즉시 비운다.

HTTP loopback만 지원하므로 로컬 세션 쿠키의 Secure 속성은 사용하지 않는다. 운영 TLS·분산 세션·MFA·SSO·계정 잠금·감사로그·JWT 폐기·기관 정책은 미구현이다.
GET session은 필요하면 익명 세션을 만들지만 커스텀 헤더와 same-origin 경계가 필요하다.
테스트 전용 auth-live 페이지는 smoke runner의 명시적 옵션에만 존재한다. 일반 CLI는 이를 제공하지 않는다.
이 인증 어댑터는 개발 전용이며 브라우저 프레임워크의 두 번째 업무 store가 아니다.

## 저장 API를 바로 연결하지 않은 이유

EgovBoard_SQL_hsql.xml의 updateBoardArticle는 제목/본문 외 NTCR_ID, NTCR_NM, PASSWORD,
NTCE_BGNDE, NTCE_ENDDE, ATCH_FILE_ID 등을 함께 갱신한다.
BbsManageDetailItemResponseDTO에는 ntceBgnde/ntceEndde/ntcrId가 없다.
따라서 조회한 제목/본문만 PUT하면 보이지 않는 기존 값을 보존한다고 보장할 수 없다.
또한 UPDATE의 WHERE는 게시판/게시물 ID이며 버전 조건이 없다. 프론트에서 먼저 GET 후 비교해도
그 GET과 PUT 사이 다른 사용자의 수정까지 원자적으로 보호하지 못한다.

이 제약 때문에 편집 예제는 별도 Java 확장에 제목·본문만 갱신하는 조건부 PATCH를 구현한다.

## 참고

정확한 파일/해시는 integrations/egovframe/upstream.json. Java 코드를 복사하지 않았다.
CSRF 설계 검토: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
검사 결과는 ../verification/G1b-auth.md. 인증 성공은 보호 업무 API/저장/운영 보안 검증과 별개다.

## 구현한 게시글 편집 계약

- 브라우저는 `/api/egov/auth/articles/{boardId}/{articleId}`, Java 확장은 `/stempeed/articles/{boardId}/{articleId}`에서 GET/PATCH를 제공한다. Java의 `stempeed.editor.enabled`와 개발 서버의 인증·편집 옵션을 켜야 한다. 브라우저의 세션 쿠키는 예제 서버에서 처리하고, Java에는 세션에 보관한 JWT를 전달한다.
- Java는 인증된 사용자의 고유 ID와 최초 작성자 ID(`FRST_REGISTER_ID`)가 일치하거나 `ROLE_ADMIN` 권한이 있을 때 사용 중인 게시글의 편집용 상세 조회와 저장을 허용한다. 미인증은 401, 권한 부족은 403, 없는 게시글은 404다.
- GET과 성공한 PATCH는 `{boardId, articleId, title, body, version}`과 강한 ETag를 반환한다. `version`은 음이 아닌 10진 문자열이다. PATCH에는 JSON `{title, body}`와 큰따옴표로 감싼 버전의 `If-Match`가 필요하다. 제목은 100, 본문은 4,000 UTF-16 코드 단위까지이며 각각 공백 이외의 문자를 포함해야 한다. 버전 조건 누락은 428, 버전 불일치는 412다.
- 단일 SQL UPDATE가 사용 여부·권한·버전을 함께 검사하고 제목과 본문만 갱신한다. HSQL 트리거는 제목 또는 본문 UPDATE에 맞춰 `STEMPEED_VERSION`을 증가시킨다. 기존 PUT의 변경도 다음 PATCH에서 감지되지만, 기존 PUT 자체에는 버전 조건이 없어 뒤늦게 도착하면 최신 값을 덮어쓸 수 있다.
- 화면은 제출한 제목·본문과 새 버전이 확인된 응답을 기준으로 반영하고 저장 중 추가된 입력은 유지한다. 412 또는 전달 결과가 불확실한 경우 재전송을 보류한다. GET으로 서버 값을 비교하고 기준이 달라졌으면 사용자가 초안을 검토한다. [실행 안내](../../integrations/egovframe/README.md#선택적-게시글-편집-실행)
- 본문 입력란은 브라우저의 LF 줄바꿈으로 표시한다. 조합을 취소하거나 입력을 되돌려 표시값이 서버 기준과 같아지면 Dataset은 서버가 보낸 원래 줄바꿈을 유지한다. 제목만 수정해 저장할 때도 본문의 원본 줄바꿈이 보존된다.
- 버전 조회 응답이 도착할 때 제목이나 본문이 조합 중이고 서버 기준 버전이 달라졌으면 초안과 서버 값을 비교한다. 사용자는 조합을 마친 뒤 비교 결과를 선택한다. 게시글과 배정표 모두 저장 요청을 보낸 뒤 원래 값으로 되돌린 필드를 412 충돌 비교에 포함한다.
- 다른 탭의 로그아웃이나 계정 전환으로 쓰기 요청이 `403 csrf_rejected`를 받으면 편집 화면을 잠그고 세션을 다시 확인한다. 서버가 반환한 게시글·배정 권한 거부는 기존 세션을 유지한다.

## 업무 배정 일괄 저장

인증·편집을 켜면 개발 서버의 `/api/egov/auth/assignments`가 Java의 `/stempeed/assignments`에 연결된다. GET은 `{rows:[{id, taskName, estimatedHours, version}]}`을 반환한다. GET과 PATCH 모두 현재 세션의 CSRF 값을 요구한다. 사용자는 자기 배정만, 관리자는 모든 배정을 조회·수정한다.

PATCH는 `{changes:[...]}`로 변경한 행과 각 행의 서버 기준 버전을 보낸다. ID는 고유한 양의 안전 정수, 버전은 10진 문자열, 업무명은 공백 외 문자를 포함해 80자 이내, 예상 시간은 0~999의 정수 또는 null이다. 한 번에 최대 1,000행을 지원한다. 서버는 같은 트랜잭션 안에서 권한과 버전을 확인해 갱신한다. 없는 행, 권한 부족 또는 버전 불일치가 한 건이라도 있으면 앞에서 적용한 행까지 롤백한다. 성공 응답에는 실제 갱신된 행과 새 버전이 담긴다.

화면은 응답에 포함된 모든 행을 제출 시점 값과 대조하고 저장 중 추가한 입력을 초안으로 유지한다. 실패·충돌·결과 불명 이후에는 재조회해 서버 값과 비교한다. 권한을 잃은 행을 임의로 재저장하지 않는다.

### 파일 DB를 복원했을 때의 버전

기본 메모리 DB의 시작 버전은 `0`이다. 파일 HSQL에서는 카탈로그 세대별로 별도의 10진수 구간을 사용한다. 게시글과 배정표 모두 GET이 반환한 버전을 그대로 저장 조건으로 보내며, 한 번 저장하면 1 증가한다. 같은 파일의 정상 재기동에는 기존 세대를 사용하고 백업을 복원할 때는 새 세대를 부여한다. 복원 전 버전으로 보낸 저장 요청은 복원 후 정상 편집을 거쳐도 412로 거절된다. [파일 DB 운영 절차](../../integrations/egovframe/RECOVERY.md)

## Nexacro Desktop WRE 24.0.0.600과 공유하는 개발 세션

- 로컬 합성 WRE, 인증, 편집 및 Java 백엔드를 모두 설정하면 같은 개발 서버가 `/nexacro/index.html`과 `/board-work`를 제공한다. 편집 페이지의 허용 프레임 출처는 `'self'`다. 별도 포트의 호스트는 기존 공개 목록을 사용한다.
- Nexacro 폼에서 샘플 계정으로 로그인한다. 게시판은 자체 세션 조회로 서버가 확인한 사용자와 CSRF를 받는다. 요청별 세션 유효성, 작성자·관리자 권한, DB 버전 조건은 기존 편집 경계가 검증한다. 호스트가 전달한 사용자 ID를 신원 증명으로 사용하지 않는다.
- 편집기는 상세 GET에도 자신이 조회한 세션의 CSRF 값을 보낸다. 다른 탭에서 계정이 바뀌면 서버는 이전 세션에 연결된 조회를 거절한다. 기존 인증된 직접 GET 호출은 예상 세션 헤더를 생략할 수 있다.
- 호스트에서 로그아웃을 시작하거나 인증 확인이 실패하면 게시판은 편집을 잠근다. 호스트의 확인이 끝나면 게시판이 서버 세션을 다시 읽는다. 만료 뒤 저장 요청이 401이면 양쪽이 편집을 중단한다. 로그아웃 또는 만료 후 도착한 요청은 Java에 쓰기를 전송하지 않는다. 이미 서버가 확정한 쓰기에는 해당 시점의 결과가 유지된다.
- 설치된 SDK에서 생성한 호스트 진입 HTML에만 전용 CSP를 설정한다. 게시판과 API는 기존 스크립트·CSRF·출처 제한을 유지한다. 기관별 기존 SSO를 연결하려면 해당 인증 제공자의 서버 계약이 필요하다. [호스트 재현 절차](../../integrations/nexacro24/README.md)
