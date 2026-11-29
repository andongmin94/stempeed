# 초기 검증 기록

범위: 초기 구현 커밋 `e8e698a63252e60f848dc8a9a3bd1beba54910b1`. 날짜: 2026-11-29.

## 실행 결과

| 항목 | 결과 | 실제 환경/방법 |
|---|---|---|
| `npm run check` | 통과 | Linux, Node 22.16.0, npm 10.9.2, TypeScript 5.8.3 |
| 잠금 파일 정합성 | 통과 | 깨끗한 임시 폴더에서 npm package-lock-only/offline 검사, 의미상 변경 없음 |
| strict 빌드 / API 타입 계약 | 통과 | `tsc -b`, 의도한 타입 오류는 `@ts-expect-error`로 확인 |
| Node 자동 테스트 | 44/44 통과 | Scope 5, Dataset 26, 정책 12, HTTP 서버 1 |
| 브라우저 DOM 점검 | 16/16 통과 | Chromium 144.0.7559.96, 제공된 Playwright 환경 |
| 로컬 HTTP 라우트/보안 헤더 | 통과 | Node test + fetch, 허용 경로/405/HEAD 검사 |
| 실제 URL 브라우저 E2E | 미검증 | 환경 정책이 loopback 브라우저 탐색을 차단 |
| Windows 실물 한글 IME | 미검증 | 합성 composition 이벤트는 실기기 대체가 아님 |
| GitHub Ubuntu CI | 통과 | 초기 구현 커밋, npm ci --ignore-scripts 및 npm run check 성공 |
| GitHub Windows CI | 통과 | 초기 구현 커밋, npm ci --ignore-scripts 및 npm run check 성공 |

원격 검증 근거: [GitHub Actions 실행 #1](https://github.com/andongmin94/stempeed/actions/runs/46244657072).
Ubuntu 작업 `141288947806`, Windows 작업 `141288948068` 모두 success를 확인했다.
이 결과는 위 초기 구현 커밋의 검증이며, 이후 변경된 커밋은 해당 Actions 결과를 다시 확인해야 한다.
Windows CI 통과는 Windows에서 실제 브라우저와 한글 입력기를 검증했다는 뜻이 아니다.

로컬 작업 환경은 npm 외부 DNS 조회가 차단되어 사전 설치된 정확한 TypeScript 5.8.3을 사용했다.
잠금 파일의 배포 URL/무결성은 npm 공식 메타데이터로 확인했다.
깨끗한 npm 설치는 로컬 환경이 아니라 위 GitHub 호스팅 CI의 두 운영체제에서 성공을 확인했다.

브라우저 점검은 네트워크 제한을 해제하지 않고 컴파일된 모듈을 메모리 문서에 주입해 수행했다.
따라서 DOM 로직 검증이며 HTTP 모듈 로딩·실제 CSP 조합 검증을 대신하지 않는다.
임시 검사 환경의 Python/Playwright는 제품 의존성에 포함하지 않았다.

## 브라우저 재검증 절차
일반 개발 환경에서 `npm run dev` 실행 후 실제 URL에서 아래를 확인한다.

1. 초기 3행과 변경 0건, 로컬 확정/취소 비활성 상태를 확인한다.
2. 첫 행 이름을 수정한다. 수정 1건·원본 보존·포커스 유지가 되어야 한다.
3. 그 행을 삭제한다. 삭제 원본은 수정 전 최초 값이어야 한다.
4. 변경 취소 후 원래 값·3행·순서가 복구되어야 한다.
5. 행 추가와 이름 편집 후 로컬 확정한다. 값은 남고 변경분은 없어야 한다.
6. 새로고침한다. 서버 저장이 없으므로 초기 3행으로 돌아와야 한다.
7. 실제 한글 입력기 조합 중 중복 입력·커서 이동·문자 유실이 없는지 확인한다.
8. HTML처럼 보이는 문자열을 입력해도 DOM 요소나 스크립트가 만들어지면 안 된다.
9. 390px 화면에서 본문 전체가 아닌 표 영역에 가로 스크롤이 생겨야 한다.
10. DevTools에서 모듈 요청·콘솔·CSP 오류를 확인한다.

추가 검증 예정: 스크린리더/접근성 감사, Edge/Firefox/Safari, 장시간 메모리,
대용량 행·열 성능, 서버 경쟁/취소/실패, Nexacro 실제 호스트. 어떤 것도 현재 통과한 것으로 표시하지 않는다.
