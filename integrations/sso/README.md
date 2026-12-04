# Nexacro SSO와 선택적 업무 도구

## 로그인

현재 어댑터는 OAuth 2.0 authorization code, PKCE S256, 응답의 발급자 식별자 `iss`를 사용하는 **단일 게이트웨이**를 지원한다. 게이트웨이는 등록한 클라이언트에 고정 eGovFrame 백엔드의 `/auth/me`와 보호 API가 검증할 수 있는 bearer access token을 발급해야 한다. 기관 IdP가 다른 audience의 토큰만 발급하면 기관 측 게이트웨이에서 토큰 교환과 계정·권한 매핑이 필요하다. [PKCE](https://www.rfc-editor.org/rfc/rfc7636) · [응답 발급자 확인](https://www.rfc-editor.org/rfc/rfc9207)

편집 예제 실행 환경에 다음 값을 추가한다. 같은 게이트웨이 출처의 HTTPS 주소를 사용하며 합성 시험에서는 명시한 루프백 HTTP 포트도 허용한다. 콜백은 `http://127.0.0.1:<개발 서버 포트>/sso/return` 전체를 등록한다.

| 설정 | 값 |
|---|---|
| `STEMPEED_SSO_ISSUER` | 인증 응답의 `iss`와 정확히 일치하는 발급자 |
| `STEMPEED_SSO_AUTHORIZE`, `STEMPEED_SSO_TOKEN` | 게이트웨이의 인가·토큰 엔드포인트 |
| `STEMPEED_SSO_CLIENT_ID` | 등록한 public client ID |

Nexacro 합성 폼에서 **기관 SSO 로그인 (새 탭)** → **인증 서버로 이동**을 선택한다. 인증이 끝나면 원래 폼에서 **세션 확인**을 누르고 업무 배정표를 연다. 기존 메모와 열린 폼은 그대로 사용할 수 있다. 게이트웨이에서 받은 일회용 코드는 서버가 보관한 검증값으로 교환하고, Java 백엔드가 돌려준 사용자만 세션에 넣는다. 호스트의 로그아웃은 이 앱의 세션을 폐기한다. 기관 전체에서의 통합 로그아웃은 별도 계약이 필요하다.

인증 서버에서 취소했거나 다른 탭이 먼저 로그인하면 콜백 화면이 이번 인증의 결과와 현재 로그인 계정을 구분해 표시한다.

## MCP로 업무 집계 조회

편집을 켠 서버에서 `STEMPEED_ASSISTANT_AUDIT`를 운영자만 관리하는 로컬 감사 파일 경로로 설정한다. 디렉터리는 미리 생성한다. 파일을 기록할 수 없으면 도구가 집계를 제공하지 않는다. 문서화한 stdio 규격은 2025-11-25다. [MCP stdio](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) · [MCP 도구](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)

```json
{
  "mcpServers": {
    "stempeed": {
      "command": "node",
      "args": ["/absolute/path/to/stempeed/integrations/assistant/stdio.mjs"],
      "env": { "STEMPEED_ASSISTANT_ORIGIN": "http://127.0.0.1:4174" }
    }
  }
}
```

`request_assignment_summary`가 표시하는 코드를 로그인한 사용자가 **도구의 배정표 조회 승인**에서 확인한다. **1회 조회 승인** 후 `read_approved_summary`를 호출하면 Java가 현재 계정에 허용한 배정 건수와 예상 시간 합계만 반환한다. 승인 수명은 최대 90초다. 사용·로그아웃·세션 만료 후에는 재승인이 필요하다. 게이트웨이와 도구는 각자 선택해 켤 수 있다. 외부 모델 연결은 도구를 등록한 MCP 클라이언트가 관리한다.

감사 파일에는 시각·계정 ID·도구·요청 식별자·승인/실행 결과가 기록된다. 운영자가 파일 접근권한, 보존기간과 회전을 관리한다. 코드나 업무 원문은 기록 대상에서 제외했다. 로그아웃과 자연 만료 뒤 사용되지 않은 승인은 결과 제공 기록을 남기지 않는다.

한 세션에서는 한 번에 한 건의 도구 조회를 승인한다. 추가 승인은 앞선 조회가 실행되거나 만료된 뒤 진행할 수 있다.
같은 MCP 프로세스에서 조회 요청을 다시 열면 아직 완료하지 않은 요청의 코드를 표시한다. 집계를 읽은 뒤의 새 요청은 새 코드로 승인한다.

## 기관 인수 시험

기관 소유 시험 IdP와 eGovFrame 시험 사용자로 콜백 등록, 권한 매핑, 계정 전환과 로그아웃 범위를 확인한다. 실제 업무 XFDL을 기관망 안에서 비교하고, 복구한 DB에 동일 권한으로 로그인해 행 값·버전을 대조한다. 저장소의 검증은 합성 발급자와 원본 라이선스의 SDK로 생성한 시험용 WRE를 사용한다. [오프라인 설치·복귀](../../tools/offline/README.md)
