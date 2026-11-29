# 다음 세션 인계

## 시작
`AGENTS.md` → `CONSTITUTION.md` → `ARCHITECTURE.md` → `API.md` → `PROGRESS.md` 순서로 읽는다.
현재 브랜치/커밋과 작업 트리를 먼저 확인하고 `npm ci --ignore-scripts && npm run check`를 실행한다.
대화에서 제안된 미래 기능을 이미 구현된 것으로 취급하지 않는다.

## 완료한 단위
독립 TS 소스, Scope, 스칼라 Dataset, 메모리 편집 예제, 문서/ADR, 자동 검사.
로컬 Node 테스트 44개 통과. Chromium 메모리상 DOM 점검 16개 통과.
자세한 환경 차이는 `VERIFICATION.md` 참조. 외부 UI 코드 이식은 없다.

## 가장 먼저 할 일
1. 현재 커밋의 GitHub Actions Ubuntu/Windows 결과를 확인한다. 실패하면 구현 확장보다 재현/수정부터 한다.
2. 일반 개발 환경에서 `npm run dev`의 실제 URL을 열어 모듈 로딩·CSP·편집 흐름을 한 번에 검증한다.
3. Windows Edge/Chrome에서 실제 한글 IME 입력·삭제·Tab 이동·Enter·포커스 복구를 확인하고 기록한다.

## 그 다음 단일 구현 범위
**Dataset 열 스키마와 입력 검증 계약**을 ADR로 설계한다. 열 타입/nullability/default/검증 오류,
전체 로드의 원자성, 알 수 없는 열, 금액·날짜 정책을 정하고 테스트부터 추가한다.
이때 generic store/renderer/Grid/네트워크 저장/IDE를 동시에 만들지 않는다.

## 주의할 함정
- `acceptChanges()`는 서버 저장이 아니다. 비동기 저장 응답 뒤 무조건 호출하지 않는다.
- Dataset의 행 ID는 인스턴스 로컬이며 DB 키가 아니다.
- `DatasetNotificationError.committed === true`: 실패했다고 같은 변경을 재시도하지 않는다.
- 예제 표는 엔터프라이즈 Grid가 아니다. 현재 UI 기능을 따로 출시하지 않는다.
- 잠금 파일이 있어도 네트워크 차단 환경의 npm 설치까지 성공한 것은 아니다.
- `@stempeed/*`는 미게시 로컬 패키지 이름이며 스코프 확보 여부와 무관하다.
