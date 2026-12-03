# 외부 코드·라이선스 출처

초기 런타임 구현은 이 저장소를 위해 작성했으며 Effect UI, Vercel UI SDK, Nexacro 구현 코드를 복사하지 않았다.
참고 후보를 라이선스 검증 완료나 소스 감사 완료로 오해하지 않는다.

| 대상 | 현재 취급 |
|---|---|
| Effect UI | 아키텍처 연구 후보. 의존·포크·이식 없음 |
| Vercel UI SDK | UI 동작·접근성 연구 후보. 의존·포크·이식 없음 |
| Nexacro | 직접 작성한 합성 폼·프로젝트 설정·스타일을 로컬 Studio/SDK 24.0.0.600으로 생성·검증. SDK와 생성물은 로컬에 둔다. [사용한 공개 규격과 도구](../integrations/nexacro24/README.md) |
| TypeScript 5.8.3 | 개발 전용 컴파일러 및 정책 검사 AST 파서. npm 잠금 파일로 고정 |
| Apache-2.0 전문 | 표준 라이선스 문서. `LICENSE`에 수록 |

코드를 이식할 때에는 원 저장소·파일·커밋·라이선스·원 저작권·수정 범위·적용 위치를 기록한다.
함수 이름만 바꾸거나 AI로 재작성했다는 이유로 출처·라이선스 의무가 사라졌다고 판단하지 않는다.
외부 기능의 아이디어 참고와 실제 코드 차용은 구분하되 애매하면 보수적으로 기록·검토한다.

공식 출처: https://www.apache.org/licenses/LICENSE-2.0
TypeScript 고정 버전 메타데이터: https://registry.npmjs.org/typescript/5.8.3
연구 후보: https://github.com/Effect-TS/ui · https://github.com/vercel-labs/ui


## eGovFrame 공개 조회 규격 참고 (G1a)

공식 `eGovFramework/egovframe-template-simple-backend` revision
`8194e04822d439e204f0a21f2d2840c7ec0ec807`의 controller/DTO/ResponseCode/security/config/pom을 읽었다.
정확한 목록은 `integrations/egovframe/upstream.json`에 고정했다. Apache-2.0 upstream의 실제 Java 코드를
이식/복사한 것이 아니라 외부 HTTP 계약을 구현한 독자 TypeScript 어댑터다.
CI에서 upstream을 별도 checkout/실행하며 배포용 Stempeed runtime으로 포함하지 않는다.
합성 fixtures는 직접 만든 가상 게시물이다. 기관 데이터나 캡처한 사용자 응답이 아니다.

## G1b 인증/쓰기 계약 조사
고정 backend의 인증 Controller/Service/SecurityConfig/게시물 상세 DTO/SQL mapper를 읽었다.
1차 비밀번호 digest는 공개 HTTP 호환 규격을 Web Crypto로 구현했으며 별도의 암호 알고리즘을 만들지 않았다.
추가 확인: 공식 React `src/utils/passwordHash.js` Git blob cd6267a0f06e8f5955cd19ec58d128fb45e5107c.
Java/React 구현 코드를 이식하지 않았고 사용자 데이터/실제 응답을 fixture로 사용하지 않았다.
테스트의 admin/user 비밀번호는 고정 공식 README에 공개된 localhost 예제 자격증명이다. 기관 비밀값이 아니다.

## 게시글 편집용 Java 확장

`integrations/egovframe/editor`의 컨트롤러, SQL, HSQL 테스트는 Stempeed에서 작성했다.
앞서 명시한 공식 커밋의 Spring 인증 주체(`LoginVO`)와 `LETTNBBS` 열 정의를 참조한다.
`prepare.mjs`는 별도 빌드 디렉터리에 해당 커밋을 체크아웃한 내용과 원본 라이선스 파일을 풀고 확장 소스를 추가한다.
공식 샘플의 게시글 수정 SQL과 Stempeed 확장 API의 적용 범위는 [ADR-0006](decisions/0006-egovframe-auth-and-write-boundary.md)에 기록했다.

파일 HSQL 선택 빌드에서는 같은 Apache-2.0 프로젝트의 `EgovConfigAppDatasource.java`(Git blob `e04aff43ffc5fae9db60bd8c5e4894933bfe56b6`)를 생성 디렉터리에서 수정한다. 준비 도구가 수정 표시를 붙이고 upstream의 라이선스와 고지를 보존한다. 기본 메모리 빌드는 해당 파일을 원본 그대로 사용한다. [고정 파일](https://github.com/eGovFramework/egovframe-template-simple-backend/blob/8194e04822d439e204f0a21f2d2840c7ec0ec807/src/main/java/egovframework/com/config/EgovConfigAppDatasource.java)
