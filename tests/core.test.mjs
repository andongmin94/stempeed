// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Scope } from '../packages/core/dist/index.js';
test('scope disposes in reverse registration order exactly once', () => {
  const scope = new Scope(); const result = []; scope.add(() => result.push(1)); scope.add(() => result.push(2));
  scope.dispose(); scope.dispose(); assert.deepEqual(result, [2, 1]); assert.equal(scope.disposed, true);
});
test('manual release unregisters the resource and is idempotent', () => {
  const scope = new Scope(); let calls = 0; const release = scope.add(() => calls++);
  release(); release(); scope.dispose(); assert.equal(calls, 1);
});
test('cleanup failures do not skip remaining resources', () => {
  const scope = new Scope(); let calls = 0;
  scope.add(() => calls++); scope.add(() => { throw Error('cleanup'); });
  assert.throws(() => scope.dispose(), AggregateError); assert.equal(calls, 1); scope.dispose();
});
test('new resources added after disposal are immediately cleaned', () => {
  const scope = new Scope(); scope.dispose(); let calls = 0; scope.add(() => calls++); assert.equal(calls, 1);
});
test('nested cleanup and reentrant disposal are safe', () => {
  const scope = new Scope(); let calls = 0;
  scope.add(() => { scope.dispose(); scope.add(() => calls++); }); scope.dispose(); assert.equal(calls, 1);
});
