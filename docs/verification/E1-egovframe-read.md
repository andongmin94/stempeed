# E1 공개 게시판 조회 검증

기준: 2026-11-30 후속 연동 변경. 공식 기준 커밋은 integrations/egovframe-simple/upstream.json에 고정한다.
이 기록은 전체 eGovFrame 호환성이나 로그인·저장 성공 보고서가 아니다.

## 로컬 증거

기존 b3817c0 소스는 GitHub CI artifact에서 복원했다. archive SHA-256:
`d26d06675c5d69c823e2cd76505fd399a543fe6917ec0667f0ab671b555b61c5`.
artifact의 merge commit과 branch commit은 다르지만 tree SHA는 `bf27f38e55e4e412b63b7a71afa25b80dfe9b874`로 일치함을 확인했다.

- 환경: Linux, Node 22.16.0, npm 10.9.2, 사전 설치 TypeScript 5.8.3.
- 변경 전 `npm run clean && npm run check`: 119/119 통과.
- 변경 후 `npm run clean && npm run check`: 148/148 통과(기존 119 유지, 연동 29 추가).
- fixture 계약: HTTP 성공/실패, resultCode 오류, 페이지·행 검증, 대용량 응답 거부, 취소/시간 초과,
  오래된 응답, 로컬 편집 보호, subscriber 오류, 허용 경로/Origin/Host/헤더/redirect, 모듈 URL 확인.
- 최초 Host 거부 테스트는 Node fetch가 Host 값을 재작성하므로 잘못된 검증이었다. node:http로 실제 Host를 전송하도록 고쳐 거부 응답을 확인했다. 서버 검사를 약화하지 않았다.
- npm ci --offline은 TypeScript tarball 캐시 부재로 실패. 사전 설치된 정확한 버전으로 로컬 검사했으며 npm 온라인 설치 성공으로 표현하지 않는다.
- 이번 환경은 Playwright 브라우저 실행 파일이 없어 새 화면의 실제 URL/DOM 검사는 실행하지 못했다. 이전 세션의 DOM 27개 통과를 새 화면 증거로 재사용하지 않는다.

## 별도 원격 증거

일반 CI: 해당 변경 SHA의 Ubuntu/Windows 결과를 확인한다.
`eGovFrame integration`: 고정한 공식 Java 소스 빌드/기동 → Node 실제 HTTP 조회와 프록시 비교.
워크플로 정의만으로 성공이라고 기록하지 않는다. 실제 실행 URL/결론은 PR 검증 댓글에 남긴다.

## 완료하지 않은 것

브라우저의 실제 URL·CSP·화면 조작, Windows 실물 한글 입력기, 스크린리더,
로그인/세션/CSRF/권한, 편집·저장·응답 병합, Nexacro 임베딩/원복, KRDS 대응, 대용량 Grid, 오프라인 설치·상용 품질.
Node 실제 Java 연동 통과도 브라우저 E2E나 인증된 저장의 성공을 뜻하지 않는다.
