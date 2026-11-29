// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Dataset, DatasetNotificationError } from '../packages/data/dist/index.js';
const initial = () => [{ name: '가상 A', count: 1, active: true, note: null }, { name: '가상 B', count: 2, active: false, note: null }];
const setup = () => new Dataset(initial());

test('initial rows are clean and detached from input', () => {
  const input = initial(); const ds = new Dataset(input); input[0].name = 'outside';
  assert.equal(ds.rows[0].values.name, '가상 A'); assert.equal(ds.dirty, false);
  assert.equal(ds.rows[0].state, 'clean'); assert.equal(ds.revision, 0);
});
test('insertion is tracked and IDs are unique', () => {
  const ds = setup(); const id = ds.insert(initial()[0]);
  assert.equal(ds.get(id).state, 'inserted'); assert.equal(ds.getChanges().inserted.length, 1);
  assert.equal(new Set(ds.rows.map(r => r.id)).size, 3);
});
test('updates retain the original baseline, not the previous edit', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, { name: 'edit 1' }); ds.update(id, { name: 'edit 2' });
  assert.equal(ds.getChanges().updated[0].original.name, '가상 A');
  assert.equal(ds.getChanges().updated[0].values.name, 'edit 2');
});
test('reverting all values clears the update', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, { name: 'new', count: 99 }); ds.update(id, { name: '가상 A', count: 1 });
  assert.equal(ds.dirty, false); assert.equal(ds.get(id).state, 'clean');
});
test('editing an inserted row keeps insertion state', () => {
  const ds = setup(); const id = ds.insert(initial()[0]); ds.update(id, { count: 9 });
  assert.equal(ds.getChanges().updated.length, 0); assert.equal(ds.get(id).state, 'inserted');
});
test('deletion retains original values after updates', () => {
  const ds = setup(); const id = ds.rows[0].id; ds.update(id, { count: 9 }); ds.remove(id);
  assert.equal(ds.getChanges().deleted[0].original.count, 1); assert.equal(ds.getChanges().updated.length, 0);
});
test('insert then delete produces no delta', () => {
  const ds = setup(); const id = ds.insert(initial()[0]); ds.remove(id);
  assert.equal(ds.dirty, false); assert.deepEqual(ds.getChanges(), { inserted: [], updated: [], deleted: [] });
});
test('reject restores values, IDs and original order', () => {
  const ds = setup(); const before = ds.rows;
  ds.remove(before[0].id); ds.update(before[1].id, { count: 8 }); ds.insert(initial()[0]); ds.rejectChanges();
  assert.deepEqual(ds.rows, before); assert.equal(ds.dirty, false);
});
test('accept establishes a new baseline without persistence', () => {
  const ds = setup(); const id = ds.rows[0].id;
  ds.update(id, { count: 8 }); ds.acceptChanges(); ds.update(id, { count: 9 }); ds.rejectChanges();
  assert.equal(ds.get(id).values.count, 8); assert.equal(ds.dirty, false);
});
test('accept commits inserted/deleted rows to the local baseline', () => {
  const ds = setup(); ds.remove(ds.rows[0].id); const id = ds.insert(initial()[0]);
  ds.acceptChanges(); ds.remove(id); ds.rejectChanges(); assert.equal(ds.get(id).state, 'clean');
  assert.equal(ds.size, 2);
});
test('no-op mutations do not notify or change revision', () => {
  const ds = setup(); let count = 0; ds.subscribe(() => count++);
  ds.update(ds.rows[0].id, {}); ds.update(ds.rows[0].id, { count: 1 }); ds.acceptChanges(); ds.rejectChanges();
  assert.equal(count, 0); assert.equal(ds.revision, 0);
});
test('unknown rows and columns are rejected without mutation', () => {
  const ds = setup(); const before = ds.rows;
  assert.throws(() => ds.update('missing', {}), RangeError); assert.throws(() => ds.remove('missing'), RangeError);
  assert.throws(() => ds.update(before[0].id, { other: 1 }), TypeError); assert.deepEqual(ds.rows, before);
});
test('returned rows and change sets are immutable', () => {
  const ds = setup(); ds.update(ds.rows[0].id, { count: 3 });
  assert.throws(() => { ds.rows[0].values.name = 'leak'; }, TypeError);
  assert.throws(() => { ds.rows.push({}); }, TypeError);
  assert.throws(() => { ds.getChanges().updated[0].original.count = 99; }, TypeError);
});
test('nonfinite, nested, undefined and class values are rejected', () => {
  const ds = setup();
  for (const value of [NaN, Infinity, -Infinity, undefined, {}, [], new Date(), 1n, () => 1]) {
    assert.throws(() => ds.insert({ value }), TypeError);
  }
  assert.throws(() => new Dataset([new Date()]), TypeError); assert.equal(ds.size, 2);
});
test('property accessors and prototype keys are rejected without invocation', () => {
  let called = false; const row = { get name() { called = true; return 'x'; } };
  assert.throws(() => new Dataset([row]), TypeError); assert.equal(called, false);
  assert.throws(() => new Dataset([JSON.parse('{"__proto__":1}')]), TypeError);
  assert.throws(() => new Dataset([{ [Symbol('x')]: 1 }]), TypeError);
});
test('null-prototype rows and scalar null values are supported', () => {
  const row = Object.assign(Object.create(null), { name: null }); const ds = new Dataset([row]);
  assert.equal(ds.rows[0].values.name, null);
});
test('replace protects unsaved edits unless explicitly discarded', () => {
  const ds = setup(); ds.update(ds.rows[0].id, { count: 3 });
  assert.throws(() => ds.replace(initial()), /Unsaved/); assert.equal(ds.dirty, true);
  ds.replace(initial(), { discardChanges: true }); assert.equal(ds.dirty, false);
});
test('invalid replacement is atomic and does not consume IDs', () => {
  const ds = setup(); const before = ds.rows;
  assert.throws(() => ds.replace([initial()[0], { bad: {} }]), TypeError);
  assert.deepEqual(ds.rows, before); assert.equal(ds.insert(initial()[0]), 'r3');
});
test('IDs are never reused after reject or replace', () => {
  const ds = setup(); const id = ds.insert(initial()[0]); ds.rejectChanges(); ds.replace(initial());
  assert.ok(ds.rows.every(row => row.id !== id));
});
test('unsubscription is idempotent and duplicate listeners are independent', () => {
  const ds = setup(); let count = 0; const listener = () => count++;
  const off = ds.subscribe(listener); ds.subscribe(listener); off(); off();
  ds.insert(initial()[0]); assert.equal(count, 1);
});
test('one failing listener does not prevent other listeners; mutation stays committed', () => {
  const ds = setup(); let called = false; const off = ds.subscribe(() => { throw Error('bad subscriber'); });
  ds.subscribe(() => { called = true; });
  assert.throws(() => ds.insert(initial()[0]), error => error instanceof DatasetNotificationError && error.committed && error.errors.length === 1);
  assert.equal(ds.size, 3); assert.equal(called, true); off(); ds.rejectChanges(); assert.equal(ds.size, 2);
});
test('reentrant mutation is rejected while the outer mutation remains committed', () => {
  const ds = setup(); const off = ds.subscribe(() => ds.insert(initial()[0]));
  assert.throws(() => ds.insert(initial()[0]), DatasetNotificationError);
  assert.equal(ds.size, 3); off(); ds.insert(initial()[0]); assert.equal(ds.size, 4);
});
test('subscriptions added during notification start on the next change', () => {
  const ds = setup(); let count = 0; const first = ds.subscribe(() => { first(); ds.subscribe(() => count++); });
  ds.insert(initial()[0]); assert.equal(count, 0); ds.insert(initial()[0]); assert.equal(count, 1);
});
test('listener removed during dispatch is not called', () => {
  const ds = setup(); let count = 0; let off = () => {};
  ds.subscribe(() => off()); off = ds.subscribe(() => count++); ds.insert(initial()[0]); assert.equal(count, 0);
});
test('revision advances exactly once per successful mutation', () => {
  const ds = setup(); const id = ds.insert(initial()[0]); ds.update(id, { count: 6 }); ds.remove(id);
  assert.equal(ds.revision, 3); ds.replace(initial()); assert.equal(ds.revision, 4);
});
test('empty datasets, empty records and sparse arrays are explicit', () => {
  const ds = new Dataset(); assert.equal(ds.size, 0); const id = ds.insert({}); ds.remove(id); assert.equal(ds.dirty, false);
  assert.throws(() => new Dataset(new Array(2)), TypeError);
});
