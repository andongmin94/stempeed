# Linux 폐쇄망 설치·업데이트·복귀

이 키트는 특정 Git 커밋의 Stempeed 소스, 운영자가 준비한 **대상 Linux용 Node 배포본 전체(라이선스 포함)**, 잠금 파일에 맞춰 새로 채운 npm 캐시를 담는다. 설치 대상에는 Bash, GNU coreutils/tar, gzip, flock, Python 3가 필요하다. Python은 설치 시 실행하는 XFDL 변환 회귀 검사에서 사용한다. Nexacro SDK, 기관 인증 서버, DB와 그 데이터는 별도로 관리한다.

## 외부망에서 준비

저장소 루트에서 대상 CPU·OS에 맞는 검토된 Node 22 이상 배포 디렉터리와 새 출력 경로를 지정한다. 키트를 만든 Git의 도구 버전과 애플리케이션 버전은 각각 `DEPLOY_COMMIT`, `COMMIT`에 기록된다. 출력한 SHA-256은 운영자가 승인한 별도 경로로 반입한다. 키트 안의 설치 스크립트를 처음 사용할 때는 **실행 전에** 아래와 같이 확인한다.

```bash
bash tools/offline/prepare.sh HEAD /opt/node-v24.21.0 /transfer/stempeed-kit
cd /transfer/stempeed-kit
printf '%s  SHA256SUMS\n' "$APPROVED_MANIFEST_SHA256" | sha256sum -c - && sha256sum -c SHA256SUMS
```

## 폐쇄망에서 설치

```bash
bash /transfer/stempeed-kit/deploy.sh install /transfer/stempeed-kit "$APPROVED_MANIFEST_SHA256" /srv/stempeed
cd /srv/stempeed/current/app
/srv/stempeed/current/node/bin/node scripts/serve.mjs
```

설치기는 전송 파일의 사본을 검증하고 빈 디렉터리에서 `npm ci --offline --ignore-scripts`와 `npm run check`를 실행한다. 모두 성공해야 `current` 링크를 교체한다. 위 명령은 Workbench를 실행한다. 게시판·배정표는 별도 Java 백엔드를 먼저 기동하고 해당 환경 변수를 설정한 뒤 같은 Node로 `scripts/serve-egovframe.mjs`를 실행한다. [eGovFrame 서버 실행 방법](../../integrations/egovframe/README.md)

별도 서비스 계정으로 실행할 때는 해당 계정을 기존 운영 그룹에 넣는다. 아래에서 설치 계정은 `root`, 실행 계정의 그룹은 `stempeed-runtime`이다. 설치기는 새 설치 경로와 `releases`, 새로 만드는 상위 디렉터리에 마지막 인자의 그룹을 지정한다. 검증한 릴리스에 그룹의 읽기·실행 권한을 부여한다. 기존 경로의 소유권과 권한을 보존하므로 운영자가 기존 상위 경로의 통과 권한을 확인한다. 서비스 계정의 쓰기 데이터와 감사 파일은 별도 위치에 둔다.

```bash
bash /transfer/stempeed-kit/deploy.sh install /transfer/stempeed-kit "$APPROVED_MANIFEST_SHA256" /srv/stempeed stempeed-runtime
```

같은 그룹을 업데이트에도 지정한다. 기존 릴리스가 설치 계정 전용이었다면 동일한 검증 키트를 그룹 인자와 함께 다시 설치해 실행 권한을 부여할 수 있다. 복귀할 릴리스도 미리 실행 계정에서 확인한다.

## 업데이트·복구

업데이트 전 현재 릴리스 ID를 기록하고 DB를 백업한다. 한 커밋의 첫 설치는 커밋 ID를 사용한다. 같은 커밋으로 Node나 캐시를 다시 묶어 매니페스트가 달라지면 설치기가 `커밋-매니페스트해시`를 새 ID로 부여한다. 같은 키트를 다시 설치하면 기존 릴리스를 선택한다.

```bash
PREVIOUS_RELEASE=$(basename "$(readlink /srv/stempeed/current)")
```

새 키트를 설치한 뒤 프로세스를 정상 종료하고 새 `current`에서 기동해 조회·로그인·저장을 확인한다. 복귀할 때는 기록한 ID를 선택하고 프로세스를 다시 기동한다.

```bash
bash /transfer/stempeed-kit/deploy.sh activate /srv/stempeed "$PREVIOUS_RELEASE"
```

앱 복귀는 애플리케이션 소스와 Node 버전에 적용된다. 스키마와 업무 데이터의 복구 시점은 DB 백업에서 선택한다. 설치 루트가 유실되면 보관한 키트와 승인된 해시로 빈 설치 경로에 다시 설치한다. 로컬 예제는 재기동 시 세션과 미사용 도구 승인을 폐기한다. [백업·별도 카탈로그 복원 절차](../../integrations/egovframe/RECOVERY.md)

## 버전과 운영 책임

현재 지원 확인 단위는 Git 커밋, Node 배포본 버전·플랫폼, eGovFrame 고정 커밋, DB 종류, Nexacro SDK/실행 엔진의 조합이다. 변경을 반입할 때 운영 담당자는 두 운영체제의 CI 결과와 실제 사용 업무의 조회·저장·복구 결과를 함께 기록한다. 유지보수 담당자는 접수한 보안 문제의 영향 커밋, 수정본과 회귀 검사, 이전 버전 복귀 가능 여부를 배포 기록에 남긴다. 기관 시험 계정, IdP 등록, DB 백업 권한과 운영 담당자 지정은 기관이 준비한다. [취약점 접수와 지원 상태](../../SECURITY.md)
