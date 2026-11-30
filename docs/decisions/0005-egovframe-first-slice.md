# ADR-0005: eGovFrame 연동을 앞당기고 공개 조회로 첫 경계를 검증

상태: 제품 우선순위 재정렬은 소유자가 요청. 조회 전용 예제 구현은 PR 검토 대상.
ADR-0003의 공개 API 승인이나 기존 PR 병합을 이 결정으로 대신하지 않는다.

## 배경과 결정
Dataset/입력 예제만 확장하는 방식은 넥사크로 대체 및 eGovFrame 연동 목표를 증명하지 못한다.
완성형 Grid 전 eGovFrame의 공식 분리형 백엔드에서 최소 업무 흐름을 검증한다.
첫 단계는 공개 GET /board 목록·검색·페이지다. 지원 revision은 `integrations/egovframe/upstream.json`에 고정한다.
로그인·권한·변경 저장은 다음 별도 단위이며 이번 단계의 성공으로 추정하지 않는다.

## 경계
예제는 `examples/egovframe`, 출처/계약은 `integrations/egovframe`에 둔다.
새 코어 패키지나 범용 Transaction API를 만들지 않는다. core/data 코드와 스키마 공개 API를 변경하지 않는다.
확정된 행은 Dataset에만 있다. 조회 상태/마지막 페이지 정보는 전송/표시 메타데이터다.
응답은 unknown에서 구조와 타입을 검사한 후 명시적으로 필요한 DTO 필드만 투영한다.
인증 사용자 객체와 원문 오류 메시지를 보관/출력하지 않는다. Java long은 JS 안전 정수 밖에서 거부한다.

새 조회는 이전 조회를 중단하며 AbortSignal을 무시하는 전송도 마지막 요청만 반영할 수 있다.
취소·타임아웃·비정상 응답은 기존 Dataset과 페이지 정보를 보존한다.
요청 후 Dataset revision이 달라졌으면 clean 상태로 되돌아왔어도 응답을 버린다.
구독 실패는 이미 반영된 데이터와 구분하고 같은 변경을 자동 재시도하지 않는다.

개발용 서버는 명시적인 127.0.0.1 origin과 GET /board 한 경로만 전달한다.
클라이언트 URL로 upstream을 고르지 않으며 Cookie/Authorization/Location/Set-Cookie를 중계하지 않는다.
Host/Origin과 허용 query를 검사하고 redirect·본문 크기·시간을 제한한다.
이는 인증 프록시·운영 BFF·Nexacro Bridge가 아니다. 외부/기관 서버에 바로 연결하도록 일반화하지 않는다.

## 대안과 비용
전체 Grid 우선은 서버 계약 검증을 늦추므로 선택하지 않는다.
React 예제를 포함시키면 독자 런타임 목표와 충돌하므로 HTTP 규격만 참고한다.
브라우저에 서버 URL/토큰을 하드코딩하거나 CORS를 전역 허용하지 않는다.
좁은 개발 프록시는 추가 코드 비용이 있지만 백엔드 무수정·same-origin 실험과 노출 경계를 명시할 수 있다.
공식 백엔드는 별도 CI checkout으로 실행한다. Java 의존성이 프론트엔드 runtime dependency로 들어오지 않는다.

## 검증
합성 fixture는 계약/실패 회귀 검사이며 실제 호환성의 증거가 아니다.
별도 CI는 고정 공식 소스를 수정 없이 빌드해 내장 HSQL 샘플을 사용한다.
본 작업은 운영용 보안/CSRF/개인정보 검증, 로그인·저장, Nexacro·KRDS 준수를 증명하지 않는다.
