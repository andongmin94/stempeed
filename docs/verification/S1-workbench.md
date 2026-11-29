# S1 Workbench 입력 검증·초안 검증 기록

기준: `c1f8ec6275df00ea876d769b626336dc726fd7a2` 위의 Workbench 후속 변경. 날짜: 2026-11-29.

## 구현 범위

예제 화면에 기존 열 스키마를 적용한다. UI 지역 상태는 입력 초안·오류·조합 여부뿐이다.
확정된 업무 값/원본은 Dataset에만 둔다. core/data 패키지와 공개 API는 이번 변경에서 수정하지 않았다.
외부 의존성, 패키지 게시, 서버 저장, 렌더러/Grid/IDE 확장은 없다.

## 실제 실행

| 항목 | 결과 | 환경·방법 |
|---|---|---|
| 변경 전 `npm run check` | 97/97 통과 | 원격 blob SHA를 대조한 기준 소스 |
| 변경 후 `npm run clean && npm run check` | 119/119 통과 | Node 22.16.0, npm 10.9.2, TypeScript 5.8.3 |
| 기존 검사 보존 | 통과 | 기존 97개 유지, TextDraft/예제 정책 검사 22개 추가 |
| strict TS·타입 계약·무의존성 정책 | 통과 | 기존 설정과 공개 타입 검사 유지 |
| HTTP 모듈 그래프 | 통과 | 예제 및 브라우저 검사 페이지의 전체 상대 import 경로, CSP 헤더, 비허용 경로 404 |
| 브라우저 DOM 회귀 검사 | 27/27 통과 | Chromium 144.0.7559.96, 실제 DOM·메모리 로딩 |
| 네이티브 브라우저 키 흐름 | 통과 | Playwright의 Enter/Tab/Escape, blur 반영, 오류 후 이동, 전체 취소 |
| 390px 레이아웃 | 통과 | 본문 넘침 없음, 표 영역 내부 가로 스크롤 |
| 실제 URL 브라우저 로딩 | 미검증 | loopback 탐색이 `ERR_BLOCKED_BY_ADMINISTRATOR`로 차단 |
| 실제 Windows 한글 IME | 미검증 | 합성 composition 이벤트는 실기기 검증이 아님 |
| GitHub 원격 CI | 별도 확인 | 해당 PR/SHA의 Checks 및 검증 댓글을 확인 |

컨테이너의 GitHub DNS 조회가 불가능해 커넥터로 가져온 소스를 사용했다. 테스트와 컴파일에 사용한
기존 파일은 원격 Git blob SHA와 일치하는지 확인했다. `npm ci --ignore-scripts --offline`은
TypeScript 캐시 부재(`ENOTCACHED`)로 실패했다. 사전 설치된 정확한 TypeScript 5.8.3을 로컬에 연결해
검사했으며, 이 환경에서 깨끗한 npm 다운로드 설치가 성공했다고 주장하지 않는다. 잠금 파일은 변경하지 않았다.

브라우저 정책을 변경하거나 다른 주소로 우회하지 않았다. DOM 검사는 about:blank의 메모리 문서에
컴파일된 ES 모듈과 테스트 모듈을 로딩했다. 테스트용 임시 blob URL은 검사 도구 안에서만 사용했다.
제품에는 eval/동적 코드 생성/추가 의존성을 넣지 않았다. 이 방식은 실제 URL의 ESM 로딩과 CSP 검증을
대신하지 않는다. Playwright/Python은 임시 검사 도구이며 제품·개발 패키지 의존성에 추가하지 않았다.

## 재현 가능한 브라우저 검사

일반 개발 환경에서 `npm ci --ignore-scripts && npm run dev` 후 `/tests/workbench.html`을 연다.
27개 결과가 PASS이고 문서 제목이 `Stempeed DOM checks: 27/27`인지 확인한다.
브라우저 콘솔·네트워크·CSP 오류도 함께 확인한다. 이 검사 페이지는 loopback 전용 개발 서버에서만 제공한다.
자동 DOM 검사 통과가 스크린리더 감사나 실물 IME 검증을 의미하지는 않는다.

실제 화면에서는 다음을 추가 확인한다.

1. 이름을 비우고 Enter: 빈 입력·포커스·오류 설명은 남고 Dataset JSON의 기존 이름은 보존된다.
2. Tab: 오류가 있어도 다음 칸으로 이동한다. 올바른 초안은 blur에서 반영된다.
3. Escape: 해당 칸의 미반영 초안만 버리고 현재 Dataset 값으로 돌아온다.
4. 변경 취소: 오류 초안만 있을 때도 가능하며, 추가·수정·삭제와 행 순서까지 기준 원본으로 돌아온다.
5. 로컬 확정: 오류·조합 중에는 차단한다. 정상 반영 후에도 서버 저장은 하지 않으며 새로고침하면 초기화된다.
6. 실물 Windows Edge/Chrome IME로 조합 중 Enter/Escape/Tab, 마우스 이동, 최종 input 순서를 검증한다.
7. 390px에서 표 내부만 가로 스크롤되는지, 오류 안내가 입력과 연결되는지 확인한다.

스크린리더, Firefox/Safari/Edge 실기기, 장시간 메모리, 대용량 성능, Nexacro 호스트는 이번 검증 범위 밖이다.
이슈 #1의 실제 URL/Windows IME 항목은 계속 미완료다.
