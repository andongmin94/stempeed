# 현재 상태

현재: **S1 기반 위 E1 eGovFrame 공개 목록 연동 실험 / pre-alpha**.
main, PR #3의 S1 브랜치, 그 위의 E1 후속 브랜치를 구분한다. ADR-0003은 여전히 API 검토 제안이다.

S0/S1 구현은 유지한다: Scope, 스칼라 Dataset, 원본/변경 추적, 스키마, 입력 초안/오류·키보드 처리.
이번에는 PRODUCT.md와 요구 추적표를 만들고 서버 연동을 완성형 Grid보다 앞에 두도록 ROADMAP을 수정했다.

E1 구현: 고정한 공식 simple-backend GET /board 어댑터, HTTP/응답/행 검증, 취소/응답 순서 보호,
기존 Dataset의 편집 보존, 목록 화면, loopback 조회 전용 중계, 실제 Java API를 대상으로 하는 별도 CI.
로그인·수정·저장은 구현하지 않았다. 개발 중계는 운영용 게이트웨이/인증 브리지와 다르다.

로컬 기존 119개 → 148개 Node 검사 통과. 새 브라우저 검사는 브라우저 실행 파일 부재로 미실행.
실제 Java CI는 해당 SHA의 결과/PR 댓글에서 확인한다. 워크플로 정의와 통과를 혼동하지 않는다.
`verification/E1-egovframe-read.md`에 fixture/실제 Java/브라우저/IME 증거를 구분했다.

미완료: 인증된 저장·응답 병합, Nexacro 임베딩/원복, 범용 Form/Grid/Application,
KRDS/업무용 테마, IntelliJ/VS Code 확장, AI 도구, 폐쇄망 설치·상용 지원·인증·공식 채택.
다음 주요 제품 단위는 E2의 인증/조회/편집/저장 한 화면이다. 상세 순서는 HANDOFF를 따른다.
