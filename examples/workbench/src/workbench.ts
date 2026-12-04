// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { DatasetNotificationError } from '../../../packages/data/dist/index.js';
import type { Dataset, Row } from '../../../packages/data/dist/index.js';
import { createMembers, labels, validateMemberText } from './members.js';
import type { EditableColumn, Member } from './members.js';
import { TextDraft } from './text-draft.js';

interface FieldView {
  readonly key: EditableColumn;
  readonly input: HTMLInputElement;
  readonly message: HTMLElement;
  readonly draft: TextDraft;
}
interface RowView {
  readonly row: HTMLTableRowElement;
  readonly code: HTMLTableCellElement;
  readonly fields: readonly FieldView[];
  readonly state: HTMLTableCellElement;
  readonly remove: HTMLButtonElement;
  readonly release: () => void;
}
function listen(owner: Scope, target: EventTarget, name: string, handler: EventListener): void {
  target.addEventListener(name, handler);
  owner.add(() => target.removeEventListener(name, handler));
}
function text(target: HTMLElement, value: string): void {
  if (target.textContent !== value) target.textContent = value;
}

/** One bounded example, not a reusable Grid or a public framework component API. */
export function mountWorkbench(root: HTMLElement): { readonly dataset: Dataset<Member>; readonly dispose: () => void } {
  if (!root.id) throw new Error('Workbench root requires a unique id');
  const document = root.ownerDocument;
  const dataset = createMembers();
  const scope = new Scope();
  const views = new Map<string, RowView>();
  let serial = 3;
  let movingFocus = false;
  const element = <T extends HTMLElement>(selector: string): T => {
    const value = root.querySelector<T>(selector);
    if (!value) throw new Error(`Missing element: ${selector}`);
    return value;
  };
  const body = element<HTMLTableSectionElement>('#rows');
  const summary = element('#summary');
  const changes = element('#changes');
  const feedback = element('#feedback');
  const validation = element('#validation-summary');
  const add = element<HTMLButtonElement>('#add');
  const accept = element<HTMLButtonElement>('#accept');
  const reject = element<HTMLButtonElement>('#reject');
  const helpId = element('#edit-help').id;
  scope.add(() => { views.clear(); body.replaceChildren(); });

  const fields = (): FieldView[] => [...views.values()].flatMap(view => view.fields);
  const composing = (): boolean => fields().some(field => field.draft.composing);
  function focusWithoutCommit(target: HTMLElement): void {
    movingFocus = true;
    try { target.focus(); } finally { movingFocus = false; }
  }
  const focusFirst = (): void => focusWithoutCommit(body.querySelector<HTMLInputElement>('input') ?? add);
  function run(action: () => void): void {
    try { action(); }
    catch (error) {
      text(feedback, error instanceof DatasetNotificationError
        ? '값은 변경되었지만 알림 처리에 실패했습니다. 같은 작업을 재시도하지 말고 현재 값과 개발자 콘솔을 확인하세요.'
        : '처리 중 오류가 발생했습니다. 현재 값과 개발자 콘솔을 확인하세요.');
      feedback.dataset['error'] = 'true';
      console.error('Workbench action failed', error);
    } finally { render(); }
  }
  function announce(message: string): void {
    feedback.removeAttribute('data-error');
    text(feedback, message);
  }
  function createField(record: Row<Member>, key: EditableColumn, owner: Scope): { cell: HTMLTableCellElement; field: FieldView } {
    const cell = document.createElement('td');
    const input = document.createElement('input');
    const message = document.createElement('p');
    input.type = 'text';
    input.required = true;
    input.dataset['column'] = key;
    input.id = `${root.id}-${record.id}-${key}`;
    input.setAttribute('aria-label', `${record.values.code} ${labels[key]}`);
    message.id = `${input.id}-error`;
    message.className = 'field-error';
    message.hidden = true;
    const draft = new TextDraft(
      () => dataset.get(record.id).values[key],
      value => dataset.update(record.id, { [key]: value }),
      value => validateMemberText(key, value),
    );
    let commitOnEnd = false;
    listen(owner, input, 'compositionstart', () => { draft.beginComposition(); render(); });
    listen(owner, input, 'compositionend', () => {
      if (!draft.composing) return;
      draft.endComposition(input.value);
      const due = commitOnEnd || document.activeElement !== input;
      commitOnEnd = false;
      if (due) run(() => { draft.commit(); });
      else render();
    });
    listen(owner, input, 'input', event => {
      if (feedback.dataset['error'] !== 'true') text(feedback, '');
      if (event instanceof InputEvent && event.isComposing && !draft.composing) draft.beginComposition();
      draft.edit(input.value);
      render();
    });
    listen(owner, input, 'blur', () => {
      if (movingFocus) return;
      if (draft.composing) { commitOnEnd = true; return; }
      run(() => { draft.commit(); });
    });
    listen(owner, input, 'keydown', event => {
      if (!(event instanceof KeyboardEvent) || draft.composing || event.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        run(() => { draft.commit(); });
      } else if (event.key === 'Escape') {
        event.preventDefault();
        commitOnEnd = false;
        draft.reset();
        render();
        announce('이 칸의 입력 초안을 취소했습니다.');
      }
      // Tab keeps native browser navigation, even when the departing value is invalid.
    });
    cell.append(input, message);
    return { cell, field: { key, input, message, draft } };
  }
  function createRow(record: Row<Member>): RowView {
    const row = document.createElement('tr');
    const owner = new Scope();
    const release = scope.add(() => owner.dispose());
    const code = document.createElement('th');
    code.scope = 'row'; row.append(code);
    const rowFields: FieldView[] = [];
    for (const key of ['name', 'team'] as const) {
      const { cell, field } = createField(record, key, owner);
      row.append(cell); rowFields.push(field);
    }
    const state = document.createElement('td');
    const action = document.createElement('td');
    const remove = document.createElement('button');
    remove.type = 'button'; remove.textContent = '삭제';
    listen(owner, remove, 'click', () => run(() => {
      if (composing()) return;
      const inserted = dataset.get(record.id).state === 'inserted';
      dataset.remove(record.id);
      add.focus();
      announce(inserted ? '새 행 추가를 취소했습니다.' : '행을 삭제했습니다. 변경 취소로 복구할 수 있습니다.');
    }));
    action.append(remove); row.append(state, action); body.append(row);
    return { row, code, fields: rowFields, state, remove, release };
  }
  function render(): void {
    if (scope.disposed) return;
    const records = dataset.rows;
    const live = new Set(records.map(record => record.id));
    for (const [id, view] of views) {
      if (!live.has(id)) { view.release(); view.row.remove(); views.delete(id); }
    }
    for (const record of records) {
      let view = views.get(record.id);
      if (!view) { view = createRow(record); views.set(record.id, view); }
      text(view.code, record.values.code);
      view.remove.setAttribute('aria-label', `${record.values.code} 삭제`);
      for (const field of view.fields) {
        field.input.setAttribute('aria-label', `${record.values.code} ${labels[field.key]}`);
        if (!field.draft.composing && field.input.value !== field.draft.value) field.input.value = field.draft.value;
        const error = field.draft.error;
        field.input.setAttribute('aria-invalid', error === undefined ? 'false' : 'true');
        field.input.setAttribute('aria-describedby', error === undefined ? helpId : `${helpId} ${field.message.id}`);
        field.input.dataset['draft'] = String(field.draft.pending);
        text(field.message, error ?? '');
        field.message.hidden = error === undefined;
      }
      text(view.state, { clean: '원본', inserted: '추가', updated: '수정' }[record.state]);
      view.row.dataset['state'] = record.state;
    }
    records.forEach((record, index) => {
      const row = views.get(record.id)?.row;
      if (row && body.children[index] !== row) body.insertBefore(row, body.children[index] ?? null);
    });
    const all = fields();
    const pending = all.filter(field => field.draft.pending).length;
    const errors = all.filter(field => field.draft.error !== undefined).length;
    const busy = all.some(field => field.draft.composing);
    const delta = dataset.getChanges();
    text(summary, `${dataset.size}개 행 · 추가 ${delta.inserted.length} · 수정 ${delta.updated.length} · 삭제 ${delta.deleted.length}`);
    text(changes, JSON.stringify(delta, null, 2));
    text(validation, busy ? '문자 조합 중입니다. 조합을 마친 뒤 반영할 수 있습니다.'
      : `미반영 초안 ${pending}칸 · 입력 오류 ${errors}칸${errors ? ' — 오류를 수정하거나 변경을 취소하세요.' : ''}`);
    validation.dataset['error'] = String(errors > 0);
    add.disabled = busy;
    accept.disabled = busy || errors > 0 || !(dataset.dirty || pending > 0);
    reject.disabled = busy || !(dataset.dirty || pending > 0 || errors > 0);
    for (const view of views.values()) view.remove.disabled = busy;
  }

  listen(scope, add, 'click', () => run(() => {
    if (composing()) return;
    const id = dataset.insert({ code: `DEMO-${String(++serial).padStart(3, '0')}`, name: '새 구성원', team: '미지정' });
    views.get(id)?.fields[0]?.input.focus();
    announce('새 행을 추가했습니다. 아직 서버에 저장하지 않았습니다.');
  }));
  listen(scope, accept, 'click', () => run(() => {
    if (composing()) return;
    const all = fields();
    // Do not short-circuit: show every invalid draft before applying a valid one.
    const valid = all.map(field => field.draft.check()).every(Boolean);
    if (!valid) {
      const invalid = all.find(field => field.draft.error !== undefined);
      if (invalid) focusWithoutCommit(invalid.input);
      announce('입력 오류가 있어 로컬 확정을 하지 않았습니다.');
      return;
    }
    for (const field of all) field.draft.commit();
    dataset.acceptChanges();
    focusFirst();
    announce('현재 값을 로컬 원본으로 확정했습니다. 서버 저장은 하지 않았습니다.');
  }));
  // Pointer focus happens before click. Keep it on the editor until cancellation,
  // otherwise blur would transiently commit a draft that the user is discarding.
  // Do not cancel on pointerdown: dragging away must leave the draft untouched.
  listen(scope, reject, 'pointerdown', event => {
    if (event instanceof PointerEvent && event.button === 0 && !reject.disabled && !composing()) {
      event.preventDefault();
    }
  });
  listen(scope, reject, 'click', () => run(() => {
    if (composing()) return;
    for (const field of fields()) field.draft.reset();
    dataset.rejectChanges();
    render(); // A draft-only cancellation does not emit a Dataset notification.
    focusFirst();
    announce('입력 초안과 모든 미확정 변경을 취소했습니다.');
  }));
  scope.add(dataset.subscribe(render));
  render();
  return { dataset, dispose: () => scope.dispose() };
}
