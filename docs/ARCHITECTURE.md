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

## 계획된 제품 경계 — 범용 API는 미구현

| 영역 | 책임 | 코어에 넣지 않을 것 |
|---|---|---|
| UI / Grid | 입력, 접근성, 편집, 가상화, 레이아웃 | 별도 업무 데이터 저장소 |
| Transaction | 취소, 요청 순서, 변경분 저장·응답 합치기 | 인증·권한의 클라이언트 단독 판정 |
| Nexacro Bridge | 환경별 임베딩, 메시지, 세션 연동 | 호환 API를 일반 코어에 혼합 |
| Spring/eGovFrame | 서버 샘플, API 계약·오류 규약 | Java를 브라우저 실행의 필수 의존성으로 지정 |
| IDE | IntelliJ 우선 편집·미리보기, VS Code 후속 | 별도 독립 Studio 전체 구축 |
| AI/DevTools | 명시적 조회·명령·관찰 API | 개인정보 자동 외부 전송 |

Bridge와 Transaction 구현 전 정확한 Nexacro 버전, NRE/WRE, 실제 문서상 지원 API,
origin 정책, 세션/CSRF, 실패·취소·롤백 조건을 실증해야 한다.
기존 백엔드 무수정·100% 변환·상용 Grid 수준의 성능은 현재 보장하지 않는다.


## G1a 연동 실험의 추가 경계

`examples/egovframe` → 기존 Dataset/Scope + 브라우저 fetch.
`/api/egov/board` → 로컬 개발 서버의 고정 GET 연결 → pin된 공식 backend `/board`.
서버 요청/응답 계약은 `integrations/egovframe`에서 관리한다. 코어는 Java/eGovFrame을 import하지 않는다.
`BoardClient`는 예제 내부의 조회 조정자이며 공개 Transaction API가 아니다.
정규 행은 Dataset만 소유한다. 입력 검색 조건·pending·마지막 성공 페이지는 지역 표시/전송 메타데이터다.
`replace` 직전 요청 시작 revision과 dirty 상태를 확인해 읽기 응답으로 편집을 지우지 않는다.
게시글 한 건의 저장은 아래 G1b 예제가 담당한다. 범용 Transaction과 Nexacro session Bridge는 후속 경계다.

## G1b-auth 예제 경계
AuthClient/AuthView는 인증 메타데이터/비밀번호 입력만 관리한다. 업무 데이터는 여전히 Dataset이다.
개발 서버의 opt-in auth handler는 제한된 세션 vault이며 upstream JWT를 브라우저에 전달하지 않는다.
session/login/logout을 제공하고 기존 /board 읽기 proxy는 익명으로 남긴다.

## G1b 게시글 편집 예제

브라우저의 `ArticleEditor`는 선택한 게시글을 한 행의 Dataset으로 관리한다. 저장 시점의 스냅샷을 응답과 대조해 확정한 뒤, 전송 중 추가된 편집을 초안으로 유지한다.
인증된 개발 서버는 `/api/egov/auth/articles/{boardId}/{articleId}`의 GET/PATCH를 고정된 Java 확장 경로로 전달한다. PATCH에서 same-origin과 세션 CSRF 토큰을 검사한다.
Java 확장은 최초 작성자 또는 관리자 권한과 버전을 확인하고 HSQL에서 제목·본문만 조건부 갱신한다. 실행 조건과 충돌 처리는 [ADR-0006](decisions/0006-egovframe-auth-and-write-boundary.md)을 따른다.

## Nexacro 24 폼 안의 게시판 목록

Desktop WRE 폼이 `WebBrowser`를 생성해 개발 서버의 `/board-list`를 연다. 목록은 기존 `BoardClient`와 Dataset으로 공개 GET 조회·검색·페이지 이동만 수행한다.
개발 서버에서 `STEMPEED_NEXACRO_HOST_ORIGIN`으로 지정한 HTTP 루프백 출처 또는 함께 제공하는 합성 호스트가 이 문서를 프레임에 넣을 수 있다.
메모 값과 텍스트 선택은 호스트 입력란이 소유한다. 닫을 때 폼이 WebBrowser를 제거·해제하고 메모 입력란으로 포커스와 선택 범위를 돌려준다.

동일 출처 로그인 구성에서는 서버가 명시적으로 지정한 로컬 WRE 생성물을 `/nexacro/`에서 제공한다. Nexacro 폼의 로그인 컨트롤은 기존 AuthClient를 사용한다. `/board-work`의 별도 AuthClient는 동일한 HttpOnly 세션으로 서버에 현재 사용자와 CSRF를 조회한다. 부모 창의 알림은 상태 재확인이나 편집 잠금만 요청하며 자격증명·권한을 전달하지 않는다. 편집 데이터와 변경 추적은 기존 ArticleEditor의 Dataset이 맡는다. [공유 세션 계약](decisions/0006-egovframe-auth-and-write-boundary.md)

## 업무 메뉴와 배정표

편집을 켠 독립 화면과 Nexacro 내부 화면은 같은 메뉴를 사용한다. 게시판과 업무 배정표를 열면 탭마다 별도의 Scope가 조회·편집 작업과 이벤트를 소유한다. 탭을 바꿀 때는 화면을 숨기고 앞서 사용한 입력란이나 표의 선택 위치로 돌아간다. 닫기를 확정하면 화면의 리소스를 해제한다.

두 화면은 입력 조합 처리와 검증 메시지 연결, 표의 키보드 선택과 TSV 복사를 공유한다. 배정표는 보이는 행 주변과 활성 셀만 DOM에 유지한다. 업무 값·원본은 AssignmentsClient의 Dataset에 있고, 셀의 조합 중 텍스트와 커서는 입력란이 소유한다. 데이터 저장소의 공개 API 변경은 없다.

## 전환과 외부 연동

두 테마는 같은 DOM과 입력 동작을 사용하고, 가상화는 현재 테마의 실제 행 높이로 스크롤 위치를 계산한다. XLSX는 배정표의 고정 열을 사용한다. 파일에서 읽은 행은 권한과 버전 검사를 거쳐 기존 Dataset의 초안으로 적용하고 같은 Java 저장 API로 확정한다.

XFDL 도구는 개발 시점에 지원 컨트롤을 HTML로 변환한다. IDE는 HTML을 직접 편집하고 고정한 공개 검색 동작을 브라우저에서 미리 본다. SSO는 기존 세션 보관소에 접속하며 현재 역할은 Java 백엔드에서 읽는다. MCP는 서버가 허용한 행만 집계하고 승인·실행 기록을 로컬 파일에 남긴다. [SSO와 MCP 계약](../integrations/sso/README.md)
