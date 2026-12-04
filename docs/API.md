# API 계약 · pre-alpha

현재 API는 안정판이 아니다. 변경은 테스트·ADR·인계에 남긴다.

## Dataset<T>

`T`의 각 값은 `string | number | boolean | null`이다. 배열·객체·Date·undefined·비유한 숫자는 거부한다.
제네릭만으로 런타임 서버 데이터를 검증하지 않는다. 선택적 열 스키마는 아래 `defineSchema` 계약을 따른다.
정밀 소수 금액·날짜 형식·업무 규칙 검증은 아직 지원하지 않는다.
행은 평범한 객체 또는 null-prototype 객체의 열거 가능한 자체 데이터 프로퍼티여야 한다.
같은 출처의 iframe에서 만든 일반 행도 Dataset과 스키마에서 사용할 수 있다.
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

Dataset의 공개 API 범위는 메모리 편집이다. 정렬·필터·다중 작업 원자적 트랜잭션·Undo/Redo·범용 서버 저장은 미구현이다.
비동기 저장 응답 뒤 무조건 `acceptChanges()`를 호출하면 저장 중 추가 편집을 잃을 수 있다.
eGovFrame 예제는 요청 스냅샷과 서버 버전으로 게시글 한 건을 확정한다. [예제의 저장 계약](decisions/0006-egovframe-auth-and-write-boundary.md)
조회와 변경분 계산은 O(n) 순회가 포함된다. 대용량 성능을 인증한 구현이 아니다.

## Scope

`new Scope()`, `add(cleanup)`, `dispose()`, `disposed`.
`add`의 반환 함수는 해당 리소스를 한 번 해제하고 등록에서 제거한다.
전체 dispose는 역순·한 번만 실행한다. 실패한 정리 함수가 있어도 나머지를 실행하고 AggregateError를 던진다.
종료 후 등록되는 리소스는 즉시 정리한다. 비동기 정리는 현재 지원하지 않는다.

## 선택적 열 스키마 · S1

```ts
import { Dataset, defineSchema } from '@stempeed/data';
import type { InferSchema } from '@stempeed/data';

const schema = defineSchema({
  name: { type: 'string', minLength: 1, maxLength: 80 },
  count: { type: 'number', integer: true, min: 0, default: 0 },
  active: { type: 'boolean', default: true },
  note: { type: 'string', nullable: true, default: null },
});
type Member = InferSchema<typeof schema>;
const members = new Dataset<Member>([], { schema });
const external: unknown = [{ name: '가상 구성원' }];
members.replace(schema.parseRows(external));
members.update(members.rows[0]!.id, schema.parsePatch({ active: false }));
```

`defineSchema(columns)`는 정의를 복사·검사한 `Schema<T>`를 반환한다.
`InferSchema<typeof schema>`로 행 타입을 얻는다. 기본값의 리터럴이 열 타입을 좁히지는 않는다.
`nullable`에 실행 중 결정되는 `boolean`을 전달하면 추론한 열 타입에는 `null`이 포함된다.
`Schema`는 공개 진입점에서 타입으로만 내보낸다. 생성에는 `defineSchema`를 사용한다.
기존 `new Dataset<T>(rows)`는 그대로 동작하며 자동으로 열 스키마를 추측하지 않는다.
두 번째 인수 `{ schema }`를 제공하면 생성·추가·수정·전체 교체 경계에서 같은 스키마를 적용한다.

| API/옵션 | 계약 |
|---|---|
| `schema.parse(input: unknown)` | 완전한 한 행을 검사하고 누락된 기본값을 채운 불변 스냅샷 반환 |
| `schema.parseRows(input: unknown)` | 배열의 모든 행을 검사한 후 불변 배열 반환. 하나라도 실패하면 반환하지 않음 |
| `schema.parsePatch(input: unknown)` | 들어온 열만 검사. 누락 열은 그대로 누락, 기본값 미적용 |
| `type` | `string`, `number`, `boolean`. 문자열 숫자 등을 자동 변환하지 않음 |
| `nullable: true` | 명시적 `null` 허용. 열 생략을 허용한다는 뜻은 아님 |
| `default` | 완전한 행에서 키가 없을 때만 적용. 명시적 `undefined`/잘못된 값에는 미적용 |
| `minLength`, `maxLength` | 문자열의 UTF-16 코드 단위 길이. trim/정규화/사용자 인식 문자 수 계산 안 함 |
| `min`, `max` | 유한 숫자에 대한 포함 경계 |
| `integer: true` | `Number.isSafeInteger`를 만족해야 함. 반올림·문자열 변환 안 함 |

기본값이 없는 열은 완전한 행에서 모두 필수다. 알 수 없는 열은 제거하지 않고 오류로 보고한다.
정의의 알 수 없는 옵션·모순된 경계·잘못된 기본값은 생성 시 `TypeError`다.
행·정의의 getter/setter, 비열거 프로퍼티, 심벌 키, 예약 키를 거부한다.
`parseRows`는 sparse 배열과 인덱스 접근자도 거부하고, 사용자가 바꾼 iterator를 호출하지 않는다.
이 검증기는 JSON 등 데이터용 입력을 위한 것이며 악의적 Proxy나 실행 중인 JS를 격리하는 샌드박스가 아니다.

### 스키마 오류와 원자성

`DatasetValidationError extends TypeError`는 `committed === false`이며 불변 `issues` 배열을 가진다.
각 항목에는 `code`, 해당되는 경우 `column`, 배열 파싱에서는 0부터 시작하는 `rowIndex`가 있다.
오류 메시지와 issues에 원본 셀 값은 넣지 않는다. 열 이름은 경로 정보로 남으므로 개인정보용 값으로 쓰지 않는다.

코드는 `expected_array`, `invalid_record`, `invalid_property`, `unknown_column`, `missing_column`,
`null_not_allowed`, `invalid_type`, `not_finite`, `not_safe_integer`, `out_of_range`, `invalid_length`다.
알 수 없는 행 ID의 `RangeError`, dirty 교체 보호 오류, 잘못된 Dataset 배열 인수의 기존 `TypeError`는 유지한다.

검증 실패한 `insert`/`update`/`replace`는 행·원본·삭제 내역·ID 카운터·revision을 바꾸거나 구독자를 호출하지 않는다.
`discardChanges: true`여도 새 행 검증이 실패하면 이전 변경분을 버리지 않는다.
검증에 성공한 변경 뒤 구독자가 실패하는 `DatasetNotificationError.committed === true`와 구분한다.
이는 단일 메서드의 원자성이지 여러 메서드 호출을 묶는 트랜잭션은 아니다.

금액 소수 연산·자동 날짜 파싱·enum·열 간 규칙·고유 키·비동기 사용자 validator는 범위 밖이다.
금액을 정수 최소 단위로 표현하더라도 안전 정수 범위를 넘는 값은 별도 표현 계약이 필요하다.
날짜를 string으로 보관할 수 있지만 실제 달력 날짜나 시간대의 유효성을 확인하지 않는다.
