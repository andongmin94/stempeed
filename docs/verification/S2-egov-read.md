# S2-read 검증 기록 · 2026-11-30

## 범위

공식 simple-backend 소스 `8194e04822d439e204f0a21f2d2840c7ec0ec807`의 익명 목록/검색/페이지.
이번 단위는 전체 로그인/수정/저장이나 Nexacro 연동 실증이 아니다.

## 로컬 실행

- 기준 소스: CI run 46327255769의 verified-source 아티팩트.
- 다운로드 ZIP SHA256: `d26d06675c5d69c823e2cd76505fd399a543fe6917ec0667f0ab671b555b61c5`.
- 원본 아티팩트는 PR merge commit `70404bb171da80af2cb337d2abdde9a0601927bf`,
  tree `bf27f38e55e4e412b63b7a71afa25b80dfe9b874`. 추출 후 git write-tree 일치.
- Linux / Node 22.16.0 / npm 10.9.2 / 사전 설치 TypeScript 5.8.3.
- 원본 `npm run check`: 119/119 통과.
- 후속 `npm run check`: 171/171 통과. 외부 런타임 의존성/잠금 파일 변화 없음.
- 외부 GitHub DNS 접근이 불가하여 git clone은 실패했고 connector의 검증된 ZIP으로 소스를 읽었다.
  정확한 사전 설치 컴파일러를 사용했으며 로컬 새 npm 다운로드 설치를 성공했다고 주장하지 않는다.

계약/경쟁/취소 검사 39개, 제한된 프록시/실제 로컬 HTTP 체인 검사 13개를 추가했다.
프록시의 실제 HTTP 체인 검사는 **직접 만든 fixture 서버**이며 eGovFrame Java 서버가 아니다.

## 브라우저와 원격 실증

- 저장된 suite: Workbench 27개, eGov 모의 DOM 8개, 실제 backend DOM 경로 1개.
- 로컬 root Chrome 실행은 sandbox 제한으로 실패, 비root CLI 실행은 도구 시간제한 내 완료되지 않았다.
- sandbox 또는 관리 정책을 비활성화하지 않았다. 해당 로컬 시도를 실제 URL 통과로 기록하지 않는다.
- CI `Browser HTTP regression`: provisioned Chrome으로 실제 HTTP URL suite 실행.
- CI `Pinned eGovFrame read integration`: 고정 Java 서버 소스를 빌드하고 JDK17/HSQL 시드로 직접 기동,
  목록/제목 검색 Node smoke 및 실제 backend→proxy→Dataset→DOM 검사를 실행.
- **위 CI 정의의 성공 여부는 해당 후속 커밋의 Checks/검증 댓글에서 확인한다.** 실행 전 통과라고 간주하지 않는다.

실물 Windows IME, 스크린리더/접근성 감사, 로그인/세션/CSRF, 쓰기·후속 편집 보존,
Nexacro 실제 호스트, 타 버전 서버, 대용량/오프라인 배포는 미검증이다.
