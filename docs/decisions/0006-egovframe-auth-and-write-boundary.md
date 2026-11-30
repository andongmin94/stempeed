# ADR-0006: G1b 인증 실험과 안전한 저장의 선행 조건

상태: 예제/개발 서버 내부 구현. 공개 런타임 API 채택이나 운영 보안 승인이 아니다.
기존 PR #9에서 계속하며 ADR-0003의 검토 상태는 바꾸지 않는다.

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

다음 저장 단위는 별도 Java 연동 예제에서 **제목/본문만 변경하는 조건부 PATCH 계약**을 제안한다.
서버 권한 검사, 원자적인 버전/원본 비교, 409/412, 변경하지 않은 열 보존, 재조회까지 실제 HSQL로 검증해야 한다.
이는 기존 서버 무수정 호환과 다르므로 upstream 소스를 몰래 바꾸거나 일반 호환성으로 포장하지 않는다.
클라이언트는 요청 스냅샷·revision·부분 승인 계약으로 저장 중 새 편집을 보존해야 한다.
지금은 쓰기 경로를 열지 않았으며 acceptChanges를 서버 저장 성공처럼 호출하지 않는다.

## 참고

정확한 파일/해시는 integrations/egovframe/upstream.json. Java 코드를 복사하지 않았다.
CSRF 설계 검토: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html
검사 결과는 ../verification/G1b-auth.md. 인증 성공은 보호 업무 API/저장/운영 보안 검증과 별개다.
