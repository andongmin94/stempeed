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

## E1 eGovFrame 프로토콜 참조
공식 simple-backend의 경로/응답 DTO/코드를 참조해 독립 TypeScript 어댑터를 구현했다.
Java 원문은 이식하지 않았다. 소스 커밋과 파일 blob은 integrations/egovframe-simple/upstream.json에 있다.
CI의 .upstream은 격리된 검증 입력이며 Stempeed 배포 소스에 포함하지 않는다.
