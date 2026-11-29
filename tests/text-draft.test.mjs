// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatasetNotificationError } from '../packages/data/dist/index.js';
import { createMembers, validateMemberText } from '../examples/workbench/dist/members.js';
import { TextDraft } from '../examples/workbench/dist/text-draft.js';
import { sourceViolations } from '../scripts/check-policy.mjs';

function setup() {
  const dataset = createMembers();
  const id = dataset.rows[0].id;
  const editor = new TextDraft(() => dataset.get(id).values.name,
    value => dataset.update(id, { name: value }), value => validateMemberText('name', value));
  return { dataset, id, editor };
}
const snapshot = dataset => ({ rows: dataset.rows, changes: dataset.getChanges(), revision: dataset.revision });

test('text drafts read canonical values without owning a second confirmed store', () => {
  const { dataset, id, editor } = setup();
  assert.equal(editor.pending, false); assert.equal(editor.error, undefined);
  dataset.update(id, { name: '다른 경로의 수정' });
  assert.equal(editor.value, '다른 경로의 수정');
});
test('typing and checking a valid draft do not mutate Dataset', () => {
  const { dataset, editor } = setup(); const before = snapshot(dataset);
  editor.edit('수정 초안'); assert.equal(editor.pending, true); assert.equal(editor.check(), true);
  assert.equal(editor.value, '수정 초안'); assert.deepEqual(snapshot(dataset), before);
});
test('commit writes a valid draft exactly once and preserves baseline', () => {
  const { dataset, id, editor } = setup(); const original = editor.value;
  editor.edit('반영한 이름'); assert.equal(editor.commit(), 'applied');
  assert.equal(dataset.get(id).values.name, '반영한 이름'); assert.equal(dataset.revision, 1);
  assert.equal(dataset.getChanges().updated[0].original.name, original);
  assert.equal(editor.pending, false); assert.equal(editor.commit(), 'unchanged');
  assert.equal(dataset.revision, 1);
});
test('invalid empty draft remains visible without changing values or history', () => {
  const { dataset, editor } = setup(); const before = snapshot(dataset);
  editor.edit(''); assert.equal(editor.commit(), 'invalid');
  assert.equal(editor.value, ''); assert.equal(editor.pending, true); assert.match(editor.error, /1~40/);
  assert.deepEqual(snapshot(dataset), before);
});
test('repeated invalid commits do not notify or consume revisions', () => {
  const { dataset, editor } = setup(); let calls = 0; dataset.subscribe(() => calls++);
  editor.edit('x'.repeat(41)); editor.commit(); editor.commit();
  assert.equal(calls, 0); assert.equal(dataset.revision, 0);
});
test('correcting an invalid draft clears the error but does not auto-commit', () => {
  const { dataset, editor } = setup(); editor.edit(''); editor.commit();
  editor.edit('정상 입력'); assert.equal(editor.error, undefined);
  assert.equal(editor.pending, true); assert.equal(dataset.revision, 0);
  assert.equal(editor.commit(), 'applied');
});
test('correction that remains invalid retains the validation message', () => {
  const { editor } = setup(); editor.edit(''); editor.commit(); editor.edit('가'.repeat(41));
  assert.match(editor.error, /1~40/); assert.equal(editor.commit(), 'invalid');
});
test('returning a draft to the confirmed value removes pending status', () => {
  const { dataset, editor } = setup(); const original = editor.value;
  editor.edit(''); editor.commit(); editor.edit(original);
  assert.equal(editor.pending, false); assert.equal(editor.error, undefined); assert.equal(editor.commit(), 'unchanged');
  assert.equal(dataset.revision, 0);
});
test('reset cancels only the draft, not prior Dataset edits', () => {
  const { dataset, id, editor } = setup(); dataset.update(id, { name: '이전에 반영한 값', team: '변경 부서' });
  const before = snapshot(dataset); editor.edit(''); editor.commit(); editor.reset();
  assert.equal(editor.value, '이전에 반영한 값'); assert.equal(editor.error, undefined);
  assert.deepEqual(snapshot(dataset), before);
});
test('a pending draft survives outside updates and reset reads the latest value', () => {
  const { dataset, id, editor } = setup(); editor.edit('사용자 초안');
  dataset.update(id, { name: '다른 경로의 변경' }); assert.equal(editor.value, '사용자 초안');
  editor.reset(); assert.equal(editor.value, '다른 경로의 변경');
});
test('composition never validates or commits intermediate input', () => {
  const { dataset, editor } = setup(); editor.beginComposition(); editor.edit('ㅎ');
  assert.equal(editor.check(), false); assert.equal(editor.commit(), 'composing');
  assert.equal(editor.error, undefined); assert.equal(dataset.revision, 0);
});
test('starting composition clears a previous error until composition is finished', () => {
  const { editor } = setup(); editor.edit(''); editor.commit(); editor.beginComposition();
  assert.equal(editor.error, undefined); editor.edit('하'); editor.endComposition('한');
  assert.equal(editor.composing, false); assert.equal(editor.value, '한'); assert.equal(editor.commit(), 'applied');
});
test('composition end keeps a draft until a separate commit boundary', () => {
  const { dataset, editor } = setup(); editor.beginComposition(); editor.edit('가'); editor.endComposition('가나다');
  assert.equal(editor.pending, true); assert.equal(dataset.revision, 0);
  assert.equal(editor.commit(), 'applied'); assert.equal(dataset.revision, 1);
});
test('a final input event with the committed composition value is a no-op', () => {
  const { dataset, editor } = setup(); editor.beginComposition(); editor.endComposition('한글'); editor.commit();
  editor.edit('한글'); assert.equal(editor.pending, false); editor.commit(); assert.equal(dataset.revision, 1);
});
test('a stale composition end cannot resurrect a canceled draft', () => {
  const { dataset, editor } = setup(); const original = editor.value;
  editor.beginComposition(); editor.edit('취소'); editor.reset(); editor.endComposition('늦은 이벤트');
  assert.equal(editor.value, original); assert.equal(editor.pending, false); assert.equal(dataset.revision, 0);
});
test('post-commit subscriber errors clear the draft and are not retried', () => {
  const { dataset, id, editor } = setup(); const off = dataset.subscribe(() => { throw new Error('subscriber'); });
  editor.edit('이미 반영됨'); assert.throws(() => editor.commit(), DatasetNotificationError);
  assert.equal(dataset.get(id).values.name, '이미 반영됨'); assert.equal(editor.pending, false);
  assert.equal(editor.error, undefined); off(); assert.equal(editor.commit(), 'unchanged');
  assert.equal(dataset.revision, 1);
});
test('an unexpected write failure is propagated and the draft is preserved', () => {
  const failure = new Error('write failed');
  const editor = new TextDraft(() => '원본', () => { throw failure; }, () => undefined);
  editor.edit('초안'); assert.throws(() => editor.commit(), error => error === failure);
  assert.equal(editor.value, '초안'); assert.equal(editor.pending, true);
});
test('unexpected validation failures are not disguised as user input errors', () => {
  const failure = new Error('validator failed'); let writes = 0;
  const editor = new TextDraft(() => '원본', () => writes++, () => { throw failure; });
  editor.edit('초안'); assert.throws(() => editor.commit(), error => error === failure); assert.equal(writes, 0);
});
test('validating every draft before applying them leaves all values unchanged on error', () => {
  const { dataset, id, editor } = setup();
  const second = new TextDraft(() => dataset.get(id).values.team,
    value => dataset.update(id, { team: value }), value => validateMemberText('team', value));
  const before = snapshot(dataset); editor.edit('정상'); second.edit('');
  const valid = [editor, second].map(field => field.check()).every(Boolean);
  assert.equal(valid, false); assert.deepEqual(snapshot(dataset), before); assert.match(second.error, /부서/);
});
test('example schemas enforce inclusive lengths without trimming or truncating', () => {
  for (const key of ['name', 'team']) {
    assert.equal(validateMemberText(key, '가'.repeat(40)), undefined);
    assert.match(validateMemberText(key, '가'.repeat(41)), /1~40/);
    assert.equal(validateMemberText(key, '😀'.repeat(20)), undefined);
    assert.match(validateMemberText(key, '😀'.repeat(21)), /1~40/);
    assert.equal(validateMemberText(key, ' '), undefined);
  }
});
test('validation messages never echo the invalid input', () => {
  const sensitive = 'FAKE-PRIVATE-'.repeat(10);
  assert.equal(validateMemberText('name', sensitive).includes(sensitive), false);
});
test('new example modules preserve the runtime source policy', async () => {
  for (const name of ['main', 'members', 'text-draft', 'workbench']) {
    const source = await readFile(new URL(`../examples/workbench/src/${name}.ts`, import.meta.url), 'utf8');
    assert.deepEqual(sourceViolations(source), [], name);
  }
});
