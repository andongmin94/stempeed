# Nexacro 24에서 로그인하고 게시글 편집하기

Windows용 Nexacro 24 Web Runtime의 합성 업무 폼에서 샘플 계정으로 로그인하면 같은 화면 안의 게시판에서 작성자 또는 관리자가 제목과 본문을 저장할 수 있다. 게시판은 호스트와 같은 개발 서버의 세션을 확인한다. 비밀번호 입력은 Nexacro 폼에서 한 번만 한다.

## Windows에서 실행

1. 로컬 eGovFrame 백엔드에 Java 편집 확장과 합성 게시글 12건을 적용하고 기동한다. 아래 명령은 Java 서버 포트 8080과 게시판 포트 4174를 사용한다. [백엔드 및 합성 데이터 실행 안내](../egovframe/README.md#선택적-게시글-편집-실행)
2. Nexacro Studio 및 SDK 24.0.0.600이 설치된 PC에서 PowerShell을 열고 **저장소 루트**에서 폼을 생성한다. 생성 결과는 새 임시 폴더에 둔다. 설치 경로가 다르면 `$sdkDir`과 `$deployTool`을 조정한다.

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
```

3. 같은 PowerShell에서 개발 서버를 실행하고 Chrome으로 `http://127.0.0.1:4174/nexacro/index.html`을 연다. 포트가 사용 중이면 프로젝트 생성 전에 임시 폴더의 `appvariables.xml`에서 `BoardPort`를 바꾸고 아래 `PORT`도 맞춘다.

```powershell
$env:PORT = '4174'
$env:STEMPEED_EGOV_BACKEND = 'http://127.0.0.1:8080'
$env:STEMPEED_EGOV_AUTH = '1'
$env:STEMPEED_EGOV_EDITOR = '1'
$env:STEMPEED_NEXACRO_WRE_DIR = $wreDir
npm run dev:egovframe
```

개발 서버는 `STEMPEED_NEXACRO_WRE_DIR`에서 이 예제가 사용하는 Chrome용 생성 파일만 제공한다. SDK의 인라인 스크립트·스타일과 동적 스크립트 실행에 필요한 CSP 설정은 로컬 WRE 진입 문서에 적용한다. 폼과 프로젝트 설정은 직접 작성했다. [TOBESOFT의 CSP 요구사항](https://docs.tobesoft.com/product_information_nexacro_n_v24_ko/product_restrictions) · [프로젝트 파일 형식](https://docs.tobesoft.com/advanced_development_guide_nexacro_n_v24_ko/2ef9308a2fdc2576) · [공식 생성 도구 안내](https://docs.tobesoft.com/development_tools_guide_nexacro_n_v24_en/e34846889633ea3a)

## 브라우저에서 확인

1. 메모를 입력하고 **폼에서 게시판 열기**를 누른다. 합성 게시판은 첫 페이지 10건, 다음 페이지 2건이다. Nexacro 폼에서 샘플 관리자 또는 해당 게시글의 작성자로 로그인한다. 열려 있는 게시판의 편집 버튼이 활성화된다. [WebBrowser 공식 안내](https://docs.tobesoft.com/developer_guide_nexacro_n_v24_en/8034e18ff678758b)
2. **편집**을 눌러 제목과 본문을 수정하고 **서버에 저장**한다. **서버 버전 확인**을 눌러 저장한 값과 버전을 확인한다.
3. 추가로 본문을 수정한 상태에서 호스트의 **로그아웃**을 누른다. 편집 중이던 내용을 숨기고 저장을 비활성화한다. 세션이 만료된 뒤 처음 저장을 시도하면 서버가 401을 반환하고 호스트와 게시판이 로그인 상태를 다시 확인한다.
4. 미저장 변경이 있을 때 **폼 게시판 닫기**를 누르면 확인창이 표시된다. 취소하면 초안을 유지한다. 닫기를 확인하면 원래 메모 입력으로 포커스가 돌아온다. **Stempeed 게시판 열기 (새 탭)**도 계속 쓸 수 있다.

5. **업무 배정표 열기**에서 업무 두 행을 수정하고 **배정표 저장**을 누른다. **다시 조회**로 시간을 확인한다. 두 업무 탭을 오가며 검색어와 선택한 셀이 유지되는지, 배정표에 초안이 있을 때도 폼을 닫기 전에 확인을 받는지 검사한다.

## 별도 포트에서 공개 목록 사용

인증 연동 없이 공개 목록만 삽입할 때는 WRE를 별도 PowerShell에서 `python -m http.server 4175 --bind 127.0.0.1 --directory $wreDir`로 실행한다. 게시판 서버에는 `STEMPEED_NEXACRO_HOST_ORIGIN=http://127.0.0.1:4175`를 지정하고 `http://127.0.0.1:4175/index.html`을 연다. 이 구성에서 호스트가 삽입하는 문서는 공개 `/board-list`다.
