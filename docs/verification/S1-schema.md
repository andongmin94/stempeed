# S1 열 스키마 검증 기록

날짜: 2026-11-29. 기준 소스: `24d71df9527500ffe7d0f428a6d6575533c6675c` 위의 이 기능 변경분.
아래 로컬 결과는 이 문서가 포함된 소스 기준이며 GitHub Actions 결과를 대신하지 않는다.

| 검사 | 결과 | 방법/환경 |
|---|---|---|
| 변경 전 기준 검사 | 44/44 통과 | 기존 `npm run check` |
| 변경 후 정책·strict 빌드·타입 계약·테스트 | 97/97 통과 | `npm run check`, Linux, Node 22.16.0, npm 10.9.2, TypeScript 5.8.3 |
| 스키마 테스트 | 52개 통과 | strict scalar, default/null/omission, unknown key, 부작용 없는 속성 검사, 범위/정수, 오류 위치, 원자성 |
| HTTP 모듈 그래프 | 통과 | Node fetch로 main → core/data → schema 모듈의 200/JavaScript MIME과 allowlist 검사 |
| 브라우저 실제 URL 실행 | 차단/미검증 | Chromium 144.0.7559.96, `ERR_BLOCKED_BY_ADMINISTRATOR` at loopback URL |
| Windows 실물 한글 IME | 미검증 | Windows CI와 별개의 수동 검증 필요 |
| 원격 Ubuntu/Windows CI | PR의 Checks에서 확인 | 결과 확인 후 해당 SHA/실행을 PR에 기록. 정의만으로 성공을 주장하지 않음 |

컨테이너에서 GitHub DNS가 차단되어 연결 도구로 소스를 읽고, 빌드·테스트에 필요한 원본 파일의
Git blob SHA를 비교하여 로컬 검증용 사본을 구성했다. GitHub 쓰기는 연결 도구의 Git 데이터 API를 사용한다.
로컬 TypeScript는 사전 설치된 5.8.3을 사용했다. 깨끗한 `npm ci` 다운로드 성공은 원격 CI에서 따로 확인한다.
외부 런타임 의존성·잠금 파일·CI 정책은 바꾸지 않았다. 원본 데이터 및 개인·기관 정보도 사용하지 않았다.

이전 S0의 메모리상 DOM 16개 통과를 이번 변경의 브라우저 E2E 결과로 재사용하지 않는다.
브라우저 관리 정책을 변경하거나 다른 호스트 주소로 우회하지 않았다.
HTTP 모듈 그래프 검사는 파일 제공 경로 회귀 검사이며 실제 브라우저의 모듈 평가·CSP·UI 입력 검증을 대체하지 않는다.

재현: Node 22 환경에서 `npm ci --ignore-scripts`, `npm run check`.
실제 URL과 Windows IME 검증은 이슈 #1 및 기존 `../VERIFICATION.md` 절차를 따른다.
