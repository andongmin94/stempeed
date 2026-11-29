// SPDX-License-Identifier: Apache-2.0
import { Dataset } from '../../packages/data/dist/index.js';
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
