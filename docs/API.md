# API 계약 · pre-alpha

현재 API는 안정판이 아니다. 변경은 테스트·ADR·인계에 남긴다.

## Dataset<T>

`T`의 각 값은 `string | number | boolean | null`이다. 배열·객체·Date·undefined·비유한 숫자는 거부한다.
금액 정밀도, 날짜 및 서버 데이터 스키마는 후속 설계 대상이다. 제네릭은 런타임 서버 스키마가 아니다.
행은 평범한 객체 또는 null-prototype 객체의 열거 가능한 자체 데이터 프로퍼티여야 한다.
접근자·심벌·프로토타입 관련 예약 키는 허용하지 않는다.

```ts
import { Dataset } from '@stempeed/data';
interface Member { code: string; name: string; }
const members = new Dataset<Member>([{ code: 'DEMO-1', name: '예시' }]);
const id = members.rows[0]!.id;
members.update(id, { name: '수정' });
const delta = members.getChanges();
members.rejectChanges();
```

위 패키지 이름은 이 모노레포의 로컬 워크스페이스 이름이다. npm 공개 배포는 하지 않았다.

| API | 계약 |
|---|---|
| `rows`, `get(id)` | 불변 행 `{id, values, state}`. 알 수 없는 ID는 RangeError |
| `size`, `dirty`, `revision` | 현재 행 수, 원본과 차이 유무, 변경 통지 회차 |
| `insert(values)` | 추가 후 ID 반환. 삽입 행을 편집해도 inserted |
| `update(id, patch)` | 기존 열만 수정. 같은 값이면 변경·통지 없음 |
| `remove(id)` | 원본이 있으면 삭제 버퍼에 원본 보존. 신규 행 삭제는 변경분 상쇄 |
| `getChanges()` | inserted/updated/deleted. updated와 deleted에는 최초 원본 포함 |
| `acceptChanges()` | 현재 메모리를 새 기준으로 삼음. 서버 저장 아님 |
| `rejectChanges()` | 마지막 기준의 값·ID·행 순서 복구. ID 카운터는 되감지 않음 |
| `replace(rows, options?)` | 전체 검증 후 교체. dirty이면 `discardChanges: true`가 있어야 진행 |
| `subscribe(fn)` | 초기 호출 없이 동기 통지. 반환된 함수로 해제 |

ID는 Dataset 인스턴스 내에서만 유일한 불투명 식별자이며 DB 기본키가 아니다.
교체 후 새 ID를 부여한다. 다른 Dataset와 ID를 비교하거나 `r1` 같은 표기를 업무 로직에 의존시키지 않는다.
원본으로 값을 되돌리면 clean이 된다. 삭제 내역은 편집 직전 값이 아니라 기준 원본을 가진다.
반환 배열·행·값·변경분은 수정할 수 없다. 스냅샷 객체의 참조 동일성은 보장하지 않는다.

### 오류와 경계

검증 오류는 변경 전 발생한다. 구독자 오류인 `DatasetNotificationError`는 반대로 변경 후 발생하며
`committed === true`이다. 다른 구독자에게는 계속 통지하고, 같은 Dataset의 통지 중 쓰기는 거부한다.
구독 중 새로 등록한 구독자는 다음 변경부터 호출한다. 해제한 구독자는 이후 호출하지 않는다.

현재 정렬·필터·다중 작업 원자적 트랜잭션·Undo/Redo·서버 저장·충돌 해결·열 스키마 검증은 없다.
특히 비동기 저장 응답 뒤 무조건 `acceptChanges()`를 호출하면 저장 중 추가 편집을 잃을 수 있다.
요청 스냅샷·revision·부분 승인 계약을 설계하기 전 네트워크 저장에 사용하지 않는다.
조회와 변경분 계산은 O(n) 순회가 포함된다. 대용량 성능을 인증한 구현이 아니다.

## Scope

`new Scope()`, `add(cleanup)`, `dispose()`, `disposed`.
`add`의 반환 함수는 해당 리소스를 한 번 해제하고 등록에서 제거한다.
전체 dispose는 역순·한 번만 실행한다. 실패한 정리 함수가 있어도 나머지를 실행하고 AggregateError를 던진다.
종료 후 등록되는 리소스는 즉시 정리한다. 비동기 정리는 현재 지원하지 않는다.
