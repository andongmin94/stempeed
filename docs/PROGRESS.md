# 현재 상태

현재: **pre-alpha 0.0.0 / 업무 테마·XFDL 전환·Excel/인쇄·IDE·승인형 MCP·SSO 시험 연동·오프라인 설치**.
후속 개발 기준은 `main`이다. ADR-0003의 스키마 공개 API는 제안 단계다.

## 실제 구현
Scope, 스칼라 Dataset 원본/변경 추적·로컬 accept/reject, 선택적 스키마/입력 검증,
Workbench가 초안·오류·ARIA·키보드 입력과 조합 상태를 관리한다. Dataset은 같은 출처 iframe의 일반 행을 받아들이고 스키마의 실행 시점 null 허용 여부를 타입에 반영한다.
고정 eGovFrame `/board`의 읽기 전용 목록/검색/페이지를 Dataset에 연결한다.
요청 취소·타임아웃·역순 응답·HTTP/업무 오류·로컬 revision 변경에서 기존 결과를 보호한다.

G1b-auth: opt-in 개발 서버 경계와 실제 폼으로 로그인·인증 상태 확인·로컬 로그아웃을 제공한다.
upstream JWT는 서버 메모리에만 두며 CSRF·Origin·세션 회전/절대 만료·용량/횟수·시간 제한을 적용한다.
기존 공개 조회는 계속 익명이다. 로그인 성공이 보호 업무 API나 운영 인증 완료를 뜻하지 않는다.
별도 Java 확장에서 원작성자와 관리자가 한 건의 제목·본문을 조건부 PATCH로 저장한다. 다른 편집자가 먼저 저장하면 서버 버전과 로컬 초안을 비교할 수 있다.
저장 중 추가 입력은 미저장 상태로 남는다. 기본 샘플은 읽기 전용 연결을 사용한다. 기존 PUT을 직접 호출하는 클라이언트에는 버전 조건이 없다.
제목·본문에 미저장 입력이 있거나 저장 응답을 기다리는 동안 새로고침과 탭 닫기에서 브라우저의 이탈 확인을 사용한다. 저장 완료나 초안 폐기 후에는 바로 나갈 수 있다.
Nexacro 24 Desktop WRE용 합성 폼 안에서 공개 목록을 열어 검색·페이지 이동을 할 수 있다. WRE와 게시판을 같은 개발 서버에서 제공하면 호스트 로그인 한 번으로 폼 안에서 게시글을 수정·저장할 수 있다. 로그아웃·만료 뒤 저장은 서버가 차단하며, 목록을 닫으면 메모 입력과 포커스가 복구된다. [호스트 소스와 재현 절차](../integrations/nexacro24/README.md)

업무 메뉴에서 두 화면을 탭으로 열고, 돌아올 때 검색어·초안·편집 위치를 유지한다. 배정표는 업무명과 선택 입력인 예상 시간을 검증하며 키보드 셀 편집, 사각 범위 복사·붙여넣기, 가상 스크롤을 제공한다. 서버는 변경 배치 전체의 권한·행 버전을 확인한 뒤 한 트랜잭션으로 저장한다.

## 검증

2026-12-04 CI 액션 4종을 Node.js 24로 실행되는 공식 릴리스의 커밋 SHA에 고정했다. 프로젝트 검사는 Node.js 22와 Temurin 17을 사용한다. Windows에서 `STEMPEED_BROWSER_CHECK=1 npm run check`가 258/258개 통과했다.

### 2026-12-04 전체 재검수 수정

- Windows Node 26.13.0에서 `STEMPEED_BROWSER_CHECK=1 npm run check` 258/258개, JDK 17에서 `mvn -o -B -ntp -Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest,StempeedFileHsqlConfigTest package` 19/19개 통과.
- 새 합성 HSQL에서 `STEMPEED_EGOV_EDITOR=1 STEMPEED_EGOV_DATASET=seeded STEMPEED_BROWSER_CHECK=1 node scripts/smoke-egovframe.mjs` 통과. Windows Chrome 159에서 인증 16개, 게시글 55개, HTML 호스트 공유 세션 10개, 배정표 39개, DB 그리드 12개, 가상 그리드 30개, XLSX 77개를 확인했다. 한글 조합 중 받은 다른 편집자의 본문은 비교 전까지 덮어쓸 수 없었다. 배정 저장 중 다시 입력한 원래 값도 412 뒤 비교하고 저장할 수 있었다. XLSX의 기간 서식은 해당 셀에서 거절하고 서식만 있는 빈 행은 업무 건수에서 제외했다.
- 인증과 편집을 끈 준비된 Java 서버에서 큰따옴표와 리터럴 `&quot;`가 든 제목 두 개를 각각 목록에서 복사해 검색했다. 두 검색이 각자 한 건을 반환했다. 따옴표가 든 제목의 그리드 복사도 TSV 인용 규칙에 맞았다. [공개 조회 구성](../integrations/egovframe/README.md)
- Windows Chrome 158과 실제 Nexacro WRE 24.0.0.600에서 다른 탭이 로그아웃하고 익명 세션을 만든 뒤 폼 안에서 저장했다. 서버는 403을 반환했고 호스트와 편집기가 잠겼다. 같은 계정으로 돌아오면 제목·본문 초안이 복원됐고 버전 확인 뒤 저장 버튼이 열렸다. 닫기 확정 시 메모의 포커스와 선택 범위 `[7,12]`가 돌아왔다. 별도 탭에서 원래 본문과 버전 0을 재확인했다. 한글 조합은 브라우저 이벤트와 Chromium 입력 경로까지 검사했다. 물리 두벌식 입력기는 후속 실기 대상이다.
- `node scripts/smoke-browser.mjs`에서 Workbench 32/32개와 XFDL 미리보기의 최초 저장·연결 복구 후 갱신을 확인했다. 실제 같은 출처 iframe의 행과 패치도 Dataset에서 적용됐다. 390px 화면에서 페이지 폭은 유지됐고 표 영역만 스크롤됐다. Nexacro 24.0.0.600 합성 WRE와 변환 화면에서 Static의 줄바꿈·연속 공백과 텍스트 없는 버튼을 비교했다.
- WSL Node 24에서 `bash tests/offline-deploy.sh`가 통과했다. 별도 서비스 계정이 새 경로에서 검증한 릴리스를 읽고 실행했으며 파일 쓰기는 거절됐다. 파일 HSQL 신규 기동 때 세대 번호를 생략하면 파일을 만들기 전에 종료했다. 서로 다른 두 포트의 로그인과 로그아웃 독립성, 같은 MCP 클라이언트가 승인 요청을 반복한 뒤 1회 조회하는 경로도 확인했다.

### 2026-12-04 코드 검수 후 회귀 검사

- Windows에서 `CHROME_BIN`을 설치된 Chrome 158로 설정하고 `STEMPEED_BROWSER_CHECK=1 npm run check`를 실행해 252/252개가 통과했다. `node scripts/smoke-browser.mjs`는 Chrome for Testing 159에서 Workbench 31/31개와 XFDL 첫 저장의 자동 갱신을 확인했다.
- Java 17/HSQL 합성 게시글 12건·배정 243행에서 `STEMPEED_EGOV_EDITOR=1 STEMPEED_EGOV_DATASET=seeded STEMPEED_BROWSER_CHECK=1 node scripts/smoke-egovframe.mjs`가 통과했다. Windows Chrome for Testing 159에서 인증 16개, 게시글 53개, HTML 호스트 공유 세션 9개, 배정표 39개, DB 그리드 12개, 가상 그리드 28개, XLSX 73개를 확인했다. 한글 초안은 브라우저 조합 이벤트로 검사했다.
- 같은 Java 서버를 가리키도록 `STEMPEED_PILOT_TEST_JAVA`를 설정한 뒤 `STEMPEED_BROWSER_CHECK=1 node --test tests/adoption.test.mjs` 4/4개가 통과했다. 취소된 SSO에는 현재 계정과 취소 결과가 표시됐고, 두 번째 도구 승인을 거절한 뒤에도 첫 승인은 한 번 사용할 수 있었다.
- Windows에서 SDK 24.0.0.600으로 새로 생성한 Nexacro WRE를 Chrome 158과 Java/HSQL에 연결했다. 합성 계정으로 호스트에서 로그인한 뒤 폼 안에서 세션을 재확인해 조합 중 초안을 복구했다. 추가 로그인 없이 PATCH 200과 GET의 본문·버전 증가를 확인했다. 닫기 취소는 초안을 유지했고, 닫기 확정 뒤 원래 메모의 선택 범위 `[7,12]`에 다시 클릭하지 않고 키를 입력해 선택한 글자를 교체했다.
- WSL Ubuntu 26.04에서 Node 24.21.0으로 `bash tests/offline-deploy.sh`가 통과했다. 동일 소스의 두 합성 키트 설치, 같은 키트의 재설치, 두 릴리스 간 왕복 활성화를 확인했다.
- 파일 HSQL 빌드에서 `mvn -o -B -ntp -Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest,StempeedFileHsqlConfigTest package` 18/18개가 통과했다. 실제 백업에서 복원한 뒤 게시글과 배정표를 한 번씩 저장해 행 카운터를 이전 사본과 같은 2로 만들었다. 이전 세대의 저장은 양쪽 모두 HTTP 412였고 새 제목·본문·업무명·시간이 유지됐다. [세대 등록과 복원 절차](../integrations/egovframe/RECOVERY.md)

### 6~10번 연동과 도입 시험

- Windows에서 `npm run check` 250/250개, `node scripts/smoke-browser.mjs` 31/31개 통과. Windows Chrome 158.0.8127.91에서 게시글 47개, 테마·배정표 39개, 5,000행 가상화 26개를 확인했다. 390px 화면에서 테마를 키보드로 바꾸면 포커스가 유지되고 행 높이가 52px와 34px로 바뀐다. [KRDS 가이드 적용 기록](../integrations/egovframe/THEMES.md)
- `node tools/xfdl/compare.mjs <변환 HTML> <WRE 디렉터리>`로 Nexacro 24.0.0.600 원본 합성 폼과 변환한 화면의 전체·제목 일치·미일치 결과가 12/1/0건으로 일치했다. VS Code 1.144.1에서 작업 실행·편집·저장 후 내장 브라우저 탭의 자동 갱신을 확인했다. Windows IntelliJ IDEA 2026.3에서 HTML을 저장하면 기존 Chrome 미리보기가 갱신됐다. IntelliJ 도구 모음의 공유 실행 구성 시작은 수동 확인 대상으로 남았다.
- `exerciseAssignmentFiles`의 Chrome/Java/HSQL 검사 52개 통과. 실제 내려받은 XLSX를 openpyxl 3.1.5로 읽고 두 행을 수정해 다시 가져오자 한 번의 저장으로 두 필드 값과 버전 증가가 확인됐다. 필터를 적용해 인쇄한 PDF의 1쪽 본문을 pypdf로 확인했다. 조회 실패 시 미저장 초안이 유지되고, 다른 탭에서 로그아웃한 직후에는 XLSX·인쇄 모두 차단됐다. Microsoft Excel 데스크톱은 실행하지 않았다.
- 새로 생성한 Windows WRE에서 합성 발급자의 SSO를 거쳐 Java가 검증한 일반 계정으로 배정표를 열었다. 별도 비밀번호 입력 없이 본인 행 두 건이 나타났다. 승인 UI를 거쳐 건수 2와 예상 시간 합계 3을 확인했고, 재사용은 403, 호스트 로그아웃 뒤에는 익명 상태였다. `node --test tests/adoption.test.mjs`는 실제 MCP stdio 프로세스로 1회 승인·재사용·로그아웃·감사, 세션과 발급자 검사를 확인한다. 기관 IdP와 기관 원본 폼은 제공되지 않았다.
- Windows에서 별도 Maven 캐시로 Java 17 `mvn -o -B -ntp -Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest package` 11/11개 통과. 생성한 JAR를 두 번 기동해 두 번 모두 인증과 본인 배정 조회를 확인했다. 파일 HSQL 선택 빌드의 14개 검사도 통과했다. 복원한 별도 카탈로그는 버전 1·17시간을 반환했고, 분기본의 버전 2·43시간을 전제로 보낸 PATCH는 412였다. [DB 복구 명령](../integrations/egovframe/RECOVERY.md)
- Windows 실제 두벌식 재시험에서 Edge/Nexacro 편집 창과 본문 포커스, 오른쪽 Alt 입력은 확인했다. 저장 중 자동화가 입력을 중단했고 재확인한 전면 창이 시험 대상과 달라 조합 키를 보내지 않았다. OS 두벌식 실기는 남아 있다.
- WSL Ubuntu 26.04 x64에서 Node 24.21.0을 포함한 두 키트를 준비했다. `unshare -n`에서 루프백만 켜고 `bash tools/offline/deploy.sh install`로 빈 경로에 `c786ddf`를 설치한 뒤 `6a47202`로 업데이트했다. 각 버전의 오프라인 검사 241/241, 250/250개가 통과했다. 변조한 반입본 거절 뒤에도 활성 커밋은 유지됐다. `activate`로 이전 버전 복귀·신버전 재활성화 후 HTTP 응답을 확인했다. 교체용 심볼릭 링크에서 서버가 시작되지 않던 문제도 수정했다. [정확한 준비·설치·복귀 명령](../tools/offline/README.md)

### 앞선 업무 흐름 검증
Windows에서 `npm run check` 241/241개, `node scripts/smoke-browser.mjs` 31/31개를 통과했다. 고정한 eGovFrame 5.1.0 소스와 Java 17/HSQL에서 `mvn -B -ntp -Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest package` 11/11개를 통과했다. 일반 계정은 두 행을 조회했고 관리자는 243행을 저장한 뒤 값을 다시 읽었다. 한 행에 권한이 없거나 오래된 버전이면 배치 전체가 롤백되어 원본과 버전이 유지됐다.

Windows Chrome 158과 새로 생성한 Nexacro 24.0.0.600 폼에서 배정표만 수정한 상태로 호스트 닫기를 확인했다. 취소하면 초안과 화면이 남았고, 닫기를 확정하면 원래 메모 입력란과 선택 범위가 복원됐다. 별도의 편집 표 시험에서 합성 5,000행을 스크롤할 때 측정 지점별로 DOM에 13·12·18행을 유지했다. 셀 편집 중 탭 닫기를 취소하거나 다른 탭을 다녀와도 입력값·포커스·선택 범위가 유지됐다.

시험 세션 수명 20초로 새 WRE를 기동했다. 게시판을 닫은 상태, 여는 도중, 이미 연 상태에서 즉시 시도한 첫 로그인은 각각 200이었다. 인증 전 21초를 기다린 첫 로그인은 401 `session_expired`였고 호스트에서 세션을 다시 확인한 뒤 로그인하면 200이었다. 앞선 한 차례 실패에서는 응답 코드의 상세값과 요청 시간이 기록되지 않아 두 사건의 원인이 같은지는 확인할 수 없다.

합성 게시글·배정·규모 검증 SQL을 적용한 뒤 확장 서버에서 `STEMPEED_EGOV_EDITOR=1 STEMPEED_EGOV_DATASET=seeded STEMPEED_BROWSER_CHECK=1 node scripts/smoke-egovframe.mjs`를 실행했다. 최종 Windows HeadlessChrome 156.0.8078.4 실행에서 인증 16개, 게시글 45개, HTML 호스트 9개, 배정표·탭 31개, DB 243행 중 33행 동시 저장 등 12개, 합성 5,000행 표 19개 항목이 통과했다. 공개 목록과 검색·페이지 조회도 통과했다. 별도로 실제 Nexacro WRE에서 배정표·탭 32개 항목과 호스트의 닫기 확인 두 선택을 검증했다.

Windows 기본 두벌식 시험에서는 별도 프로필의 Chrome for Testing 창을 찾았으나 Windows 자동화 도구가 재선택 후에도 창의 소유자를 확인하지 못했다. 실제 키를 보내지 않았다. Chromium 조합 경로와 OS 두벌식 실기 결과는 구분한다.

Ubuntu 26.04의 헤드리스 Chrome 158.0.8127.107에서 저장 버튼이 선택됐어도 시험 창이 비활성 상태여서 저장 확인 포커스 검사가 실패하는 것을 재현했다. 브라우저 검사 도구가 전용 시험 탭을 활성화하도록 수정한 뒤 같은 게시글 검사 1차 구간 26개가 통과했다. 원격 편집 검사도 로컬과 같이 기본 배정 3행과 규모 검증 240행을 함께 적재한다.

Ubuntu 26.04의 전용 Xvfb 화면에서 Firefox 161.0.1과 Orca 50.3의 Speech Dispatcher 출력을 확인했다. 제목 검색, 검색 결과의 편집 버튼, 제목·본문·저장 버튼, 공백뿐인 본문의 오류 설명을 읽었다. 수정 전에는 저장 버튼이 비활성화될 때 포커스가 문서 본문으로 빠져 실제 저장이 성공해도 완료 문구가 읽히지 않았다. 수정 후 저장 결과에 포커스가 돌아가며 Orca가 “서버에서 저장을 확인했습니다.”라고 읽었다. 사용자가 다른 입력란에서 조합 중이거나 다른 업무를 보고 있으면 포커스를 옮기지 않는다.

2026-12-03 Windows 11 Chrome 158.0.8127.91에서 서버에 CRLF로 저장된 본문을 열었다. 수정 전에는 내용이 같은 한글 조합을 끝내거나 편집 후 Ctrl+Z로 원문에 돌아와도 미저장 상태가 됐다. 수정 후 두 경우 모두 원본 CRLF와 포커스를 유지하고 이탈 경고가 해제됐다. 실제로 내용이 달라진 본문은 기존처럼 textarea의 LF 값으로 저장한다.

Nexacro 24.0.0.600 WRE와 Java 17/HSQL에서 첫 저장의 응답을 한글 조합 중에 전달했다. Chromium DevTools 입력 경로로 `LEFT[]RIGHT` 안에 ㄱ→가→각을 입력하자 응답 전후 본문 포커스와 커서 위치 6이 유지됐다. 두 번의 PATCH가 각각 200을 반환했고, 별도 GET에서 첫 저장값 `LEFT[]RIGHT`(버전 3)과 다음 저장값 `LEFT[각]RIGHT`(버전 4)를 확인했다. Windows 입력기 시험 창에 실제 키보드 포커스가 있는지 확인할 수 없어 OS 두벌식 입력 검증은 남아 있다.
Windows에서 `npm run check` 231/231개, `node scripts/smoke-browser.mjs` 31/31개가 통과했다. 고정 백엔드와 합성 12건 DB에 `STEMPEED_EGOV_EDITOR=1 STEMPEED_EGOV_DATASET=seeded STEMPEED_BROWSER_CHECK=1 node scripts/smoke-egovframe.mjs`를 실행해 인증 16개, 편집 42개, HTML 호스트 공유 세션 9개를 통과했다. 편집 검사는 조합 중 저장 응답 전후의 선택 범위·포커스와 본문 되돌리기를 포함한다.

2026-12-03 Windows 11 Chrome 158.0.8127.91 헤드리스, Nexacro SDK 24.0.0.600, Java 17/HSQL의 합성 작성자 계정에서 확인했다. 포트 4184의 실제 WRE에 한 번 로그인해 이미 열린 게시판에서 제목·본문을 저장했다. 서버 재조회에서 두 필드와 버전 증가를 확인했다.
호스트 로그아웃 뒤 도착한 저장 요청과 테스트용 20초 절대 만료 뒤 처음 제출한 저장 요청이 각각 401로 거절됐다. 재인증 후 재조회한 제목·본문·버전은 모두 직전 저장값과 일치했다. 기본 세션 수명은 30분이다. 로그아웃 송신 실패를 모의한 검사에서는 편집을 잠갔고, 호스트가 서버의 유효한 세션을 재확인한 뒤에만 편집을 재개했다. Java/HSQL 편집 검사 명령은 아래에 있으며 CI에서는 HTML 호스트로 같은 세션 계약을 검사한다.
Windows `npm run check` 231/231개와 `node scripts/smoke-browser.mjs`의 Workbench 31/31개 검사가 통과했다. 20초 세션 시험의 한 실행에서 첫 로그인에 401이 발생했다. 같은 설정의 재실행과 기본 30분 세션의 첫 로그인은 성공했으며 최초 401의 원인은 확인하지 못했다.
기본 세션에서 작성자 상세 GET이 동일 세션 확인용 헤더와 함께 200을 반환했다. 미완료 조합 이벤트를 모의한 뒤 호스트에서 세션을 재확인하자 같은 사용자의 입력이 미저장 초안으로 복원됐다. 추가 로그인과 PATCH는 없었다. Windows Chrome 159의 Java/HSQL 통합 검사에서도 인증 16개, 편집 36개, HTML 호스트 공유 세션 9개 항목이 통과했다.
Windows CI에서 WRE 시작 페이지가 404를 반환했다. 로컬에서 8.3 별칭 경로로 재현해 WRE 루트와 파일의 실제 경로를 같은 방식으로 해석하도록 수정했다. `node --test --test-name-pattern="mounted Nexacro assets" tests/egovframe-server.test.mjs`로 시작 페이지 200과 외부 디렉터리 파일 404를 확인했고, `npm run check` 231/231개가 통과했다.

2026-12-03 폼 내부 목록 변경에서 Windows `npm run check` 226/226개와 `node scripts/smoke-browser.mjs`의 Workbench 31/31개 검사를 통과했다. 아래 Java/HSQL 편집 검증 명령의 Chrome 159 실행에서도 `readOnlyBoardDocument`가 통과했다.
Nexacro SDK 24.0.0.600의 `nexacrodeploy.exe`로 생성한 WRE(4185)와 Java 17/HSQL 합성 게시판(개발 서버 4184)을 Windows 11 Chrome 158.0.8127.91 헤드리스에서 연결했다. 인증·편집 옵션을 함께 켜도 폼 안의 목록에는 로그인·편집 UI와 인증 API 요청이 없었다. 초기 10건·다음 페이지 2건·제목 검색 1건을 확인했다.
마우스와 Enter로 각각 닫은 뒤 프레임이 제거되고 메모 입력란이 실제 DOM 포커스를 받았다. 키보드만으로 목록 검색란에 입력한 뒤 Shift+Tab 두 번과 Enter로 닫고 원래 메모에 이어 썼다. 기존 메모, 선택 범위, 새 탭 열기도 검증했다. 재현 명령은 [호스트 실행 안내](../integrations/nexacro24/README.md)에 있다.

2026-12-03 Windows 11, Nexacro Studio/SDK 24.0.0.600, Chrome 158.0.8127.91 헤드리스에서 공식 `nexacrodeploy.exe`로 생성한 폼을 HTTP로 열었다.
기본 게시판 포트 4174가 이미 사용 중이어서 그 주소에서는 탭 열기·닫기·복귀만 확인했다. 포트를 4184로 설정한 격리된 Java 17/HSQL 게시판에서 일반 작성자의 로그인·제목/본문 저장·재조회·검색, 탭 재진입 시 세션 유지와 로그아웃 후 익명 상태를 확인했다. 여러 번 왕복해도 호스트 메모가 남았다. Tab 키로 메모에서 열기 버튼으로 이동해 포커스 표시를 확인했고 Enter 키로 게시판을 다시 열었다.
SDK는 로컬 검증에 사용한다. GitHub Actions는 Stempeed 자체와 eGovFrame 통합을 검사한다.

2026-12-03 이탈 확인 변경에서 Windows `npm run check` 224/224개와 아래 실제 Java/HSQL 브라우저 명령이 통과했다. Chrome 159에서 인증 16개·편집 36개 항목을 확인했다.
Windows Chrome 158.0.8127.91 헤드리스에서 실제 입력 후 브라우저 기본 대화상자를 조작했다. 새로고침과 탭 닫기에서 머무르기를 누르면 초안이 남고, 나가기를 누르면 이동했다. 폐기·저장 후에는 대화상자가 뜨지 않았으며 저장한 값을 다시 조회했다.

2026-12-03 게시글 편집본에서 Windows Node 26.13.0 `npm run check`는 224/224개, `node scripts/smoke-browser.mjs`는 실제 URL Workbench 31/31개를 통과했다.
Java 17·HSQL로 `mvn -B -ntp -Dtest=StempeedArticleEditorTest package`의 테스트 6개를 통과했다. Windows에서 Maven 다운로드 파일의 일시적 잠금이 풀린 뒤
`mvn -B -ntp jar:jar spring-boot:repackage`로 같은 컴파일 결과를 패키징했다.
확장 JAR와 합성 12건 DB를 기동해 `STEMPEED_EGOV_EDITOR=1 STEMPEED_EGOV_DATASET=seeded STEMPEED_BROWSER_CHECK=1 node scripts/smoke-egovframe.mjs`를 실행했다.
Windows Headless Chrome 159에서 로그인·한글 제목 검색·저장 중 재편집·새로고침 후 DB 값 재조회·버전 충돌·타 계정 거부가 통과했다.
백엔드 주소, 고정 소스 경로와 DB 초기화 방법은 [연동 안내](../integrations/egovframe/README.md)에 있다.

2026-12-03 브랜치 통합본에서 Windows Node 26.13.0으로 `npm run check`를 실행해 204/204개가 통과했다.
Windows Chrome 158 헤드리스에서 로컬 HTTP 서버의 `/tests/workbench.html` 31/31개가 통과했다.
기본 화면의 포인터 취소와 삭제 복구 후 첫 행 포커스도 확인했다. eGovFrame 화면은 합성 HTTP 서버의 25행으로
페이지 번호 이동, 미제출 검색 조건과 마지막 성공 조건의 구분, 조회 중 표시, 두 ID 필드의 제약을 Windows Chrome에서 확인했다.

PR #9 인증 구현에서 변경 전 183개를 보존하고 인증 서버 13개·클라이언트/검사 경계 8개를 더한 **204/204 로컬 검사 통과**.
strict TypeScript/타입 계약/의존성 정책 및 HTTP 모듈 그래프를 포함한다.
Linux Node22.16.0/npm10.9.2/사전 설치 TypeScript5.8.3 사용. 오프라인 npm 설치는 캐시 부재로 실패했다.

이전 `37c5756`은 Ubuntu/Windows CI, 실제 URL Workbench, 공식 Java/HSQL empty/seeded 조회 CI가 통과했다.
`main`의 원격 검증 결과는 해당 커밋의 GitHub Actions에서 확인한다.
새 live 경로는 관리자/일반 사용자 인증·실패·재확인·로그아웃과 실제 Chrome 폼 검사를 포함한다.
자세한 실행 범위는 `verification/G1b-auth.md`, 조회 기록은 `verification/G1a-egovframe.md`다.

## 아직 없는 것
정식 공개 Transaction/Grid/Form API, 실제 기관 계정·업무 화면을 사용한 인수, 전체 KRDS 준수 검토,
기관 운영망 업데이트·복구 실증, LTS·인증·공식 채택.
Windows 기본 한글 입력기 실기와 전체 화면의 접근성 감사는 남았다.
런타임 외부 의존성은 없으며 패키지는 미게시 상태다.

## 중단 복구 이력
중복 조회 구현(PR #4/#8/#10)을 비교해 PR #9의 조회·인증 예제를 개발 기준으로 선택했다.
PR #9의 초기 live 실패는 공식 HSQL DB에 게시글이 있다고 가정한 데서 발생했다.
기본 빈 DB와 합성 12행 DB의 실제 서버 검사를 분리했고 기존 목록/검색/페이지 검사는 유지했다.
제품 기준은 `PRODUCT.md`/`ROADMAP.md`, 다음 단위는 `HANDOFF.md`를 따른다.
