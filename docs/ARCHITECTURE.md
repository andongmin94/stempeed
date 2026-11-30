# 아키텍처

## 현재 존재하는 경계

```text
examples/workbench      native DOM, inputs, local composition/focus state
    ├── @stempeed/data  Dataset: canonical business values and baseline
    └── @stempeed/core  Scope: deterministic resource disposal

scripts/               development-only policy check and loopback server
tests/                 Node tests and compile-time API contracts
```

`core`와 `data`는 현재 독립 패키지다. 억지로 상호 의존시키지 않는다.
각 패키지를 `tsc -b`로 자체 `dist/`에 컴파일한다. 예제는 그 출력 모듈을 직접 사용한다.
임의 VDOM·반응성 엔진·컴포넌트 DSL은 아직 없다. 예제 DOM 코드를 범용 렌더러라고 부르지 않는다.

## 상태와 생명주기
Dataset가 업무 값과 원본을 소유한다. 읽기 결과는 불변 스냅샷이며 수정은 메서드로만 한다.
네이티브 입력은 조합 중인 문자열·포커스 같은 일시적인 UI 상태만 가진다.
행 DOM은 ID로 재사용하여 입력마다 전체 화면을 교체하지 않는다.
Scope는 이벤트 및 구독 해제 함수를 소유한다. 행 삭제 시 행 리소스도 해제한다.

구독은 동기 통지이며 통지 중 같은 Dataset의 재진입 변경을 막는다.
구독자 오류는 다른 구독자에게 전파를 중단하지 않고 통지 후 별도 AggregateError로 보고한다.
값 변경 자체는 이미 완료되므로 해당 예외를 서버 실패처럼 보고 자동 재시도하면 안 된다.

## 계획된 경계 — 미구현

| 영역 | 책임 | 코어에 넣지 않을 것 |
|---|---|---|
| UI / Grid | 입력, 접근성, 편집, 가상화, 레이아웃 | 별도 업무 데이터 저장소 |
| Transaction | 취소, 요청 순서, 변경분 저장·응답 합치기 | 인증·권한의 클라이언트 단독 판정 |
| Nexacro Bridge | 환경별 임베딩, 메시지, 세션 연동 | 호환 API를 일반 코어에 혼합 |
| Spring/eGovFrame 전체 업무 | 로그인/저장·권한·API 계약·오류 규약 (조회는 아래 S2-read) | Java를 브라우저 실행의 필수 의존성으로 지정 |
| IDE | IntelliJ 우선 편집·미리보기, VS Code 후속 | 별도 독립 Studio 전체 구축 |
| AI/DevTools | 명시적 조회·명령·관찰 API | 개인정보 자동 외부 전송 |

Bridge와 Transaction 구현 전 정확한 Nexacro 버전, NRE/WRE, 실제 문서상 지원 API,
origin 정책, 세션/CSRF, 실패·취소·롤백 조건을 실증해야 한다.
기존 백엔드 무수정·100% 변환·상용 Grid 수준의 성능은 현재 보장하지 않는다.

## S2-read 추가 경계 (2026-11-30)

`examples/egovframe/src/board.ts`는 pinned 공식 서버 DTO를 검증해 기존 Dataset로 투영하는 예제 어댑터다.
`page.ts`는 읽기 화면, `BoardQuery`는 요청 세대와 취소, Dataset은 확정 업무 값을 소유한다.
`/api/egov/board`는 `scripts/egov-proxy.mjs`의 개발 전용 GET allowlist다. 인증 헤더/쿠키를 전달하지 않는다.
`integrations/egovframe/reference.json`에 서버 소스를 고정한다. Java는 참조 서버/CI 환경일 뿐 브라우저 코어 의존성이 아니다.
일반 Transaction·로그인·저장·호환성인증을 완료한 경계가 아니다. 제품 목표와 관문은 PRODUCT/ACCEPTANCE를 따른다.
