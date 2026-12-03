# Nexacro 24에서 Stempeed 게시판 열기

Windows용 Nexacro 24 Web Runtime에서 합성 업무 폼의 버튼으로 로컬 eGovFrame 게시판을 새 탭에 연다. 게시판 탭을 닫으면 원래 폼의 메모를 이어 쓸 수 있다.
게시판 로그인은 Stempeed 개발 서버가 관리한다. 호스트 폼은 로그인 정보나 게시글 데이터를 주고받지 않는다.

## Windows에서 실행

1. 로컬 eGovFrame 백엔드와 게시판을 기동한다. 제목·본문 저장까지 시험하려면 Java 편집 확장과 합성 DB를 사용한다. 기본 게시판 주소는 `http://127.0.0.1:4174/`다. [게시판 실행 안내](../egovframe/README.md#선택적-게시글-편집-실행)
2. Nexacro Studio 및 SDK 24.0.0.600이 설치된 PC에서 다음 PowerShell을 **Stempeed 저장소 루트**에서 실행한다. 결과물은 새 임시 폴더에 생성한다. 설치 경로가 다르면 `$sdkDir`과 `$deployTool`을 조정한다.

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
이 예제의 폼과 프로젝트 설정은 직접 작성했다. Nexacro SDK와 생성된 WRE 파일은 로컬 설치본을 사용한다. [프로젝트 파일 형식](https://docs.tobesoft.com/advanced_development_guide_nexacro_n_v24_ko/2ef9308a2fdc2576) · [공식 생성 도구 안내](https://docs.tobesoft.com/development_tools_guide_nexacro_n_v24_en/e34846889633ea3a) · [새 탭 열기 API](https://docs.tobesoft.com/reference_guide_nexacro_n_v24_ko/System)

## 브라우저에서 확인

1. Chrome에서 `http://127.0.0.1:4175/index.html`을 열고 원래 화면에 메모를 입력한다.
2. **Stempeed 게시판 열기 (새 탭)** 버튼을 누른다. 새 탭에서 샘플 계정으로 로그인한 뒤 합성 게시글을 검색·수정·저장한다. 새로고침해서 저장된 값을 확인한다.
3. 게시판 탭을 닫는다. 원래 Nexacro 폼에 메모가 남아 있는지, 더 입력할 수 있는지 확인한다.
4. 같은 버튼으로 다시 게시판을 연다. 기존 게시판 세션을 확인하고 로그아웃한다. 탭을 닫았다 다시 열어 로그인이 해제됐는지 확인한다.
