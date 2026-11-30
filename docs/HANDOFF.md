# 다음 세션 인계

## 먼저 확인
AGENTS → CONSTITUTION → PRODUCT → ARCHITECTURE/API → PROGRESS/ROADMAP → ADR-0003/0004/0005를 읽는다.
현재 main, PR #3의 S1 브랜치, E1 후속 PR/브랜치를 확인한다. 다른 작업을 덮어쓰거나 기능을 중복 작성하지 않는다.
API 제안을 owner가 상세 승인한 것으로 임의 변경하거나 공유 브랜치를 force-push하지 않는다.

## 이번에 바꾼 우선순위
최종 목표는 넥사크로 점진적 대체와 eGovFrame 생태계용 업무 프론트엔드다.
완성형 Grid 개발 뒤 서버 연동이라는 순서를 바꿨다. PRODUCT.md의 요구 추적표와 ROADMAP의 실증 조건으로 작업을 평가한다.
테스트 개수 증가나 예제 완성만으로 제품 목표를 달성했다고 말하지 않는다.

## E1 코드와 검사
integrations/egovframe-simple/src/board.ts: 고정한 공식 백엔드의 공개 목록 계약, whitelist projection,
안전 정수 ID, HTTP/resultCode 검사, 크기/시간 제한, 취소와 순서 처리, dirty/revision 덮어쓰기 방지.
examples/egovframe: 이 어댑터/기존 Dataset을 쓰는 네이티브 조회 화면. 별도 업무 store/외부 UI 엔진은 없다.
scripts/egov-proxy.mjs: 개발용 loopback GET /board 중계. 인증 헤더/쿠키와 임의 목적지를 전달하지 않는다.

`npm run clean && npm run check`: 로컬 148/148. npm offline 설치는 캐시 부족으로 실패했고 정확한 사전 설치 tsc를 사용했다.
실제 Java CI는 .github/workflows/egovframe-integration.yml과 해당 SHA의 Actions 결과로 확인한다.
공식 소스 SHA는 upstream.json이다. fixture 통과를 실제 백엔드 통과로 보고하지 않는다.
브라우저 바이너리가 없는 이번 환경에서는 새 화면 DOM/실제 URL E2E를 실행하지 못했다. #1의 실물 IME도 미완료다.

## 다음 한정 작업
1. 일반 CI와 실제 Java 연동 CI를 먼저 확인한다. 실패하면 원인을 수정하고 검증을 우회/약화하지 않는다.
2. 실제 URL 브라우저에서 조회→검색→실패→취소→이전 결과 보존을 검사하고 가능한 CI 환경에서 자동화한다.
3. E2 인증·저장 API의 공식 계약을 같은 커밋 기준으로 분석한다. 쿠키/CSRF/비밀번호 처리/권한/만료를 확인하고
   단일 업무 화면의 저장 요청 스냅샷·서버 응답·후속 편집 보존을 ADR/테스트로 설계한다.
4. E2 뒤 M1에서 지원할 Nexacro 버전과 NRE/WRE를 명시하고 임베딩/인증/원복 실험을 분리한다.

KRDS·고밀도 테마는 하나의 컴포넌트 계약 위 토큰/밀도/패턴으로 설계한다. 접근성은 P0 완료 조건이다.
지금부터 숫자 입력 예제만 계속 늘리거나 IDE/범용 엔진 재설계로 우회하지 않는다.
acceptChanges는 서버 저장이 아니다. 저장 중 무조건 호출하여 추가 편집을 지우지 않는다.
전체 호환/공식 채택/GS인증/오프라인 설치/장기지원은 확인 전 주장하지 않는다.
