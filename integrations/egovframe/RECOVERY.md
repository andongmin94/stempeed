# 합성 배정표 HSQL 백업과 복원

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

function Start-RecoveryBackend([string]$Copy, [switch]$Initialize) {
  $catalog = "$dir/$Copy/assignments"
  $url = "jdbc:hsqldb:file:${catalog};shutdown=true"
  $init = @(
    '--spring.sql.init.mode=always'
    '--spring.sql.init.encoding=UTF-8'
    '--spring.sql.init.schema-locations=classpath:/db/shtdb.sql'
    "--spring.sql.init.data-locations=file:$repo/integrations/egovframe/editor/migration.sql,file:$repo/tests/fixtures/egovframe-assignment-seed.sql"
  )
  if (!$Initialize) {
    $url += ';ifexists=true'
    $init = @('--spring.sql.init.mode=never')
  }
  Push-Location $dir
  try {
    java -jar $jar '--server.address=127.0.0.1' '--server.port=48184' `
      '--Globals.DbType=hsql' '--stempeed.recovery.file=true' '--stempeed.editor.enabled=true' `
      '--Globals.hsql.DriverClassName=org.hsqldb.jdbc.JDBCDriver' `
      "--Globals.hsql.Url=$url" '--Globals.hsql.UserName=sa' '--Globals.hsql.Password=' @init
  } finally {
    Pop-Location
  }
}

Start-RecoveryBackend original -Initialize
```

별도 저장소 터미널에서 개발 브리지를 실행한다. 합성 일반 계정으로 접속하고 **업무 배정표 열기**를 선택한다. 1번 업무명을 `복구 기준 업무`, 예상 시간을 `17`로 변경하고 저장·재조회해 버전 `1`을 확인한다. 제품의 배정표에는 선택한 행의 버전이 표시된다.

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
const read = () => fetch('/api/egov/auth/assignments', { headers }).then(r => r.json());
console.table((await read()).rows);
```

백엔드 터미널에서 Ctrl+C로 정상 종료하고 JVM이 멈출 때까지 기다린다. 아래에서 `modified=no`를 확인한 뒤에만 아카이브를 만든다. 파일 DB의 마지막 JDBC 연결이 닫힐 때 `shutdown=true`가 정상 종료를 수행한다. [HyperSQL 파일 DB 종료](https://hsqldb.org/doc/guide/running-chapt.html), [오프라인 백업·복원 도구](https://hsqldb.org/doc/guide/management-chapt.html)

```powershell
if (!(Select-String -LiteralPath "$dir/original/assignments.properties" -Pattern '^modified=no$' -Quiet)) {
  throw 'The original catalog did not shut down cleanly'
}
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --save $archive "$dir/original/assignments"
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --list $archive
$fingerprint = (Get-FileHash -Algorithm SHA256 $archive).Hash
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --extract $archive "$dir/divergent"
Start-RecoveryBackend divergent
```

## 사본 변경과 복원 확인

1. 로그인하고 사본에서 1번 업무가 `복구 기준 업무`, 17시간, 버전 `1`인지 확인한다. 1번을 `복구 사본 변경`, 43시간으로 저장하고 버전 `2`를 확인한 뒤 백엔드를 정상 종료한다.
2. 같은 아카이브를 새 `restored` 디렉터리에 푼다. 덮어쓰기가 필요한 파일은 없다.

```powershell
if ((Get-FileHash -Algorithm SHA256 $archive).Hash -ne $fingerprint) {
  throw 'Backup archive changed'
}
java -cp $hsql org.hsqldb.lib.tar.DbBackupMain --extract $archive "$dir/restored"
Start-RecoveryBackend restored
```

3. 로그인 후 원본 백업 시점의 업무명, 17시간, 버전 `1`을 확인한다. 2번의 업무명·예상 시간·버전도 처음과 같아야 한다. 로그인할 때마다 위 콘솔 코드를 다시 실행하여 현재 세션의 CSRF 값을 받는다. 격리된 복원 사본에 버전 `2`를 전제로 PATCH를 보내면 HTTP `412`가 반환되고 복원한 조회값이 유지된다.

```javascript
const stale = await fetch('/api/egov/auth/assignments', {
  method: 'PATCH',
  headers: { ...headers, 'Content-Type': 'application/json' },
  body: JSON.stringify({ changes: [{ id: 1, taskName: '복구 사본 변경', estimatedHours: 43, version: '2' }] }),
});
console.log(stale.status);
console.table((await read()).rows);
```

4. 백엔드와 개발 브리지를 정상 종료한다. 복원에 쓴 백업 파일은 사본과 별도로 보관한다.

## 검증 결과

2026-12-03 Windows 11, Microsoft OpenJDK 17.0.21.1, Maven 3.9.11, Node.js 26.13.0, HSQLDB 2.7.4에서 로컬 Maven 캐시로 패키징했다. 편집·배정표 검사와 파일 모드 설정 검사 14개가 통과했다. 테스트 자동화는 명시적으로 켠 루프백 Spring Boot 종료 엔드포인트를 샘플 관리자 계정으로 호출하고 세 JVM의 종료 코드 `0`과 닫힌 카탈로그의 `modified=no`를 확인했다. 배정표 조회·저장은 기존 인증 클라이언트와 개발 브리지를 거쳐 합성 일반 계정으로 실행했다.

| 검증한 카탈로그 | 1번 업무명 | 예상 시간 | 버전 |
| --- | --- | ---: | ---: |
| 백업 직전 원본 | 복구 기준 업무 | 17 | 1 |
| 별도로 수정한 사본 | 복구 사본 변경 | 43 | 2 |
| 새 디렉터리에 복원한 백업 | 복구 기준 업무 | 17 | 1 |

세 실행에서 2번 배정은 공통으로 유지됐으며 복원 뒤 버전 `2`를 보낸 조건부 저장은 HTTP `412`였다. 복원 전후 아카이브 SHA-256이 일치했다. 검증 범위는 합성 HSQL 카탈로그의 정상 종료 후 복사본 복원과 배정표 조회·저장까지다.
