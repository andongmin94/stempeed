# Stempeed · 스템피드

**Independent enterprise framework built with TypeScript and web standards.**

TypeScript와 웹 표준으로 만드는 독립적인 오픈소스 엔터프라이즈 프레임워크.
공공·기업 업무 시스템의 점진적 전환과 eGovFrame 연동 선택지를 지향하며, React·Vue·Effect UI의 포크나 래퍼가 아닙니다.

> **Pre-alpha / 0.0.0.** 상용 사용, Nexacro 호환, eGovFrame 연동, 대용량 Grid 또는
> 접근성 인증이 완료된 제품이 아닙니다. S1 스키마 공개 API는 PR #3에서 검토 중입니다.

## 지금 실행되는 것

- `@stempeed/data`: 스칼라 행, 원본 보존, 추가·수정·삭제 추적, 로컬 확정·취소, 구독, 선택적 열 스키마와 외부 입력 검증.
- `@stempeed/core`: 리소스를 역순으로 한 번씩 해제하는 `Scope`.
- `examples/workbench`: 가상 구성원 편집, 이름/부서 입력 검증, 초안 보존, 오류 설명, 키보드 취소/반영.
- strict TypeScript 빌드, API 타입 검사, Node 테스트, 의존성 정책 검사, Ubuntu/Windows CI.

런타임 패키지의 외부 의존성은 없습니다. TypeScript는 개발 도구이며,
현재 패키지는 `private: true`로 npm 게시를 막아 둔 상태입니다. npm 스코프 확보를 뜻하지 않습니다.

## 시작

Node.js 22.x와 npm을 준비합니다.

```sh
git clone https://github.com/andongmin94/stempeed.git
cd stempeed
# S1 검토 중 기능을 실행하려면 해당 PR 브랜치를 사용합니다.
git switch work/egovframe-readonly-20261130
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
실행 정의와 성공 여부는 구분하며 해당 SHA의 CI를 확인하세요. Windows 실물 한글 IME·스크린리더는 아직 미검증입니다.
상세 결과와 환경 차이는 [Workbench 검증 기록](docs/verification/S1-workbench.md)을 확인하세요.

## eGovFrame 조회 예제 · G1a

완성형 Grid보다 실제 서버 계약을 먼저 검증하는 읽기 전용 예제를 추가했습니다.
고정 공식 backend `/board`의 목록·제목 검색·페이지를 자체 Dataset에 연결합니다.
오류·취소·오래된 응답은 이전 결과를 덮어쓰지 않습니다. 모의 응답을 실서버 대신 표시하지 않습니다.

로컬에 공식 샘플 backend를 기동한 뒤 `STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080 npm run dev:egovframe`.
`http://127.0.0.1:4174`에서 확인합니다. 정확한 pin·Java17/Maven 준비·Windows 환경변수·검증 방법은
[연동 안내](integrations/egovframe/README.md)를 따릅니다.
이는 전체 로그인·편집·저장(G1b), KRDS 준수나 Nexacro 호환 완료를 뜻하지 않습니다.

## 방향과 범위

독자적인 업무 데이터·UI 계약을 중심으로 개발합니다. 별도 Studio 대신 IntelliJ 플러그인을
우선 검토하고 VS Code 지원을 뒤따르게 하되, 어느 IDE도 실행에 필수로 만들지 않습니다.
Nexacro 점진적 도입용 Bridge와 Spring/eGovFrame 연동은 코어 바깥 경계로 계획합니다.
Effect UI와 Vercel UI SDK는 연구 대상이며 현재 소스가 이식되거나 의존성으로 포함되지 않았습니다.

[제품 목표·수용 기준](docs/PRODUCT.md) · [개발 헌법](docs/CONSTITUTION.md) · [아키텍처](docs/ARCHITECTURE.md) ·
[API 계약](docs/API.md) · [로드맵](docs/ROADMAP.md) · [초기 검증 기록](docs/VERIFICATION.md)

## 다음 개발자·AI 세션

먼저 [AGENTS.md](AGENTS.md)와 [인계 문서](docs/HANDOFF.md)를 읽습니다.
구현 상태는 [PROGRESS.md](docs/PROGRESS.md)에 기록하며, 계획과 검증 완료를 구분합니다.
공개 API·의존성·렌더링 전략 변경은 ADR과 승인을 거칩니다.

## 라이선스와 독립성

Apache-2.0. [LICENSE](LICENSE), [NOTICE](NOTICE), [외부 코드 출처 정책](docs/PROVENANCE.md)을 확인하세요.
Nexacro, eGovFrame, Effect, Vercel 등과의 제휴·인증·공식 채택을 주장하지 않습니다.
프로젝트명과 패키지명의 상표·등록 가능성은 별도 확인 대상입니다.

### G1b-auth · 선택적 로그인 실험
현재 후속 개발 기준은 PR #9의 `work/egovframe-readonly-20261130`이다.
`STEMPEED_EGOV_AUTH=1`로 개발 서버 인증 경계를 켜면 공식 예제 계정의 로그인·상태 확인·로그아웃을 실험한다.
일반 조회는 계속 공개 GET이다. 로그인 성공이 전체 업무 권한/편집/저장 완료를 뜻하지 않는다.
[인증 및 저장 선행 조건](docs/decisions/0006-egovframe-auth-and-write-boundary.md) · [검증](docs/verification/G1b-auth.md).
