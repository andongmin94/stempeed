// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeGridText, encodeGridText, GridSelection } from '../examples/egovframe/dist/grid-controls.js';
import { parseIntegerInput } from '../examples/egovframe/dist/form-input.js';

test('a page requires an integer, while empty estimated hours and zero are distinct', () => {
  assert.equal(parseIntegerInput('', 1, 3), undefined);
  assert.equal(parseIntegerInput('3', 1, 3), 3);
  assert.equal(parseIntegerInput('4', 1, 3), undefined);
  assert.equal(parseIntegerInput(' ', 0, 999, true), null);
  assert.equal(parseIntegerInput('0', 0, 999, true), 0);
  assert.equal(parseIntegerInput('1.5', 0, 999, true), undefined);
});

test('grid navigation bounds movement and Shift extends a rectangle from its anchor', () => {
  const selection = new GridSelection(3);
  const key = (name, options = {}) => ({ key: name, ...options });
  assert.equal(selection.move(key('ArrowDown'), 0, 10), false);
  assert.equal(selection.move(key('ArrowDown', { isComposing: true }), 20, 10), false);
  selection.move(key('PageDown'), 20, 10);
  selection.move(key('End', { shiftKey: true }), 20, 10);
  selection.move(key('ArrowDown', { shiftKey: true }), 20, 10);
  assert.deepEqual(selection.active, { row: 11, column: 2 });
  assert.deepEqual(selection.bounds, { top: 10, bottom: 11, left: 0, right: 2 });
  selection.move(key('Home', { ctrlKey: true }), 20, 10);
  assert.deepEqual(selection.active, { row: 0, column: 0 });
  assert.deepEqual(selection.bounds, { top: 0, bottom: 0, left: 0, right: 0 });
});

test('rectangle clipboard text preserves empty, quoted and multiline cells', () => {
  const rows = [['업무\t이름', ''], ['첫째\r\n"둘째"', '999']];
  assert.deepEqual(decodeGridText(encodeGridText(rows)), rows);
  assert.deepEqual(decodeGridText('name\t3\r\nmore\t\r\n'), [['name', '3'], ['more', '']]);
  assert.deepEqual(decodeGridText(''), [['']]);
  for (const singleColumn of [[['']], [['7'], ['']], [[''], ['7'], ['']]]) {
    assert.deepEqual(decodeGridText(encodeGridText(singleColumn)), singleColumn);
  }
  assert.equal(decodeGridText('name\t1\nmissing-field'), undefined);
  assert.equal(decodeGridText('"unfinished\t1'), undefined);
  assert.equal(decodeGridText('"quoted"trailing\t1'), undefined);
});
