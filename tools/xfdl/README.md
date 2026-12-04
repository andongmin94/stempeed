# XFDL 검색 폼을 HTML로 옮기기

이 도구는 Nexacro Desktop FDL 2.1의 단일 Form에서 첫 Layout을 읽어 편집 가능한 UTF-8 HTML과 수동 이전 목록을 만든다. 예제는 프로젝트에서 작성한 합성 게시물 검색 폼이다. Python 3 표준 라이브러리로 변환하며, HTML 미리보기에는 프로젝트의 Node.js 도구를 사용한다.

```sh
python tools/xfdl/convert.py tools/xfdl/sample/BoardSearch.xfdl tools/xfdl/generated --binding tools/xfdl/sample/board-search.json
npm ci
npm run preview:screen
```

환경에 따라 `python3`를 사용한다. 브라우저에서 `http://127.0.0.1:4190/preview/`를 열고 `tools/xfdl/generated/screen.html`의 문구를 바꾼 뒤 저장하면 열린 화면이 새로고침된다. 실제 제목 조회에는 미리보기 시작 전에 `STEMPEED_EGOV_BACKEND=http://127.0.0.1:8080`을 설정하고 합성 게시글을 넣은 백엔드를 실행한다. 개발 서버의 기본 포트는 `PORT`로 바꿀 수 있다. [백엔드 실행과 데이터 준비](../../integrations/egovframe/README.md)

## 보존 범위

| 원본 | 변환 결과 |
| --- | --- |
| `Static`의 ID와 텍스트 | 원래 줄바꿈과 연속 공백을 표시하는 단락 |
| `Edit`의 ID, 접근성 레이블, 값, 양의 최대 길이 | 레이블과 한 줄 입력란. 비밀번호 입력란의 초기값은 비운다. |
| `Button`의 ID와 텍스트 | 원래 캡션을 표시하고 빈 캡션도 유지한다. 검토한 조회 매핑을 지정하면 폼 제출을 활성화한다. |
| 다른 컴포넌트 | 원본 위치에 수동 이전 표시 |
| 위치·크기·스타일, 추가 Layout, Dataset·바인딩·이벤트·스크립트 | `conversion.json`에서 검토할 원본 요소나 속성 확인 |

`conversion.json`에는 원본 파일명과 SHA-256, 변환된 컨트롤 ID, 적용한 매핑이 들어간다. 변환은 새 출력 디렉터리에서만 실행되어 원본 및 편집한 출력 파일을 보존한다. 다시 변환할 때는 새 디렉터리를 지정해 차이를 검토한다. 다른 위치의 결과는 `node tools/xfdl/preview.mjs <screen.html>`로 연다.

`--binding`은 담당자가 **원본 이벤트의 동작을 검토한 후** 명시하는 옵션이다. 제공한 매핑의 입력·버튼·결과 ID, 버튼의 `onclick`, 공개 게시판 ID를 확인한 뒤 기존 `BoardClient`로 조회 결과 건수를 표시한다. 이벤트 이름만 같은 다른 업무라면 별도 구현이 필요하다. 원본 스크립트는 원본 XFDL에 보존한다. 매핑을 생략하면 버튼은 비활성 상태로 변환된다.

## IDE에서 같은 화면 편집

프로젝트 루트를 열고 위 변환을 한 번 실행한다. 두 IDE 모두 같은 `screen.html`을 편집하고 같은 미리보기 서버를 실행한다.
서버를 같은 주소에서 다시 시작하면 열린 탭이 중단 중에 저장한 변경도 읽는다. 기존 변환물을 직접 편집한 경우에는 `<head>`에 `<link rel="stylesheet" href="/preview/screen.css">`를 추가하면 원래 줄바꿈과 공백이 표시된다.

- **VS Code**에서 명령 팔레트의 **Tasks: Run Task**를 선택하고 **Stempeed Screen Preview**를 실행한다. **Browser: Open Integrated Browser**에서 미리보기 주소를 열면 편집기와 나란히 확인할 수 있다. [VS Code 작업 안내](https://code.visualstudio.com/docs/debugtest/tasks) · [내장 브라우저 안내](https://code.visualstudio.com/docs/debugtest/integrated-browser)
- **IntelliJ IDEA**에서 Node.js와 npm을 설정하고 실행 구성 **Stempeed Screen Preview**를 선택해 실행한다. 실행 창의 미리보기 주소를 연다. [IntelliJ IDEA npm 실행 구성](https://www.jetbrains.com/help/idea/run-debug-configuration-npm.html)

VS Code 1.144.1에서 위 작업을 실행하고 HTML을 저장해 열린 내장 브라우저 탭의 제목 변경을 확인했다. Windows IntelliJ IDEA 2026.3에서는 내장 포매터로 변환 HTML을 저장했을 때 Chrome 158의 기존 탭이 자동 갱신되는 것을 확인했다. IntelliJ 도구 모음에서 공유 구성을 시작하는 단계는 수동 확인 대상으로 남아 있다.

## 원본 WRE와 변환 화면 비교

1. 기존 안내에 따라 게시글 12건을 넣은 로컬 백엔드를 실행한다. Windows에서 Nexacro 24 SDK를 사용하는 계정으로 호스트 프로젝트를 임시 폴더에 복사한다. 생성 도구를 실행하기 **전에** 아래 명령으로 임시 프로젝트의 폼을 바꾼다. [Windows 호스트 생성 명령](../../integrations/nexacro24/README.md#windows에서-실행)

   ```powershell
   Copy-Item -LiteralPath 'tools/xfdl/sample/BoardSearch.xfdl' -Destination (Join-Path $scratch 'Base/Host.xfdl') -Force
   ```

2. 호스트 안내의 `nexacrodeploy.exe` 명령으로 해당 임시 프로젝트의 WRE를 생성한다. 저장소 루트에서 HTML을 변환·빌드한 뒤 아래 비교를 실행한다.

   ```powershell
   $env:STEMPEED_EGOV_BACKEND = 'http://127.0.0.1:8080'
   $env:CHROME_BIN = "$env:ProgramFiles/Google/Chrome/Application/chrome.exe"
   npm run build
   node tools/xfdl/compare.mjs tools/xfdl/generated/screen.html $wreDir
   ```

비교는 실제 원본 WRE의 입력·버튼과 변환 HTML의 입력·버튼을 각각 조작해 같은 API의 결과를 확인한다. 합성 데이터에서 빈 검색어는 12건, `STEMPEED-CI-게시글-12`는 1건, 미등록 제목은 0건이다. 생성된 WRE와 상용 SDK는 로컬에 둔다. [TOBESOFT 공식 생성 도구 안내](https://docs.tobesoft.com/development_tools_guide_nexacro_n_v24_en/e34846889633ea3a)
