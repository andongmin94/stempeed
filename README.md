# Stempeed · 스템피드

**Independent enterprise framework built with TypeScript and web standards.**

TypeScript와 웹 표준으로 만드는 독립적인 오픈소스 엔터프라이즈 프레임워크.
공공·기업 업무 시스템의 점진적 전환과 eGovFrame 연동 선택지를 지향하며, React·Vue·Effect UI의 포크나 래퍼가 아닙니다.

> **Pre-alpha / 0.0.0.** 상용 사용, Nexacro 호환, eGovFrame 연동, 대용량 Grid 또는
> 접근성 인증이 완료된 제품이 아닙니다. S1 스키마 공개 API의 설계 상태는 ADR-0003의 제안 단계입니다.

## 지금 실행되는 것

게시판과 업무 배정표에는 공공 서비스·고밀도 업무 테마와 XLSX 가져오기·내보내기, 조회 결과 인쇄가 있습니다. 기존 Desktop FDL 2.1 화면은 지원 컨트롤을 HTML로 옮기고 수동 이전 항목을 확인할 수 있습니다. 기관 연동 시험용 SSO, 승인형 MCP 집계와 Linux 폐쇄망 설치는 각각 켜서 사용합니다. [테마](integrations/egovframe/THEMES.md) · [배정표 파일·인쇄](integrations/egovframe/README.md) · [화면 전환과 IDE](tools/xfdl/README.md) · [SSO와 MCP](integrations/sso/README.md) · [폐쇄망 설치](tools/offline/README.md)

- `@stempeed/data`: 스칼라 행, 원본 보존, 추가·수정·삭제 추적, 로컬 확정·취소, 구독, 선택적 열 스키마와 외부 입력 검증.
- `@stempeed/core`: 리소스를 역순으로 한 번씩 해제하는 `Scope`.
- `examples/workbench`: 가상 구성원 편집, 이름/부서 입력 검증, 초안 보존, 오류 설명, 키보드 취소/반영.
- `examples/egovframe`: 한 번 로그인해 게시판과 업무 배정표를 탭으로 전환합니다. Java/HSQL에서 게시글은 한 건씩, 배정표는 여러 행을 한 번에 조건부 저장합니다.
- strict TypeScript 빌드, API 타입 검사, Node 테스트, 의존성 정책 검사, Ubuntu/Windows CI.

런타임 패키지의 외부 의존성은 없습니다. TypeScript는 개발 도구이며,
현재 패키지는 `private: true`로 npm 게시를 막아 둔 상태입니다. npm 스코프 확보를 뜻하지 않습니다.

## 시작

Node.js 22.x와 npm을 준비합니다.

```sh
git clone https://github.com/andongmin94/stempeed.git
cd stempeed
npm ci --ignore-scripts
npm run check
npm run dev
```

브라우저에서 `http://127.0.0.1:4173`을 엽니다. 다른 포트는 `PORT` 환경변수로 지정합니다.
`npm run dev`는 빌드 후 개발 서버를 시작하며 자동 갱신 기능은 없습니다.
코드를 수정한 뒤 `npm run build`를 실행하고 브라우저를 새로고침합니다.

입력 중인 문자열은 화면의 초안입니다. **Enter 또는 다른 칸으로 이동**하면 검증 후 Dataset에 반영합니다.
오류가 있으면 입력을 보존하고 설명을 표시하며, **Escape**는 해당 칸의 초안을 취소합니다.
**변경 취소**는 모든 미확정 변경을 원본으로 되돌립니다. 이름/부서는 1~40 UTF-16 코드 단위이며 자동 trim은 하지 않습니다.

**로컬 확정은 서버 저장이 아닙니다.** 변경분을 현재 메모리의 새 원본으로 삼을 뿐이며,
새로고침하면 가상 초기 데이터로 돌아갑니다. 오류 초안이나 문자 조합 중에는 확정할 수 없습니다.

브라우저 DOM 회귀 검사는 `/tests/workbench.html`에서 실행할 수 있습니다.
`npm run check`는 Node/타입/HTTP 검사입니다. 실제 URL DOM 검사는 별도의 `node scripts/smoke-browser.mjs`로 실행하며 CI Ubuntu에 연결했습니다.
현재 커밋의 실행 결과는 CI에서, OS 입력기·스크린리더별 수동 검증 범위는 [현재 상태](docs/PROGRESS.md)에서 확인하세요.
상세 결과와 환경 차이는 [Workbench 검증 기록](docs/verification/S1-workbench.md)을 확인하세요.

## eGovFrame 조회 예제 · G1a

완성형 Grid보다 실제 서버 계약을 먼저 검증하는 읽기 전용 예제를 추가했습니다.
고정 공식 backend `/board`의 목록·제목 검색·페이지를 자체 Dataset에 연결합니다.
오류·취소·오래된 응답은 이전 결과를 덮어쓰지 않습니다. 모의 응답을 실서버 대신 표시하지 않습니다.

로컬에 공식 샘플 backend를 기동한 뒤 `STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 npm run dev:egovframe`.
`http://127.0.0.1:4174`에서 확인합니다. 정확한 pin·Java17/Maven 준비·Windows 환경변수·검증 방법은
[연동 안내](integrations/egovframe/README.md)를 따릅니다.

선택적 편집 예제는 공식 소스의 고정 커밋에 Stempeed Java 확장을 더한 별도 JAR로 실행합니다.
원래 작성자와 관리자는 제목·본문을 수정하고 저장 결과를 다시 조회할 수 있습니다. 저장 중 입력한 새 내용은 초안으로 보존합니다.
실행에는 Java의 `stempeed.editor.enabled`, 개발 서버의 `STEMPEED_EGOV_AUTH`와 `STEMPEED_EGOV_EDITOR`를 켭니다. [편집 예제 실행 안내](integrations/egovframe/README.md#선택적-게시글-편집-실행)

## 방향과 범위

독자적인 업무 데이터·UI 계약을 중심으로 개발합니다. 별도 Studio 대신 IntelliJ 플러그인을
우선 검토하고 VS Code 지원을 뒤따르게 하되, 어느 IDE도 실행에 필수로 만들지 않습니다.
Nexacro 점진적 도입용 Bridge와 Spring/eGovFrame 연동은 코어 바깥 경계로 계획합니다.
Effect UI와 Vercel UI SDK는 연구 대상이며 현재 소스가 이식되거나 의존성으로 포함되지 않았습니다.

[제품 목표·수용 기준](docs/PRODUCT.md) · [개발 헌법](docs/CONSTITUTION.md) · [아키텍처](docs/ARCHITECTURE.md) ·
[API 계약](docs/API.md) · [로드맵](docs/ROADMAP.md) · [초기 검증 기록](docs/VERIFICATION.md)

## 다음 개발자·AI 세션

`main`을 기준으로 작업합니다. 먼저 [AGENTS.md](AGENTS.md)와 [인계 문서](docs/HANDOFF.md)를 읽습니다.
구현 상태는 [PROGRESS.md](docs/PROGRESS.md)에 기록하며, 계획과 검증 완료를 구분합니다.
공개 API·의존성·렌더링 전략 변경은 ADR과 승인을 거칩니다.

## 라이선스와 독립성

Apache-2.0. [LICENSE](LICENSE), [NOTICE](NOTICE), [외부 코드 출처 정책](docs/PROVENANCE.md)을 확인하세요.
Nexacro, eGovFrame, Effect, Vercel 등과의 제휴·인증·공식 채택을 주장하지 않습니다.
프로젝트명과 패키지명의 상표·등록 가능성은 별도 확인 대상입니다.

### G1b-auth · 선택적 로그인 실험
`STEMPEED_EGOV_AUTH=1`로 개발 서버 인증 경계를 켜면 공식 예제 계정의 로그인·상태 확인·로그아웃을 실험한다.
일반 목록은 공개 GET으로 조회한다. 편집용 상세 조회와 PATCH는 Java 서버가 권한을 확인한다.
[인증 및 조건부 저장 계약](docs/decisions/0006-egovframe-auth-and-write-boundary.md) · [인증 검증 기록](docs/verification/G1b-auth.md).
