# 현재 상태

현재: **pre-alpha 0.0.0 / S1 기반 + G1a eGovFrame 공개 조회 예제 기능 브랜치**.
main, PR #3(S1), 그 위의 G1a 후속 변경을 구분한다. ADR-0003의 공개 API는 여전히 검토 제안이다.

## 실제 구현
Scope, 스칼라 Dataset 원본/변경 추적·로컬 accept/reject, 선택적 스키마/입력 검증,
Workbench 초안·오류·ARIA·키보드·조합 보류. core/data의 추가 변경은 없다.
새 예제는 고정 eGovFrame `/board` 응답을 검증하여 Dataset에 반영하는 읽기 전용 목록/검색/페이지다.
요청 취소·타임아웃·역순 응답·HTTP/업무 오류·로컬 revision 변경 시 기존 결과를 보호한다.
개발 전용 GET 경로 연결, upstream pin, 실제 Java 백엔드/브라우저 CI 실행 경로를 추가했다.
제품 목표별 수용 조건은 `PRODUCT.md`, 재정렬된 개발 순서는 `ROADMAP.md`에 있다.

## 검증
기존 119개를 유지한 로컬 Node/타입/정책/HTTP 검사 **180/180 통과**.
이 숫자는 실제 Java 백엔드·브라우저 검사 수를 포함하지 않는다.
로컬은 사전 설치된 TypeScript 5.8.3 사용. npm 다운로드 설치는 DNS 문제로 실패했다.
실제 upstream/실제 URL 브라우저 결과는 해당 커밋 CI와 `verification/G1a-egovframe.md`를 확인한다.
이전 메모리 DOM 27개 성공을 새로운 실서버 E2E 성공으로 바꾸어 보고하지 않는다.

## 아직 없는 것
로그인·서버 권한/CSRF 통합·편집 저장/재조회 전체 흐름, 범용 Transaction,
엔터프라이즈 Grid, Nexacro 실제 호스트/원복, KRDS 테마/준수 검증, IDE·Excel·리포트·MCP,
폐쇄망 재현 빌드·배포/업데이트·LTS·인증/공식 채택.
실제 Windows 한글 IME·스크린리더도 미검증. G1a는 G1b 완료를 뜻하지 않는다.

npm 게시·main 자동 병합·기관 운영 적용은 하지 않았다. 다음 단위는 `HANDOFF.md`.


## 중단 복구·통합 (2026-11-30)
단일 후속 기준은 PR #9의 `work/egovframe-readonly-20261130`이다. #8/#10은 대체 구현 비교 이력으로 보존하며 동시 병합하지 않는다.
#9 이전 일반 CI는 성공했으나 실제 Java 조회 검사는 초기 게시글 존재 가정으로 실패했다.
검토한 `shtdb.sql`에는 게시판/사용자 메타데이터만 있고 게시글 INSERT는 없다.
이번 수정은 기본 빈 DB와 합성 게시글 12행 DB를 각각 실제 서버에서 검사하도록 분리한다.
목록/검색/페이지/입력 오류/브라우저 검사를 제거하지 않았다. totalRecordCount 일치 검증도 추가했다.
기존 180개 → 로컬 183개 Node 검사 통과. 새 실제 Java/Chrome 결과는 해당 수정 SHA의 CI로 확인한다.
