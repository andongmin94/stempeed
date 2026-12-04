// SPDX-License-Identifier: Apache-2.0
import { mountWorkbench } from '../../examples/workbench/dist/workbench.js';

function assert(condition, message) { if (!condition) throw new Error(message); }
function equal(actual, expected, message) { assert(Object.is(actual, expected), `${message}: ${JSON.stringify(actual)} !== ${JSON.stringify(expected)}`); }
const snap = dataset => JSON.stringify({ rows: dataset.rows, changes: dataset.getChanges(), revision: dataset.revision });
function fixture() {
  const root = document.createElement('main'); root.id = 'workbench-test';
  // Constant test markup only; no application data is inserted as HTML.
  root.innerHTML = '<p id="summary"></p><p id="edit-help">편집 안내</p><p id="validation-summary"></p><p id="feedback"></p>' +
    '<button id="add">추가</button><button id="reject">취소</button><button id="accept">확정</button>' +
    '<table><tbody id="rows"></tbody></table><pre id="changes"></pre>';
  document.body.append(root);
  const app = mountWorkbench(root);
  return {
    ...app, root,
    find: selector => { const node = root.querySelector(selector); assert(node, `missing ${selector}`); return node; },
    name: () => root.querySelector('input[data-column="name"]'),
    team: () => root.querySelector('input[data-column="team"]'),
    cleanup: () => { app.dispose(); root.remove(); },
  };
}
function input(element, value, composing = false) {
  element.value = value;
  element.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: composing, inputType: 'insertText' }));
}
function key(element, name, options = {}) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options });
  element.dispatchEvent(event); return event;
}
function composition(element, type) { element.dispatchEvent(new CompositionEvent(type, { bubbles: true })); }

/** Repeatable DOM regression suite. Synthetic composition is NOT physical IME testing. */
export function runWorkbenchChecks() {
  const results = [];
  function test(name, check) {
    const f = fixture();
    try { check(f); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: String(error) }); }
    finally { f.cleanup(); }
  }
  test('initial schema-backed rows and labels', f => {
    equal(f.dataset.size, 3, 'rows'); equal(f.dataset.revision, 0, 'revision');
    equal(f.root.querySelectorAll('input').length, 6, 'inputs');
    equal(f.name().getAttribute('aria-label'), 'DEMO-001 이름', 'label');
    assert(f.find('#accept').disabled && f.find('#reject').disabled, 'idle controls');
  });
  test('typing preserves Dataset and the focused DOM node', f => {
    const before = snap(f.dataset); const name = f.name(); name.focus(); input(name, '수정 초안');
    equal(snap(f.dataset), before, 'canonical data'); equal(document.activeElement, name, 'focus');
    equal(f.name(), name, 'DOM identity'); assert(f.find('#validation-summary').textContent.includes('초안 1칸'), 'draft summary');
  });
  test('Enter commits once without losing focus', f => {
    const name = f.name(); name.focus(); input(name, '반영한 이름'); key(name, 'Enter'); key(name, 'Enter');
    equal(f.dataset.rows[0].values.name, '반영한 이름', 'value'); equal(f.dataset.revision, 1, 'one change');
    equal(document.activeElement, name, 'focus'); equal(name.dataset.draft, 'false', 'no pending draft');
  });
  test('invalid Enter preserves blank input and connects the error description', f => {
    const name = f.name(); const before = snap(f.dataset); name.focus(); input(name, ''); key(name, 'Enter');
    equal(snap(f.dataset), before, 'canonical data'); equal(name.value, '', 'visible draft');
    equal(document.activeElement, name, 'focus'); equal(name.getAttribute('aria-invalid'), 'true', 'invalid state');
    const id = name.getAttribute('aria-describedby').split(' ').at(-1);
    const message = document.getElementById(id); assert(message && !message.hidden && message.textContent.includes('1~40'), 'error link');
    assert(f.find('#accept').disabled && !f.find('#reject').disabled, 'blocked accept, usable cancellation');
  });
  test('correcting an error clears ARIA without auto-committing', f => {
    const name = f.name(); input(name, ''); key(name, 'Enter'); input(name, '정상');
    equal(name.getAttribute('aria-invalid'), 'false', 'error cleared'); equal(f.dataset.revision, 0, 'still a draft');
    equal(name.getAttribute('aria-describedby'), 'edit-help', 'error link removed'); key(name, 'Enter');
    equal(f.dataset.rows[0].values.name, '정상', 'committed');
  });
  test('invalid blur does not trap focus in the departing input', f => {
    const name = f.name(); name.focus(); input(name, ''); f.team().focus();
    equal(document.activeElement, f.team(), 'next focus'); equal(name.getAttribute('aria-invalid'), 'true', 'error');
    equal(f.dataset.revision, 0, 'no invalid write');
  });
  test('Tab is left to the browser and blur commits valid input', f => {
    const name = f.name(); name.focus(); input(name, '탭 이동');
    equal(key(name, 'Tab').defaultPrevented, false, 'Tab not intercepted'); f.team().focus();
    equal(f.dataset.rows[0].values.name, '탭 이동', 'blur commit');
  });
  test('Escape cancels just the active draft', f => {
    const name = f.name(); name.focus(); input(name, '먼저 반영'); key(name, 'Enter');
    input(name, ''); key(name, 'Enter'); key(name, 'Escape');
    equal(name.value, '먼저 반영', 'latest confirmed value'); equal(name.getAttribute('aria-invalid'), 'false', 'cleared');
    equal(f.dataset.revision, 1, 'earlier update preserved'); assert(f.dataset.dirty, 'baseline not reset');
  });
  test('global cancellation works when only an invalid draft exists', f => {
    const name = f.name(); const original = name.value; name.focus(); input(name, ''); key(name, 'Enter');
    f.find('#reject').click(); equal(f.name().value, original, 'restored input'); equal(f.dataset.revision, 0, 'no fake data change');
    equal(f.name().getAttribute('aria-invalid'), 'false', 'no error'); equal(document.activeElement, f.name(), 'focus restored');
  });
  test('cancel restores changed/deleted/inserted rows and original order', f => {
    const before = JSON.stringify(f.dataset.rows); input(f.name(), '수정'); key(f.name(), 'Enter');
    f.find('#rows button').click(); f.find('#add').click(); input(f.name(), ''); key(f.name(), 'Enter');
    f.find('#reject').click(); equal(JSON.stringify(f.dataset.rows), before, 'baseline restored');
    equal(f.root.querySelectorAll('#rows tr').length, 3, 'rendered rows'); equal(f.name().value, '예시 구성원 A', 'row order');
    equal(document.activeElement, f.name(), 'focus restored to first visible row');
    equal(f.root.querySelectorAll('[aria-invalid="true"]').length, 0, 'no stale errors');
  });
  test('accept validates every draft before applying any', f => {
    const before = snap(f.dataset); input(f.name(), '아직 초안'); input(f.team(), '');
    // Programmatic dispatch deliberately exercises the guard even if a button becomes disabled.
    f.find('#accept').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    equal(snap(f.dataset), before, 'no partial application'); equal(f.name().value, '아직 초안', 'valid draft retained');
    equal(f.team().getAttribute('aria-invalid'), 'true', 'invalid draft found');
  });
  test('local accept applies valid drafts and establishes the local baseline', f => {
    input(f.name(), '새 이름'); input(f.team(), '새 부서'); f.find('#accept').click();
    equal(f.dataset.rows[0].values.name, '새 이름', 'name'); equal(f.dataset.rows[0].values.team, '새 부서', 'team');
    equal(f.dataset.dirty, false, 'new baseline'); equal(f.root.querySelectorAll('[data-draft="true"]').length, 0, 'no drafts');
    assert(f.find('#feedback').textContent.includes('서버 저장은 하지 않았습니다'), 'honest persistence notice');
  });
  test('deleting an invalid row removes its errors and retains original deletion values', f => {
    input(f.name(), ''); key(f.name(), 'Enter'); f.find('#rows button').click();
    equal(f.dataset.getChanges().deleted[0].original.name, '예시 구성원 A', 'original deleted value');
    equal(f.root.querySelectorAll('[aria-invalid="true"]').length, 0, 'errors released'); assert(!f.find('#accept').disabled, 'remaining changes can be accepted');
  });
  test('add focuses the new row and disposal removes its listeners', f => {
    f.find('#add').click(); const focused = document.activeElement;
    equal(f.dataset.size, 4, 'inserted'); equal(focused.getAttribute('aria-label'), 'DEMO-004 이름', 'new focus');
    const button = f.find('#add'); const before = snap(f.dataset); f.dispose(); input(focused, '늦은 입력'); key(focused, 'Enter'); button.click();
    equal(snap(f.dataset), before, 'disposed events do not write');
  });
  test('deletion feedback reflects whether the current row has an accepted baseline', f => {
    f.find('#add').click();
    f.find('#rows tr:last-child button').click();
    equal(f.find('#feedback').textContent, '새 행 추가를 취소했습니다.', 'new row removed');
    equal(f.find('#reject').disabled, true, 'nothing to restore');
    f.find('#add').click();
    f.find('#accept').click();
    f.find('#rows tr:last-child button').click();
    assert(f.find('#feedback').textContent.includes('변경 취소로 복구'), 'accepted row is recoverable');
    f.find('#reject').click();
    equal(f.dataset.size, 4, 'accepted row restored');
  });
  test('composition protects draft, keys and toolbar actions', f => {
    const name = f.name(); name.focus(); composition(name, 'compositionstart'); input(name, 'ㅎ', true);
    equal(key(name, 'Enter', { isComposing: true }).defaultPrevented, false, 'IME Enter');
    equal(key(name, 'Escape', { isComposing: true }).defaultPrevented, false, 'IME Escape');
    f.find('#accept').dispatchEvent(new MouseEvent('click')); f.find('#reject').dispatchEvent(new MouseEvent('click'));
    equal(name.value, 'ㅎ', 'intermediate text'); equal(f.dataset.revision, 0, 'no writes');
    assert(f.find('#add').disabled && f.find('#accept').disabled && f.find('#reject').disabled, 'busy toolbar');
  });
  test('blur during composition commits only after compositionend', f => {
    const name = f.name(); name.focus(); composition(name, 'compositionstart'); input(name, 'ㅎ', true); f.team().focus();
    equal(f.dataset.revision, 0, 'blur deferred'); name.value = '한글'; composition(name, 'compositionend'); input(name, '한글');
    equal(f.dataset.rows[0].values.name, '한글', 'final value'); equal(f.dataset.revision, 1, 'one write');
  });
  test('compositionend while focused stays pending until explicit commit', f => {
    const name = f.name(); name.focus(); composition(name, 'compositionstart'); input(name, '한', true);
    composition(name, 'compositionend'); equal(f.dataset.revision, 0, 'still draft'); key(name, 'Enter');
    equal(f.dataset.rows[0].values.name, '한', 'committed after IME');
  });
  test('isComposing input and keyCode 229 are guarded without a start event', f => {
    const name = f.name(); name.focus(); input(name, '한', true); key(name, 'Enter', { keyCode: 229 });
    equal(f.dataset.revision, 0, 'IME guard'); composition(name, 'compositionend'); key(name, 'Enter');
    equal(f.dataset.revision, 1, 'later explicit commit');
  });
  test('an outside update does not overwrite a pending draft', f => {
    const name = f.name(); name.focus(); input(name, ''); key(name, 'Enter');
    f.dataset.update(f.dataset.rows[0].id, { name: '외부 수정' }); equal(name.value, '', 'draft retained');
    key(name, 'Escape'); equal(name.value, '외부 수정', 'cancel reads latest canonical value');
  });
  test('focused inputs without drafts reflect outside updates', f => {
    const name = f.name(); name.focus(); f.dataset.update(f.dataset.rows[0].id, { name: '정상 갱신' });
    equal(name.value, '정상 갱신', 'focused canonical value'); equal(document.activeElement, name, 'focus maintained');
  });
  test('HTML-looking values are text, not markup', f => {
    const value = '<img src=x onerror=alert(1)>'; input(f.name(), value); key(f.name(), 'Enter');
    equal(f.dataset.rows[0].values.name, value, 'literal input'); equal(f.root.querySelectorAll('img').length, 0, 'no element injection');
    assert(f.find('#changes').textContent.includes('<img'), 'JSON text');
  });
  test('deleted row input listeners do not survive restoration', f => {
    const old = f.name(); f.find('#rows button').click(); f.find('#reject').click(); const before = snap(f.dataset);
    input(old, '분리된 입력'); key(old, 'Enter'); equal(snap(f.dataset), before, 'detached event ignored');
    assert(f.name() !== old, 'fresh restored row');
  });
  test('post-commit notification errors are shown without leaving a retryable draft', f => {
    const errors = []; const originalConsole = console.error;
    const off = f.dataset.subscribe(() => { throw new Error('intentional subscriber test'); });
    console.error = (...args) => errors.push(args);
    try { input(f.name(), '이미 반영'); key(f.name(), 'Enter'); }
    finally { console.error = originalConsole; off(); }
    equal(f.dataset.rows[0].values.name, '이미 반영', 'committed'); equal(f.name().dataset.draft, 'false', 'not retryable');
    equal(errors.length, 1, 'error reported'); assert(f.find('#feedback').textContent.includes('재시도하지 말고'), 'warning');
    key(f.name(), 'Enter'); equal(f.dataset.revision, 1, 'no duplicate write'); assert(f.dataset.dirty, 'not silently accepted');
  });
  test('multiple errors have unique live descriptions', f => {
    input(f.name(), ''); key(f.name(), 'Enter'); input(f.team(), 'x'.repeat(41)); key(f.team(), 'Enter');
    const invalid = [...f.root.querySelectorAll('[aria-invalid="true"]')]; equal(invalid.length, 2, 'two errors');
    const ids = invalid.map(el => el.getAttribute('aria-describedby').split(' ').at(-1));
    equal(new Set(ids).size, 2, 'unique descriptions'); assert(ids.every(id => !document.getElementById(id).hidden), 'both visible');
  });
  test('focusing an invalid draft cannot accidentally commit another focused draft', f => {
    const before = snap(f.dataset); f.name().focus(); input(f.name(), '반영되면 안됨'); input(f.team(), '');
    f.find('#accept').dispatchEvent(new MouseEvent('click'));
    equal(document.activeElement, f.team(), 'invalid field focus'); equal(snap(f.dataset), before, 'no incidental blur commit');
    equal(f.name().dataset.draft, 'true', 'valid draft retained');
  });
  test('new input clears obsolete success feedback', f => {
    input(f.name(), '반영'); key(f.name(), 'Enter'); f.find('#reject').click();
    assert(f.find('#feedback').textContent.includes('취소'), 'cancel feedback'); input(f.name(), '새 초안');
    equal(f.find('#feedback').textContent, '', 'old status cleared');
  });
  test('updated row codes also update input and button labels', f => {
    f.dataset.update(f.dataset.rows[0].id, { code: 'DEMO-NEW' });
    equal(f.name().getAttribute('aria-label'), 'DEMO-NEW 이름', 'input label');
    equal(f.find('#rows button').getAttribute('aria-label'), 'DEMO-NEW 삭제', 'button label');
  });
  test('pointer cancellation never commits a draft-only edit before rejecting', f => {
    const before = snap(f.dataset); const name = f.name(); name.focus(); input(name, '폐기할 초안');
    const observations = []; const off = f.dataset.subscribe(() => observations.push(snap(f.dataset)));
    const button = f.find('#reject');
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    button.dispatchEvent(down);
    // Model the browser's default focus transfer only when it was not cancelled.
    if (!down.defaultPrevented) button.focus();
    button.click(); off();
    assert(down.defaultPrevented, 'pointer focus default is cancelled');
    equal(observations.length, 0, 'no transient business value or notification');
    equal(snap(f.dataset), before, 'no artificial update then reject');
    equal(name.value, '예시 구성원 A', 'draft discarded'); equal(document.activeElement, name, 'editor focus restored');
  });
  test('pointer cancellation of existing changes emits only the baseline restoration', f => {
    const name = f.name(); name.focus(); input(name, '반영된 변경'); key(name, 'Enter');
    input(name, '폐기할 다음 초안'); const values = [];
    const off = f.dataset.subscribe(() => values.push(f.dataset.rows[0].values.name));
    const button = f.find('#reject'); const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 });
    button.dispatchEvent(down); if (!down.defaultPrevented) button.focus(); button.click(); off();
    equal(values.length, 1, 'only rejection notified'); equal(values[0], '예시 구성원 A', 'never publishes discarded draft');
    equal(f.dataset.revision, 2, 'original commit and rejection only');
  });
  test('pointerdown without click does not discard or commit a pending draft', f => {
    const before = snap(f.dataset); const name = f.name(); name.focus(); input(name, '아직 편집 중');
    const button = f.find('#reject');
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0 }));
    button.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, button: 0 }));
    equal(name.value, '아직 편집 중', 'drag-away retains draft'); equal(snap(f.dataset), before, 'no mutation');
    equal(document.activeElement, name, 'focus remains'); key(name, 'Enter');
    equal(f.dataset.rows[0].values.name, '아직 편집 중', 'later normal commit still works');
  });
  test('secondary pointer actions on cancel retain their default behavior', f => {
    f.name().focus(); input(f.name(), '초안');
    const down = new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 2 });
    f.find('#reject').dispatchEvent(down); equal(down.defaultPrevented, false, 'secondary action not intercepted');
    equal(f.dataset.revision, 0, 'no business write'); equal(f.name().value, '초안', 'draft retained');
  });
  return results;
}
