// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { Dataset, defineSchema, DatasetValidationError, DatasetNotificationError } from '../packages/data/dist/index.js';

const schema = defineSchema({
  name: { type: 'string', minLength: 1, maxLength: 12 },
  count: { type: 'number', integer: true, min: 0, max: 100, default: 0 },
  active: { type: 'boolean', default: false },
  note: { type: 'string', nullable: true, default: null },
});
const row = () => ({ name: '가상 A', count: 1, active: true, note: null });
const setup = () => new Dataset([row()], { schema });
test('plain rows and definitions from another realm keep the same property restrictions', () => {
  const { columns, row, instance } = runInNewContext("({ columns: { name: { type: 'string' } }, row: { name: 'frame' }, instance: new (class {})() })");
  const foreignSchema = defineSchema(columns);
  assert.deepEqual(foreignSchema.parse(row), { name: 'frame' });
  assert.deepEqual(new Dataset([row]).rows[0].values, { name: 'frame' });
  const fakePrototype = Object.create(null);
  Object.defineProperty(fakePrototype, 'constructor', { get() { assert.fail('accessor called'); } });
  for (const invalid of [instance, Object.create(fakePrototype)]) {
    assert.throws(() => foreignSchema.parse(invalid), DatasetValidationError);
    assert.throws(() => new Dataset([invalid]), TypeError);
  }
});
const snapshot = ds => ({ rows: ds.rows, changes: ds.getChanges(), revision: ds.revision, dirty: ds.dirty });
function invalid(fn, code, column, rowIndex) {
  assert.throws(fn, error => {
    assert.ok(error instanceof DatasetValidationError);
    assert.equal(error.committed, false);
    assert.ok(error.issues.some(issue => issue.code === code &&
      (column === undefined || issue.column === column) && (rowIndex === undefined || issue.rowIndex === rowIndex)));
    return true;
  });
}

test('schema fills only omitted defaults and returns frozen detached values', () => {
  const input = { name: '가상' }; const result = schema.parse(input); input.name = 'outside';
  assert.deepEqual(result, { name: '가상', count: 0, active: false, note: null });
  assert.ok(Object.isFrozen(result)); assert.equal(input.count, undefined);
});
test('false, zero and empty-string defaults are preserved', () => {
  const s = defineSchema({ text: { type: 'string', default: '' }, n: { type: 'number', default: 0 }, b: { type: 'boolean', default: false } });
  assert.deepEqual(s.parse({}), { text: '', n: 0, b: false });
});
test('nullability does not make a column optional', () => {
  const s = defineSchema({ note: { type: 'string', nullable: true } });
  invalid(() => s.parse({}), 'missing_column', 'note');
  assert.deepEqual(s.parse({ note: null }), { note: null });
});
test('explicit undefined is not absence and never applies a default', () => {
  invalid(() => schema.parse({ name: 'A', count: undefined }), 'invalid_type', 'count');
  invalid(() => schema.parsePatch({ active: undefined }), 'invalid_type', 'active');
});
test('null is accepted only by nullable columns', () => {
  invalid(() => schema.parse({ ...row(), count: null }), 'null_not_allowed', 'count');
  assert.equal(schema.parse({ ...row(), note: null }).note, null);
  const s = defineSchema({ n: { type: 'number', nullable: true }, b: { type: 'boolean', nullable: true } });
  assert.deepEqual(s.parse({ n: null, b: null }), { n: null, b: null });
});
test('scalar types are strict and never coerced', () => {
  for (const [key, value] of [['name', 1], ['count', '2'], ['active', 'false'], ['active', 0], ['note', true]]) {
    invalid(() => schema.parse({ ...row(), [key]: value }), 'invalid_type', key);
  }
});
test('unknown columns are errors, not silently stripped', () => {
  invalid(() => schema.parse({ ...row(), unexpected: 2 }), 'unknown_column', 'unexpected');
  invalid(() => schema.parsePatch({ unexpected: 2 }), 'unknown_column', 'unexpected');
});
test('nonfinite numbers are rejected even without bounds', () => {
  const s = defineSchema({ n: { type: 'number' } });
  for (const n of [NaN, Infinity, -Infinity]) invalid(() => s.parse({ n }), 'not_finite', 'n');
  assert.equal(s.parse({ n: 1.25 }).n, 1.25);
});
test('integer requires a safe integer, without rounding', () => {
  const s = defineSchema({ n: { type: 'number', integer: true } });
  for (const n of [1.5, Number.MAX_SAFE_INTEGER + 1, Number.MIN_SAFE_INTEGER - 1]) {
    invalid(() => s.parse({ n }), 'not_safe_integer', 'n');
  }
  for (const n of [Number.MIN_SAFE_INTEGER, 0, Number.MAX_SAFE_INTEGER]) assert.equal(s.parse({ n }).n, n);
});
test('number bounds are inclusive', () => {
  for (const count of [0, 100]) assert.equal(schema.parse({ ...row(), count }).count, count);
  for (const count of [-1, 101]) invalid(() => schema.parse({ ...row(), count }), 'out_of_range', 'count');
});
test('string lengths use UTF-16 code units and do not trim or normalize', () => {
  const s = defineSchema({ name: { type: 'string', minLength: 2, maxLength: 2 } });
  assert.equal(s.parse({ name: '😀' }).name, '😀'); assert.equal(s.parse({ name: '  ' }).name, '  ');
  invalid(() => s.parse({ name: '가' }), 'invalid_length', 'name');
  invalid(() => s.parse({ name: '가나다' }), 'invalid_length', 'name');
});
test('patch validation does not add defaults or require absent columns', () => {
  assert.deepEqual(schema.parsePatch({ name: 'B' }), { name: 'B' });
  assert.deepEqual(schema.parsePatch({}), {}); assert.ok(Object.isFrozen(schema.parsePatch({ count: 3 })));
});
test('definition is detached from subsequent caller mutation', () => {
  const columns = { count: { type: 'number', max: 10, default: 2 } };
  const s = defineSchema(columns); columns.count.max = 99; columns.count.default = 8; columns.other = { type: 'string' };
  assert.deepEqual(s.parse({}), { count: 2 }); invalid(() => s.parse({ count: 11 }), 'out_of_range', 'count');
  assert.ok(Object.isFrozen(s));
});
test('null-prototype schemas, columns and rows are supported', () => {
  const column = Object.assign(Object.create(null), { type: 'string' });
  const s = defineSchema(Object.assign(Object.create(null), { name: column }));
  assert.deepEqual(s.parse(Object.assign(Object.create(null), { name: 'A' })), { name: 'A' });
});
test('empty schema permits only empty records', () => {
  const s = defineSchema({}); assert.deepEqual(s.parse({}), {}); assert.deepEqual(s.parseRows([]), []);
  invalid(() => s.parse({ extra: 1 }), 'unknown_column', 'extra');
});
test('row accessors are rejected without running the getter', () => {
  let calls = 0;
  invalid(() => schema.parse({ get name() { calls++; return 'A'; } }), 'invalid_property', 'name');
  invalid(() => schema.parsePatch({ get count() { calls++; return 3; } }), 'invalid_property', 'count');
  assert.equal(calls, 0);
});
test('non-enumerable columns, symbol keys and reserved keys are rejected', () => {
  const hidden = Object.defineProperty(row(), 'name', { value: 'A', enumerable: false });
  invalid(() => schema.parse(hidden), 'invalid_property', 'name');
  invalid(() => schema.parse({ ...row(), [Symbol('x')]: 1 }), 'invalid_property');
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    invalid(() => schema.parse({ ...row(), ...JSON.parse(`{"${key}":1}`) }), 'invalid_property', key);
  }
});
test('nested values, Date, functions, arrays and class instances are not row values', () => {
  for (const note of [{}, [], new Date(), () => 'x', 1n]) {
    invalid(() => schema.parse({ ...row(), note }), 'invalid_type', 'note');
  }
  for (const input of [null, undefined, [], new Date(), new (class {})(), 1, 'x']) {
    invalid(() => schema.parse(input), 'invalid_record');
  }
});
test('parseRows validates all rows and reports zero-based locations', () => {
  assert.throws(() => schema.parseRows([{ name: '' }, { name: 'ok', count: 'secret' }]), error => {
    assert.deepEqual(error.issues, [
      { code: 'invalid_length', column: 'name', rowIndex: 0 },
      { code: 'invalid_type', column: 'count', rowIndex: 1 },
    ]); return true;
  });
});
test('parseRows rejects non-arrays, holes and index getters without invoking them', () => {
  invalid(() => schema.parseRows({ 0: row(), length: 1 }), 'expected_array');
  invalid(() => schema.parseRows(new Array(1)), 'invalid_property', undefined, 0);
  let calls = 0; const rows = [row()];
  Object.defineProperty(rows, '0', { get() { calls++; return row(); }, enumerable: true });
  invalid(() => schema.parseRows(rows), 'invalid_property', undefined, 0); assert.equal(calls, 0);
});
test('parseRows ignores an overridden iterator and freezes the returned array', () => {
  const rows = [row()]; rows[Symbol.iterator] = () => { throw Error('iterator must not run'); };
  const output = schema.parseRows(rows); assert.equal(output.length, 1);
  assert.ok(Object.isFrozen(output)); assert.ok(Object.isFrozen(output[0]));
});
test('validation issues are immutable and do not echo cell values', () => {
  const secret = 'FAKE-PRIVATE-CELL-VALUE';
  assert.throws(() => schema.parse({ ...row(), count: secret }), error => {
    assert.ok(Object.isFrozen(error.issues)); assert.ok(Object.isFrozen(error.issues[0]));
    assert.equal(JSON.stringify(error).includes(secret), false); assert.equal(String(error).includes(secret), false);
    assert.throws(() => { error.issues[0].code = 'changed'; }, TypeError); return true;
  });
});

for (const [name, config] of Object.entries({
  type: { type: 'date' }, option: { type: 'string', typo: true },
  nullable: { type: 'string', nullable: 'true' }, integer: { type: 'number', integer: 1 },
  negativeLength: { type: 'string', minLength: -1 }, fractionalLength: { type: 'string', maxLength: 1.5 },
  undefinedBound: { type: 'number', min: undefined }, nonfiniteBound: { type: 'number', max: Infinity },
  reversed: { type: 'number', min: 2, max: 1 }, reversedLength: { type: 'string', minLength: 2, maxLength: 1 },
  wrongDefault: { type: 'number', default: '1' }, undefinedDefault: { type: 'string', default: undefined },
  nullDefault: { type: 'string', default: null }, rangeDefault: { type: 'number', min: 1, default: 0 },
  lengthDefault: { type: 'string', minLength: 1, default: '' }, unsafeDefault: { type: 'number', integer: true, default: 0.2 },
  nonfiniteDefault: { type: 'number', default: NaN }, booleanBounds: { type: 'boolean', min: 1 },
})) test(`schema definition rejects ${name}`, () => assert.throws(() => defineSchema({ value: config }), TypeError));

test('schema definitions reject accessors, inherited configuration and reserved keys', () => {
  let calls = 0;
  for (const input of [
    { get name() { calls++; return { type: 'string' }; } },
    { name: { get type() { calls++; return 'string'; } } },
    { name: Object.create({ type: 'string' }) },
    JSON.parse('{"__proto__":{"type":"string"}}'),
    { '': { type: 'string' } }, { [Symbol('x')]: { type: 'string' } }, null, [],
  ]) assert.throws(() => defineSchema(input), TypeError);
  assert.equal(calls, 0);
});
test('schema-backed construction validates and fills defaults', () => {
  const ds = new Dataset([{ name: 'A' }], { schema });
  assert.deepEqual(ds.rows[0].values, { name: 'A', count: 0, active: false, note: null });
  assert.equal(ds.dirty, false); assert.equal(ds.revision, 0);
  invalid(() => new Dataset([{ ...row(), count: 'bad' }], { schema }), 'invalid_type', 'count', 0);
});
test('Dataset refuses a structural fake schema', () => {
  assert.throws(() => new Dataset([], { schema: { parse: () => row() } }), TypeError);
});
test('invalid insertion leaves data, revision, listeners and the ID counter unchanged', () => {
  const ds = setup(); const before = snapshot(ds); let calls = 0; ds.subscribe(() => calls++);
  invalid(() => ds.insert({ ...row(), count: 'bad' }), 'invalid_type', 'count');
  assert.deepEqual(snapshot(ds), before); assert.equal(calls, 0); assert.equal(ds.insert(row()), 'r2');
});
test('multi-column patch is all-or-nothing even if an earlier column is valid', () => {
  const ds = setup(); const id = ds.rows[0].id; ds.update(id, { name: 'edited' });
  const before = snapshot(ds); let calls = 0; ds.subscribe(() => calls++);
  invalid(() => ds.update(id, { name: 'later', count: -1 }), 'out_of_range', 'count');
  assert.deepEqual(snapshot(ds), before); assert.equal(calls, 0);
});
test('schema patches preserve existing fields instead of reapplying defaults', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, { name: 'B' });
  assert.equal(ds.get(id).values.count, 1); assert.equal(ds.get(id).values.active, true);
  assert.equal(ds.getChanges().updated[0].original.name, '가상 A');
});
test('empty and equal schema patches remain no-ops', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, {}); ds.update(id, row()); assert.equal(ds.revision, 0); assert.equal(ds.dirty, false);
});
test('invalid replacement preserves dirty baseline, deletes, IDs and revision', () => {
  const ds = setup(); ds.insert({ ...row(), name: 'new' }); ds.remove(ds.rows[0].id);
  const before = snapshot(ds); let calls = 0; ds.subscribe(() => calls++);
  invalid(() => ds.replace([row(), { name: '' }], { discardChanges: true }), 'invalid_length', 'name', 1);
  assert.deepEqual(snapshot(ds), before); assert.equal(calls, 0); assert.equal(ds.insert(row()), 'r3');
  ds.rejectChanges(); assert.equal(ds.rows[0].values.name, '가상 A');
});
test('valid schema replacement still requires explicit permission to discard edits', () => {
  const ds = setup(); ds.update(ds.rows[0].id, { count: 3 });
  assert.throws(() => ds.replace([row()]), /Unsaved/);
  ds.replace([{ name: 'replaced' }], { discardChanges: true });
  assert.equal(ds.dirty, false); assert.equal(ds.rows[0].values.count, 0); assert.equal(ds.revision, 2);
});
test('schema-backed accept/reject keeps original scalar tracking semantics', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, { count: 2 }); ds.acceptChanges(); ds.update(id, { count: 3 }); ds.remove(id);
  assert.equal(ds.getChanges().deleted[0].original.count, 2);
  ds.rejectChanges(); assert.equal(ds.get(id).values.count, 2); assert.equal(ds.dirty, false);
});
test('notification failure remains a committed error after schema validation succeeds', () => {
  const ds = setup(); const id = ds.rows[0].id; let called = 0;
  ds.subscribe(() => { throw Error('subscriber failed'); }); ds.subscribe(() => called++);
  invalid(() => ds.update(id, { count: -1 }), 'out_of_range', 'count'); assert.equal(called, 0);
  assert.throws(() => ds.update(id, { count: 2 }), error => error instanceof DatasetNotificationError && error.committed);
  assert.equal(ds.get(id).values.count, 2); assert.equal(called, 1);
});
test('schema validation does not relax notification reentrancy protection', () => {
  const ds = setup(); ds.subscribe(() => ds.insert(row()));
  assert.throws(() => ds.insert(row()), DatasetNotificationError); assert.equal(ds.size, 2);
});
