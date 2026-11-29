# Stempeed · 스템피드

**Independent enterprise framework built with TypeScript and web standards.**

TypeScript와 웹 표준으로 만드는 독립적인 오픈소스 엔터프라이즈 프레임워크.
기존 업무 시스템의 점진적 전환을 지향하며, React·Vue·Effect UI의 포크나 래퍼가 아닙니다.

> **Pre-alpha / 0.0.0.** 현재는 첫 번째 기반 구현입니다. 상용 사용, Nexacro 호환,
> eGovFrame 연동, 대용량 Grid 또는 접근성 인증이 완료된 제품이 아닙니다.

## 지금 실행되는 것

- `@stempeed/data`: 타입이 지정된 스칼라 행, 원본 보존, 추가·수정·삭제 추적, 로컬 확정·취소, 구독.
- `@stempeed/core`: 리소스를 역순으로 한 번씩 해제하는 `Scope`.
- `examples/workbench`: 가상 구성원 정보를 편집하는 네이티브 DOM 데모. 서버나 개인정보는 사용하지 않습니다.
- strict TypeScript 빌드, API 타입 검사, Node 테스트, 의존성 정책 검사, Ubuntu/Windows CI 정의.

런타임 패키지의 외부 의존성은 없습니다. 개발 도구인 TypeScript는 별도이며,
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

데모의 **로컬 확정은 서버 저장이 아닙니다.** 변경분을 현재 메모리의 새 원본으로 삼을 뿐이며,
새로고침하면 가상 초기 데이터로 돌아갑니다.

## 방향과 범위

독자적인 업무 데이터·UI 계약을 중심으로 개발합니다. 별도 Studio 대신 IntelliJ 플러그인을
우선 검토하고 VS Code 지원을 뒤따르게 하되, 어느 IDE도 실행에 필수로 만들지 않습니다.
Nexacro 점진적 도입용 Bridge와 Spring/eGovFrame 연동은 코어 바깥 경계로 계획합니다.
Effect UI와 Vercel UI SDK는 연구 대상이며 현재 소스가 이식되거나 의존성으로 포함되지 않았습니다.

[개발 헌법](docs/CONSTITUTION.md) · [아키텍처](docs/ARCHITECTURE.md) ·
[API 계약](docs/API.md) · [로드맵](docs/ROADMAP.md) · [검증 기록](docs/VERIFICATION.md)

## 다음 개발자·AI 세션

먼저 [AGENTS.md](AGENTS.md)와 [인계 문서](docs/HANDOFF.md)를 읽습니다.
구현 상태는 [PROGRESS.md](docs/PROGRESS.md)에 기록하며, 계획과 검증 완료를 구분합니다.
공개 API·의존성·렌더링 전략 변경은 ADR과 승인을 거칩니다.

## 라이선스와 독립성

Apache-2.0. [LICENSE](LICENSE), [NOTICE](NOTICE), [외부 코드 출처 정책](docs/PROVENANCE.md)을 확인하세요.
Nexacro, eGovFrame, Effect, Vercel 등과의 제휴·인증·공식 채택을 주장하지 않습니다.
프로젝트명과 패키지명의 상표·등록 가능성은 별도 확인 대상입니다.
