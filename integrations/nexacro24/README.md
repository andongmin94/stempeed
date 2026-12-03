# Nexacro 24에서 Stempeed 게시판 열기

Windows용 Nexacro 24 Web Runtime의 합성 업무 폼에서 공개 게시판을 열고 제목 검색과 페이지 이동을 할 수 있다. 목록을 닫으면 메모 입력란으로 포커스가 돌아온다.
기존 새 탭 버튼으로는 로그인·게시글 편집 예제를 열 수 있다. 게시판 로그인은 Stempeed 개발 서버가 관리한다.

## Windows에서 실행

1. 로컬 eGovFrame 백엔드를 기동한다. 여러 페이지와 검색을 확인하려면 합성 게시글 12건을 넣는다. 새 탭에서 편집까지 시험하려면 Java 편집 확장을 사용한다. [백엔드 및 합성 데이터 실행 안내](../egovframe/README.md)
2. 저장소 루트에서 게시판 개발 서버를 실행한다. 아래 명령은 백엔드 포트 8080, 게시판 포트 4174, Nexacro 호스트 포트 4175를 사용한다. 로그인·편집 예제를 함께 쓸 때는 기존 인증·편집 옵션도 설정한다.

```powershell
$env:STEMPEED_EGOV_BACKEND = 'http://127.0.0.1:8080'
$env:STEMPEED_NEXACRO_HOST_ORIGIN = 'http://127.0.0.1:4175'
npm run dev:egovframe
```

3. Nexacro Studio 및 SDK 24.0.0.600이 설치된 PC에서 별도 PowerShell을 열고 **저장소 루트**에서 폼을 생성한다. 결과물은 새 임시 폴더에 생성한다. 설치 경로가 다르면 `$sdkDir`과 `$deployTool`을 조정한다.

```powershell
$scratch = Join-Path $env:TEMP ("stempeed-nexacro24-" + [guid]::NewGuid())
Copy-Item -LiteralPath 'integrations/nexacro24/host' -Destination $scratch -Recurse
$sdkDir = Join-Path ${env:ProgramFiles(x86)} 'TOBESOFT\Nexacro N\SDK\24.0.0'
$deployTool = Join-Path $env:ProgramFiles 'TOBESOFT\Nexacro N\Tools\nexacrodeploy.exe'
$wreDir = Join-Path $scratch 'wre'
& $deployTool -P (Join-Path $scratch 'StempeedProbe.xprj') -O (Join-Path $scratch 'generated') `
    -B (Join-Path $sdkDir 'nexacrolib') -GENERATERULE (Join-Path $sdkDir 'generate') `
    -D $wreDir -L (Join-Path $scratch 'generate.log')
if ($LASTEXITCODE -ne 0 -or !(Test-Path (Join-Path $wreDir 'index.html'))) {
    throw "Nexacro 생성 실패. 로그 파일은 $scratch\generate.log 입니다."
}
python -m http.server 4175 --bind 127.0.0.1 --directory $wreDir
```

게시판 포트가 이미 사용 중이면 새 게시판 서버의 `PORT`와 임시 폴더의 `appvariables.xml`에 있는 `BoardPort`를 같은 번호로 지정한 뒤 Nexacro 프로젝트를 생성한다.
호스트 포트를 바꾸면 `python -m http.server`의 포트와 `STEMPEED_NEXACRO_HOST_ORIGIN`도 맞춘다. 게시판 서버는 이 출처에만 `/board-list` 삽입을 허용한다. 출처 설정이 없으면 프레임 삽입이 차단된다.
이 예제의 폼과 프로젝트 설정은 직접 작성했다. Nexacro SDK와 생성된 WRE 파일은 로컬 설치본을 사용한다. [프로젝트 파일 형식](https://docs.tobesoft.com/advanced_development_guide_nexacro_n_v24_ko/2ef9308a2fdc2576) · [공식 생성 도구 안내](https://docs.tobesoft.com/development_tools_guide_nexacro_n_v24_en/e34846889633ea3a) · [새 탭 열기 API](https://docs.tobesoft.com/reference_guide_nexacro_n_v24_ko/System)

## 브라우저에서 확인

1. Chrome에서 `http://127.0.0.1:4175/index.html`을 열고 메모를 입력한다. **폼에서 게시판 열기**를 누르면 같은 탭의 WebBrowser에 공개 게시물 목록이 표시된다. [WebBrowser 공식 안내](https://docs.tobesoft.com/developer_guide_nexacro_n_v24_en/8034e18ff678758b)
2. 합성 데이터의 첫 페이지 10건과 다음 페이지 2건을 확인한다. 첫 페이지로 돌아가 게시물 제목 하나를 그대로 검색하면 그 게시물만 남는다.
3. **폼 게시판 닫기**를 누른 직후 아무 곳도 클릭하지 않고 메모를 이어 쓴다. 목록이 사라지고 원래 메모에 글자가 입력돼야 한다.
4. 메모 일부를 선택하고 Tab·Enter로 목록을 다시 연다. 닫기 버튼에 포커스가 오면 Enter로 닫는다. 원래 선택 범위에 바로 입력해 교체할 수 있다.
   목록 안의 제목 검색란에 입력한 상태에서도 Shift+Tab으로 새 탭 버튼, 닫기 버튼 순으로 돌아가 Enter로 닫을 수 있다.
5. **Stempeed 게시판 열기 (새 탭)**은 별도 업무 화면을 연다. 새 탭에서 로그인·저장·재조회하고 닫아도 호스트 메모가 남는다.
