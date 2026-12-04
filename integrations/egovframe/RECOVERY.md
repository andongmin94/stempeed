# 합성 배정표·게시글 HSQL 백업과 복원

이 절차는 고정된 eGovFrame 5.1.0 예제와 HSQLDB 2.7.4의 폐기 가능한 파일 카탈로그를 대상으로 한다. 기본 `Globals.DbType=hsql` 구성은 기동할 때 메모리 DB를 새로 만든다. 백업 연습에는 별도로 준비한 파일 모드 빌드와 합성 데이터를 사용한다. 기관 DB·실제 계정·온라인 백업·시점 복구·다른 DB 엔진은 이 검증 범위 밖이다.

## 격리된 파일 모드 빌드

저장소 루트에서 PowerShell로 실행한다. Java 17, Maven, Node, Git 및 tar를 사용한다. 기존 검토 출처와 커밋을 고정하는 방법은 [연동 안내](README.md#선택적-게시글-편집-실행)를 따른다.

```powershell
$repo = (Resolve-Path '.').Path.Replace('\', '/')
$pinned = 'C:/path/to/pinned/egovframe-checkout'
$scratch = Join-Path ([IO.Path]::GetTempPath()) ('stempeed-recovery-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory $scratch | Out-Null
$server = Join-Path $scratch 'server'
node integrations/egovframe/editor/prepare.mjs $pinned $server --file-hsql
if ($LASTEXITCODE) { throw 'Recovery source preparation failed' }
Push-Location $server
try {
  mvn -B -ntp '-Dtest=StempeedArticleEditorTest,StempeedAssignmentsTest,StempeedFileHsqlConfigTest' package
  if ($LASTEXITCODE) { throw 'Recovery backend build failed' }
} finally {
  Pop-Location
}
```

Maven 캐시를 미리 준비했다면 `-o`와 `-Dmaven.repo.local=...`을 함께 사용한다. `--file-hsql`은 `upstream.json`에 고정된 `8194e04822d439e204f0a21f2d2840c7ec0ec807`의 `EgovConfigAppDatasource.java`를 새 빌드 디렉터리에서만 조정한다. `stempeed.recovery.file=true`에서 HSQL 매퍼를 그대로 사용하고, 업스트림 Hikari 데이터 소스에 직접 HSQL JDBC 드라이버와 절대 경로의 파일 URL을 요구한다. 지원 범위를 벗어난 URL로 기동하면 설정 오류가 난다. 플래그를 생략하면 이 빌드도 원래 메모리 모드로 동작한다. [고정 소스의 데이터 소스 설정](https://github.com/eGovFramework/egovframe-template-simple-backend/blob/8194e04822d439e204f0a21f2d2840c7ec0ec807/src/main/java/egovframework/com/config/EgovConfigAppDatasource.java)

## 카탈로그 세대 등록

파일 모드에서 편집 API를 켤 때는 카탈로그마다 고유한 `stempeed.recovery.generation` 값(1~9,223,371)을 설정한다. 세대 번호와 카탈로그 경로의 대응을 DB 백업·복원 디렉터리와 별도로 보관한다. 기존 파일 카탈로그에 이 빌드를 처음 적용하거나, 백업을 복원하거나, 이전 카탈로그를 다시 활성화할 때는 지금까지 사용한 번호보다 큰 미사용 번호를 등록한다. 같은 카탈로그를 복원 없이 재기동하는 경우에는 현재 등록된 번호를 다시 사용한다. 세대 기록을 복원 스냅샷으로 덮어쓰지 않는다.

기존 파일 DB는 새 세대를 지정하고 초기화 SQL을 끈 상태에서 연다. Java는 파일 편집 모드에서 세대가 없거나 유효하지 않으면 DB 연결과 초기화 SQL 실행 전에 기동을 중단한다. 등록 기록을 확인할 수 없으면 편집을 켜기 전에 복구한다. API의 버전은 이전처럼 부호 있는 BIGINT 범위의 10진 문자열이고, 정상 저장 한 건마다 1씩 증가한다. 파일 모드에서만 세대당 번호 1조 개를 예약한다. 다른 세대의 번호는 행 내부 카운터가 같아도 HTTP 412로 거절한다. 카탈로그마다 행의 저장 카운터를 0~999,999,999,999로 제한하고 마지막 값에 도달한 행의 추가 변경을 거절한다.

## 최초 실행과 백업

다음 함수는 스크래치 디렉터리의 `assignments` 카탈로그를 연다. 예시 포트는 서로 비어 있는 루프백 포트로 바꿀 수 있다. 초기 스키마·마이그레이션·합성 배정 데이터는 원본 카탈로그를 처음 만들 때만 적용한다.

```powershell
$dir = $scratch.Replace('\', '/')
$jar = "$dir/server/target/egovframe-boot-simple-backend-5.1.0.jar"
$hsql = 'C:/path/to/maven-repository/org/hsqldb/hsqldb/2.7.4/hsqldb-2.7.4.jar'
$archive = "$dir/catalog.tar.gz"
$env:EGOV_JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:EGOV_CRYPTO_KEY = node -p "require('node:crypto').randomBytes(16).toString('hex')"
New-Item -ItemType Directory "$dir/original", "$dir/divergent", "$dir/restored" | Out-Null
$ledger = "$dir/catalog-generations"
New-Item -ItemType Directory $ledger | Out-Null

function Get-LatestCatalogGeneration {
  (Get-ChildItem -LiteralPath $ledger -File |
    ForEach-Object { [int]$_.Name } | Measure-Object -Maximum).Maximum
}

function Register-RecoveryCatalog([string]$Copy, [int]$Generation) {
  if ($Generation -le (Get-LatestCatalogGeneration) -or $Generation -lt 1 -or $Generation -gt 9223371) {
    throw 'Allocate a new catalog generation'
  }
  New-Item -ItemType File "$ledger/$Generation" -Value "$dir/$Copy/assignments" -ErrorAction Stop | Out-Null
}

function Start-RecoveryBackend([string]$Copy, [int]$Generation, [switch]$Initialize) {
  $catalog = "$dir/$Copy/assignments"
  if ($Generation -ne (Get-LatestCatalogGeneration) -or
      (Get-Content -LiteralPath "$ledger/$Generation" -Raw -ErrorAction Stop) -ne $catalog) {
    throw 'This catalog must be registered as the latest generation'
  }
  if ($Initialize -and (Test-Path -LiteralPath "$catalog.properties")) {
    throw 'Use a new catalog for initialization'
  }
  $url = "jdbc:hsqldb:file:${catalog};shutdown=true"
  $init = @(
    '--spring.sql.init.mode=always'
    '--spring.sql.init.encoding=UTF-8'
    '--spring.sql.init.schema-locations=classpath:/db/shtdb.sql'
    "--spring.sql.init.data-locations=file:$repo/integrations/egovframe/editor/migration.sql,file:$repo/tests/fixtures/egovframe-seed.sql,file:$repo/tests/fixtures/egovframe-assignment-seed.sql"
  )
  if (!$Initialize) {
    $url += ';ifexists=true'
    $init = @('--spring.sql.init.mode=never')
  }
  Push-Location $dir
  try {
    java -jar $jar '--server.address=127.0.0.1' '--server.port=48184' `
      '--Globals.DbType=hsql' '--stempeed.recovery.file=true' '--stempeed.editor.enabled=true' `
      "--stempeed.recovery.generation=$Generation" `
      '--Globals.hsql.DriverClassName=org.hsqldb.jdbc.JDBCDriver' `
      "--Globals.hsql.Url=$url" '--Globals.hsql.UserName=sa' '--Globals.hsql.Password=' @init
  } finally {
    Pop-Location
  }
}

Register-RecoveryCatalog original 1
Start-RecoveryBackend original 1 -Initialize
```

별도 저장소 터미널에서 개발 브리지를 실행한다. 합성 관리자 계정 `admin`으로 로그인한다. 업무 배정표 1번을 `복구 기준 업무`, 예상 시간 `17`로 저장한다. 같은 계정의 게시글 90000011을 열어 제목 `복구 기준 업무`, 본문 `복구 기준 업무 본문`을 저장한다. 두 건 모두 저장 결과와 재조회에서 버전 `1000000000001`을 확인한다.

```powershell
$env:PORT = '48185'
$env:STEMPEED_EGOV_BACKEND = 'http://127.0.0.1:48184'
$env:STEMPEED_EGOV_AUTH = '1'
$env:STEMPEED_EGOV_EDITOR = '1'
npm run dev:egovframe
```

`http://127.0.0.1:48185/`에서 로그인한 뒤, 같은 출처의 브라우저 콘솔에서 아래 명령으로 API 응답도 확인할 수 있다. 표에 표시된 1번 값과 버전이 일치해야 한다.

```javascript
const headers = { 'X-Stempeed-Request': '1' };
const session = await fetch('/api/egov/auth/session', { headers }).then(r => r.json());
headers['X-Stempeed-CSRF'] = session.csrf;
const assignments = '/api/egov/auth/assignments';
const article = '/api/egov/auth/articles/BBSMSTR_AAAAAAAAAAAA/90000011';
const read = path => fetch(path, { headers }).then(r => r.json());
console.table((await read(assignments)).rows);
console.log(await read(article));
```

개발 브리지를 종료하고 열려 있던 편집 화면을 닫는다. 백엔드 터미널에서 Ctrl+C로 정상 종료하고 JVM이 멈출 때까지 기다린다. 아래에서 `modified=no`를 확인한 뒤에만 아카이브를 만든다. 파일 DB의 마지막 JDBC 연결이 닫힐 때 `shutdown=true`가 정상 종료를 수행한다. [HyperSQL 파일 DB 종료](https://hsqldb.org/doc/guide/running-chapt.html), [오프라인 백업·복원 도구](https://hsqldb.org/doc/guide/management-chapt.html)

```powershell
if (!(Select-String -LiteralPath "$dir/original/assignments.properties" -Pattern '^modified=no$' -Quiet)) {
  throw 'The original catalog did not shut down cleanly'
}
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --save $archive "$dir/original/assignments"
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --list $archive
$fingerprint = (Get-FileHash -Algorithm SHA256 $archive).Hash
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --extract $archive "$dir/divergent"
Register-RecoveryCatalog divergent 2
Start-RecoveryBackend divergent 2
```

## 사본 변경과 복원 확인

1. 브리지를 다시 기동한 뒤 로그인한다. 사본의 배정과 게시글에 백업 시점 값과 버전 `2000000000001`이 표시된다. 1번 배정을 `복구 사본 변경`, 43시간으로 저장하고, 게시글 제목·본문을 같은 이름으로 바꾼다. 둘 다 버전 `2000000000002`여야 한다.
2. 편집 화면을 닫고 개발 브리지와 백엔드를 정상 종료한다. 같은 아카이브를 새 `restored` 디렉터리에 푼 뒤 미사용 세대로 기동한다.

```powershell
if ((Get-FileHash -Algorithm SHA256 $archive).Hash -ne $fingerprint) {
  throw 'Backup archive changed'
}
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --extract $archive "$dir/restored"
Register-RecoveryCatalog restored 3
Start-RecoveryBackend restored 3
```

3. 브리지를 다시 기동하고 로그인한다. 새 편집 화면에서 백업 시점의 배정과 게시글 내용, 버전 `3000000000001`을 확인한다. 1번 배정과 게시글을 새로 편집하고 저장하면 `3000000000002`가 된다. 이제 이전 사본과 현재 카탈로그의 행 카운터 끝자리 `2`가 같다. 아래에서 이전 사본의 전체 버전을 사용한 두 저장 요청이 모두 HTTP 412로 거절되고 새 저장값이 유지되는지 확인한다. 위 콘솔 코드를 먼저 실행해 현재 세션의 CSRF 값을 받는다.

```javascript
const old = '2000000000002';
const staleAssignment = await fetch(assignments, {
  method: 'PATCH',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ changes: [{ id: 1, taskName: '복구 사본 변경', estimatedHours: 43, version: old }] }),
});
const staleArticle = await fetch(article, {
  method: 'PATCH',
  headers: { ...headers, 'Content-Type': 'application/json', 'If-Match': '"' + old + '"' },
  body: JSON.stringify({ title: '복구 사본 변경', body: '복구 사본 변경 본문' }),
});
console.log(staleAssignment.status, staleArticle.status);
console.table((await read(assignments)).rows);
console.log(await read(article));
```

4. 백엔드와 개발 브리지를 정상 종료한다. 복원에 쓴 백업 파일과 카탈로그 세대 기록은 사본과 별도로 보관한다.

## 검증 결과

2026-12-04 Windows 11, Microsoft OpenJDK 17.0.21.1, Maven 3.9.11, Node.js 26.13.0, HSQLDB 2.7.4에서 로컬 Maven 캐시로 패키징해 18개 검사를 통과했다. 통합 검증에서는 루프백 JVM을 정상 종료해 파일 DB를 백업하고, 기존 인증 클라이언트와 개발 브리지를 거쳐 합성 관리자 계정으로 배정과 게시글을 조회하고 저장했다.

| 검증한 시점 | 1번 업무명과 게시글 제목 | 예상 시간 | API 버전 |
| --- | --- | ---: | ---: |
| 백업 직전 원본 | 복구 기준 업무 | 17 | 1000000000001 |
| 별도로 수정한 사본 | 별도 사본에서 저장한 업무 | 43 | 2000000000002 |
| 새 디렉터리에 복원한 직후 | 복구 기준 업무 | 17 | 3000000000001 |
| 복원한 뒤 새로 저장 | 복원 뒤 새 업무 계획 | 31 | 3000000000002 |

복원한 행의 내부 카운터가 이전과 같은 `2`에 도달한 뒤에도 사본의 `2000000000002`와 구형 API의 `2`를 전제로 한 저장을 두 화면에서 HTTP 412로 거절했다. 새 배정과 게시글 값은 유지됐다. 같은 세대로 재기동하자 응답 버전이 유지됐고, 세대 없이 연 복원본은 기동을 중단했다. 이전 빌드가 백업한 파일 카탈로그도 초기화 SQL을 끈 상태에서 세대 4를 부여해 17시간과 버전 `4000000000001`로 읽었다. 정상 종료한 카탈로그의 `modified=no`와 복원 전후에 일치하는 아카이브 SHA-256도 확인했다.
