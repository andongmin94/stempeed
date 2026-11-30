# 현재 상태

현재: **pre-alpha 0.0.0 / S1 기반 + G1a 공개 조회 + G1b-auth 선택적 인증 예제**.
단일 후속 개발 기준은 PR #9 / `work/egovframe-readonly-20261130`이다.
main, PR #3(S1), 그 위의 후속 변경을 구분한다. ADR-0003의 공개 API는 여전히 검토 제안이다.

## 실제 구현
Scope, 스칼라 Dataset 원본/변경 추적·로컬 accept/reject, 선택적 스키마/입력 검증,
Workbench 초안·오류·ARIA·키보드·조합 보류를 유지한다. core/data의 추가 변경은 없다.
고정 eGovFrame `/board`의 읽기 전용 목록/검색/페이지를 Dataset에 연결한다.
요청 취소·타임아웃·역순 응답·HTTP/업무 오류·로컬 revision 변경에서 기존 결과를 보호한다.

G1b-auth: opt-in 개발 서버 경계와 실제 폼으로 로그인·인증 상태 확인·로컬 로그아웃을 제공한다.
upstream JWT는 서버 메모리에만 두며 CSRF·Origin·세션 회전/절대 만료·용량/횟수·시간 제한을 적용한다.
기존 공개 조회는 계속 익명이다. 로그인 성공이 보호 업무 API나 운영 인증 완료를 뜻하지 않는다.
PUT이 미노출 열도 덮어쓰고 버전 검사를 하지 않는 것을 확인하여 쓰기 경로는 열지 않았다(ADR-0006).

## 검증
변경 전 183개를 보존하고 인증 서버 13개·클라이언트/검사 경계 8개를 더한 **204/204 로컬 검사 통과**.
strict TypeScript/타입 계약/의존성 정책 및 HTTP 모듈 그래프를 포함한다.
Linux Node22.16.0/npm10.9.2/사전 설치 TypeScript5.8.3 사용. 오프라인 npm 설치는 캐시 부재로 실패했다.

이전 `37c5756`은 Ubuntu/Windows CI, 실제 URL Workbench, 공식 Java/HSQL empty/seeded 조회 CI가 통과했다.
**새 인증 코드의 원격 결과는 새 SHA의 Checks/검증 댓글로 확인한다. 이전 성공을 재사용하지 않는다.**
새 live 경로는 관리자/일반 사용자 인증·실패·재확인·로그아웃과 실제 Chrome 폼 검사를 포함한다.
자세한 실행 범위는 `verification/G1b-auth.md`, 조회 기록은 `verification/G1a-egovframe.md`다.

## 아직 없는 것
보호 업무 API·편집/서버 저장·저장 중 새 편집/동시 저장 충돌 처리·전체 G1b,
범용 Transaction/Grid/Form, Nexacro 실제 호스트/원복, KRDS 테마/준수, IDE·Excel·리포트·MCP,
운영 인증/SSO·폐쇄망 재현 빌드·지원 체계·LTS·인증/공식 채택.
실물 Windows 한글 IME·스크린리더도 별도 미검증이다.
런타임 의존성·잠금 파일은 변경하지 않았으며 npm 게시·main 자동 병합·기관 운영 적용은 하지 않았다.

## 중단 복구 이력
응답 중단 뒤 생성된 중복 PR #8/#10은 종료했고 브랜치/커밋은 비교 이력으로 남겼다.
PR #9의 초기 live 실패는 공식 HSQL DB에 게시글이 있다고 가정한 데서 발생했다.
기본 빈 DB와 합성 12행 DB의 실제 서버 검사를 분리했고 기존 목록/검색/페이지 검사는 유지했다.
제품 기준은 `PRODUCT.md`/`ROADMAP.md`, 다음 단위는 `HANDOFF.md`를 따른다.
