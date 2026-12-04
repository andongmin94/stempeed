// SPDX-License-Identifier: Apache-2.0
import { Dataset, defineSchema } from '../../packages/data/dist/index.js';
interface Person { name: string; age: number; }
const dataset = new Dataset<Person>([{ name: 'demo', age: 1 }]);
dataset.update('r1', { age: 2 });
// @ts-expect-error column type must be preserved
dataset.update('r1', { age: 'wrong' });
// @ts-expect-error unknown columns must fail
dataset.update('r1', { unknown: true });
// @ts-expect-error nested objects are outside the scalar row contract
new Dataset<{ profile: { name: string } }>();
// @ts-expect-error records exposed by Dataset are read-only
dataset.get('r1').values.name = 'outside';

import type { InferSchema, Schema } from '../../packages/data/dist/index.js';
const memberSchema = defineSchema({
  name: { type: 'string', default: 'A' },
  age: { type: 'number', integer: true },
  note: { type: 'string', nullable: true, default: null },
  active: { type: 'boolean', default: true },
});
type Member = InferSchema<typeof memberSchema>;
const member: Member = { name: 'not just the default literal', age: 2, note: null, active: false };
const typedSchema: Schema<Member> = memberSchema;
const members = new Dataset<Member>([member], { schema: typedSchema });
const external: unknown = [{ name: 'A', age: 1 }];
members.replace(memberSchema.parseRows(external));
members.insert(memberSchema.parse({ age: 2 }));
members.update('r1', memberSchema.parsePatch({ note: null }));
const inferred = new Dataset([], { schema: memberSchema });
inferred.insert(member);
// @ts-expect-error schema inference must retain number columns
inferred.update('r1', { age: '2' });
// @ts-expect-error default does not make the parsed row field optional
const missing: Member = { name: 'A', age: 2, note: null };
// @ts-expect-error non-nullable type must not become nullable
members.update('r1', { age: null });
// @ts-expect-error mismatched schema must not satisfy the row type
new Dataset<Person>([], { schema: defineSchema({ name: { type: 'string' }, age: { type: 'string' } }) });
// @ts-expect-error defaults must match their scalar tag
defineSchema({ age: { type: 'number', default: '1' } });
// @ts-expect-error a null default requires nullable: true
defineSchema({ name: { type: 'string', default: null } });
// @ts-expect-error parse returns an immutable snapshot
memberSchema.parse({ age: 1 }).age = 2;
// @ts-expect-error parseRows does not expose a mutable array
memberSchema.parseRows([]).push(member);
// @ts-expect-error update remains a typed API; unknown input must be parsed
members.update('r1', external);

declare const nullable: boolean;
const dynamic = defineSchema({ amount: { type: 'number', nullable } });
const amount = dynamic.parse({ amount: nullable ? null : 2 }).amount;
// @ts-expect-error A runtime nullable flag requires narrowing before arithmetic.
amount.toFixed(2);
if (amount !== null) amount.toFixed(2);
const conditional = defineSchema({ amount: nullable ? { type: 'number', nullable: true } : { type: 'number' } });
// @ts-expect-error A union with a nullable branch can also return null.
conditional.parse({ amount: 2 }).amount.toFixed(2);
memberSchema.parse({ age: 2 }).age.toFixed(2);
