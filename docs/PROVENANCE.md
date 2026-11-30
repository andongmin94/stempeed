# 외부 코드·라이선스 출처

초기 런타임 구현은 이 저장소를 위해 작성했으며 Effect UI, Vercel UI SDK, Nexacro 구현 코드를 복사하지 않았다.
참고 후보를 라이선스 검증 완료나 소스 감사 완료로 오해하지 않는다.

| 대상 | 현재 취급 |
|---|---|
| Effect UI | 아키텍처 연구 후보. 의존·포크·이식 없음 |
| Vercel UI SDK | UI 동작·접근성 연구 후보. 의존·포크·이식 없음 |
| Nexacro | 공개 규격과 허가된 환경의 동작을 통해 호환성 연구 예정. 상용 소스 금지 |
| TypeScript 5.8.3 | 개발 전용 컴파일러 및 정책 검사 AST 파서. npm 잠금 파일로 고정 |
| Apache-2.0 전문 | 표준 라이선스 문서. `LICENSE`에 수록 |

코드를 이식할 때에는 원 저장소·파일·커밋·라이선스·원 저작권·수정 범위·적용 위치를 기록한다.
함수 이름만 바꾸거나 AI로 재작성했다는 이유로 출처·라이선스 의무가 사라졌다고 판단하지 않는다.
외부 기능의 아이디어 참고와 실제 코드 차용은 구분하되 애매하면 보수적으로 기록·검토한다.

공식 출처: https://www.apache.org/licenses/LICENSE-2.0
TypeScript 고정 버전 메타데이터: https://registry.npmjs.org/typescript/5.8.3
연구 후보: https://github.com/Effect-TS/ui · https://github.com/vercel-labs/ui

## 2026-11-30 eGovFrame API 계약 조사

공식 `eGovFramework/egovframe-template-simple-backend`의
`8194e04822d439e204f0a21f2d2840c7ec0ec807`에서 controller/DTO/ResponseCode/pom을 읽어
목록 API 계약을 확인했다. 조사 파일은 `integrations/egovframe/reference.json`에 열거했다.
TypeScript 어댑터·프록시·검사는 새로 구현했으며 공식 Java/React 구현 소스를 이식하지 않았다.
CI에서 공식 저장소를 별도 디렉터리에 checkout하여 빌드/검증한다. 해당 체크아웃의 LICENSE/고지는 그대로 둔다.
fixture는 직접 만든 가상 응답이며 실제 서버 캡처로 주장하지 않는다. 기관의 개인정보·계정·내부 주소는 포함하지 않는다.
