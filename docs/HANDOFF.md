# 다음 세션 인계

## 읽고 확인
`main`에서 후속 작업을 시작한다. `git status -sb`로 현재 브랜치와 로컬 변경을 확인한다.
AGENTS → CONSTITUTION → PRODUCT → ROADMAP → ARCHITECTURE/API → PROGRESS → ADR-0003/0004/0005/0006.
`npm ci --ignore-scripts && npm run check`를 실행한다. 설치 실패를 빌드 성공으로 덮어 보고하지 않는다.
CI 액션 갱신 후에는 `gh run list --commit <SHA>`로 두 워크플로를 찾고, 다섯 작업의 결론과 경고 주석을 확인한다. Java 컴파일 진단은 `setup-java`의 `problem-matcher: true`로 유지한다.

## 업무 메뉴와 배정표

편집 옵션을 켠 eGovFrame 개발 화면 또는 같은 출처의 Nexacro 폼에서 로그인하고 **업무 배정표 열기**를 누른다. 일반 계정의 두 행으로 키보드 편집·붙여넣기·일괄 저장을 확인할 수 있다. 관리자용 규모 검증에는 추가 SQL로 만든 240행을 사용한다. 마이그레이션·시드 순서와 실행 명령은 [연동 안내](../integrations/egovframe/README.md#선택적-게시글-편집-실행), 최신 검사 수치·환경은 [검증 기록](PROGRESS.md#검증)에 있다.

두 테마는 페이지 머리의 **화면 테마**에서 바꾼다. 파일·인쇄 작업은 배정표에서 실행한다. XFDL 변환은 Python 3, 두 IDE의 미리보기는 `npm run preview:screen`을 사용한다. [테마 범위](../integrations/egovframe/THEMES.md) · [변환과 IDE](../tools/xfdl/README.md)

기관 시험 담당자는 발급자·클라이언트·콜백 등록·eGovFrame 계정 매핑을 준비하고 실제 업무 폼의 조회·저장·로그아웃을 검증한다. Linux 설치에는 승인된 매니페스트 해시를, 애플리케이션 복귀에는 직전 릴리스 ID를 사용한다. 파일 HSQL을 복원할 때는 새 카탈로그 세대를 지정한 뒤 저장을 재개한다. [SSO·MCP](../integrations/sso/README.md) · [오프라인 설치](../tools/offline/README.md) · [DB 백업·복원](../integrations/egovframe/RECOVERY.md)

12월 4일 전체 재검수에서 게시글·배정표의 동시 편집, 다른 탭의 로그아웃, 제목 검색, Excel 시간 서식, Dataset, XFDL, MCP, 파일 DB 초기화와 Linux 실행 권한을 수정했다. 큰따옴표와 리터럴 HTML 엔티티를 구분해 검색하려면 읽기 전용 구성에서도 준비된 Java JAR를 사용한다. 다음 실기 항목은 Windows 두벌식 키보드로 버전 조회와 세션 재확인 중 글자를 조합하고 복귀 후 글자·커서를 확인하는 것이다. [검증 기록](PROGRESS.md#검증)

## 브랜치 통합
2026-12-03에 Dataset 스키마와 PR #9의 공개 조회·인증을 기준으로 작업 브랜치 5개의 이력을 통합했다.
다른 조회 구현에서 Workbench 포인터 취소, 게시판 페이지 번호 이동, 결과 영역의 조회 상태 표시와 한글 제목 검색 검사를 반영했다.
`npm run check` 및 Windows Chrome 실제 URL 검증 결과는 [현재 상태](PROGRESS.md)에 기록했다.

## 기존 연동 범위
제품 목표를 업무 화면 대체의 완료 조건(G0..G6)으로 연결했다. 완성형 Grid보다 실제 eGovFrame 연동을 앞당겼다.
고정 공식 백엔드의 GET /board를 위한 별도 예제/연결/검사를 추가했다. core/data 공개 API는 변경하지 않았다.
행은 Dataset이 소유하고 최신 요청만 반영한다. HTTP/업무/검증 실패, 취소, timeout, revision 충돌을 구분한다.
복구한 #9 원본 180개, 수정 후 183개 Node 검사 통과(기존 테스트 보존). 실제 URL DOM/공식 Java 서버 CI는 해당 SHA의 결과로 판단한다.
upstream pin은 `integrations/egovframe/upstream.json`, 실행은 해당 README, 증거는 `verification/G1a-egovframe.md`.
S1 스키마 공개 API의 설계 상태는 ADR-0003의 제안 단계다.

## 게시글 편집과 다음 작업

한 건 저장의 실행 방법은 [eGovFrame 연동 안내](../integrations/egovframe/README.md#선택적-게시글-편집-실행), 권한·버전 계약은 ADR-0006을 따른다.
별도 JAR에서 원작성자나 관리자가 제목과 본문을 수정할 수 있다. 원본 Java 샘플에는 편집 API가 없다.
Windows에서 실제 HSQL과 Chrome으로 로그인 → 제목 검색 → 편집 → 저장 → 새로고침 → 재조회, 충돌 시 초안 비교, 다른 계정의 거부를 확인했다.
실행 명령과 환경은 [현재 상태](PROGRESS.md)에 있다. GitHub Actions에서 현재 커밋의 CI와 eGovFrame `empty`, `seeded`, `editor` 작업을 확인한다.

새로고침·탭 닫기에서 미저장 입력을 보호한다. Windows Chrome에서 기본 대화상자의 두 선택과 저장·폐기 후의 정상 이동을 검증했다.
Nexacro 24 Desktop WRE에서는 폼 안에서 공개 목록을 열고 닫을 수 있다. Windows Chrome에서 검색·페이지 이동 후 닫으면 메모 값과 선택 범위가 유지되고 다시 클릭하지 않아도 이어 쓸 수 있었다. 새 탭의 로그인·편집 진입도 유지했다. [호스트 실행 안내](../integrations/nexacro24/README.md)
같은 개발 서버에서 WRE와 게시판을 기동하면 Nexacro 폼에서 로그인한 세션을 `/board-work`가 재확인한다. 작성자 저장·재조회와 로그아웃·절대 만료 뒤 저장 차단을 Java/HSQL에서 검증했다. 권한 및 범위는 [ADR-0006](decisions/0006-egovframe-auth-and-write-boundary.md)을 따른다.
Windows Chrome에서 저장 응답을 받는 동안 Chromium 입력 경로의 한글 조합·포커스·커서 보존을 확인했다. 줄바꿈이 있는 글의 조합 취소 회귀 검사는 `tests/browser/editor-live.mjs`에 있다. [명령과 결과](PROGRESS.md#검증)
1~5번 범위에서 다음 실기 항목은 Windows 한국어 입력기가 활성화된 전용 시험 창에서 두벌식 키로 본문 중간에 ‘각’을 조합하는 것이다. 입력 대상을 확인한 뒤 첫 저장 응답이 들어와도 같은 위치에서 입력을 마칠 수 있고, 두 번째 저장 후 재조회에서 ‘각’이 한 번만 나오는지 확인한다. 자동화 도구가 창 소유권을 확인하지 못한 환경과 Firefox/Orca의 검증 결과는 [현재 상태](PROGRESS.md#검증)에 적었다. 6~10번 실행 경로와 기관 인수 조건은 아래에 있다.

## 제품 방향을 잃지 말 것
G2는 특정 Nexacro 환경의 혼용/인증/해제/원복, G3는 재사용 가능한 Grid/Form과 KRDS/고밀도 테마다.
지원 환경을 고르지 않은 상태에서 무수정 백엔드/전체 XFDL 호환을 주장하지 않는다.
전체 변환기·독립 Studio·100개 컴포넌트부터 착수하지 않는다. IntelliJ 우선의 IDE 확장은 공통 규격 안정화 뒤다.

## 함정
- 게시판 목록은 공개 조회다. 배정표 조회·저장은 현재 세션을 요구하며, 일반 사용자는 자기 행만 처리한다.
- `acceptChanges`는 서버 저장이 아니다. 저장 응답 이후 무조건 호출하면 저장 중 새 편집을 잃는다.
- DatasetNotificationError는 변경 완료, 검증 오류는 미변경이다. 자동 재시도하지 않는다.
- fixture 테스트, 실제 HTTP, 실제 Java 서버, 실제 URL 브라우저, 물리 IME를 구별한다.
- KRDS 가이드에서 적용한 범위와 실제 확인한 항목은 테마 문서를 따른다.
- upstream/기관 원문 응답·비밀값을 오류 메시지나 artifact에 담지 않는다.
