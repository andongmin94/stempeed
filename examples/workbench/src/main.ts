// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { Dataset } from '../../../packages/data/dist/index.js';

interface Member { code: string; name: string; team: string; }
const dataset = new Dataset<Member>([
  { code: 'DEMO-001', name: '예시 구성원 A', team: '서비스운영' },
  { code: 'DEMO-002', name: '예시 구성원 B', team: '정보지원' },
  { code: 'DEMO-003', name: '예시 구성원 C', team: '행정지원' },
]);
const scope = new Scope();
function element<T extends HTMLElement>(selector: string): T {
  const value = document.querySelector<T>(selector);
  if (!value) throw new Error(`Missing element: ${selector}`);
  return value;
}
const body = element<HTMLTableSectionElement>('#rows');
const summary = element<HTMLElement>('#summary');
const changes = element<HTMLElement>('#changes');
const accept = element<HTMLButtonElement>('#accept');
const reject = element<HTMLButtonElement>('#reject');
const views = new Map<string, { row: HTMLTableRowElement; inputs: HTMLInputElement[]; state: HTMLTableCellElement; scope: Scope; release: () => void }>();
let serial = 3;

function listen(owner: Scope, target: EventTarget, name: string, handler: EventListener): void {
  target.addEventListener(name, handler);
  owner.add(() => target.removeEventListener(name, handler));
}
function render(): void {
  const live = new Set(dataset.rows.map(row => row.id));
  for (const [id, view] of views) {
    if (!live.has(id)) { view.release(); view.row.remove(); views.delete(id); }
  }
  for (const record of dataset.rows) {
    let view = views.get(record.id);
    if (!view) {
      const row = document.createElement('tr');
      const rowScope = new Scope();
      const release = scope.add(() => rowScope.dispose());
      const code = document.createElement('th');
      code.scope = 'row';
      code.textContent = record.values.code;
      row.append(code);
      const inputs: HTMLInputElement[] = [];
      for (const key of ['name', 'team'] as const) {
        const cell = document.createElement('td');
        const input = document.createElement('input');
        input.type = 'text';
        input.setAttribute('aria-label', `${record.values.code} ${key === 'name' ? '이름' : '부서'}`);
        input.value = record.values[key];
        let composing = false;
        const commit = (): void => dataset.update(record.id, { [key]: input.value });
        listen(rowScope, input, 'compositionstart', () => { composing = true; });
        listen(rowScope, input, 'compositionend', () => { composing = false; commit(); });
        listen(rowScope, input, 'input', event => {
          if (!composing && !(event instanceof InputEvent && event.isComposing)) commit();
        });
        cell.append(input); row.append(cell); inputs.push(input);
      }
      const state = document.createElement('td');
      const action = document.createElement('td');
      const remove = document.createElement('button');
      remove.type = 'button'; remove.textContent = '삭제';
      remove.setAttribute('aria-label', `${record.values.code} 삭제`);
      listen(rowScope, remove, 'click', () => {
        dataset.remove(record.id);
        element<HTMLButtonElement>('#add').focus();
      });
      action.append(remove); row.append(state, action);
      body.append(row);
      view = { row, inputs, state, scope: rowScope, release };
      views.set(record.id, view);
    }
    const values = [record.values.name, record.values.team];
    view.inputs.forEach((input, index) => {
      const value = values[index];
      if (value !== undefined && input.value !== value && document.activeElement !== input) input.value = value;
    });
    view.state.textContent = { clean: '원본', inserted: '추가', updated: '수정' }[record.state];
    view.row.dataset['state'] = record.state;
  }
  // Preserve original row ordering after rejecting deletions; do not move focused inputs unnecessarily.
  dataset.rows.forEach((record, index) => {
    const row = views.get(record.id)?.row;
    if (row && body.children[index] !== row) body.insertBefore(row, body.children[index] ?? null);
  });
  const delta = dataset.getChanges();
  summary.textContent = `${dataset.size}개 행 · 추가 ${delta.inserted.length} · 수정 ${delta.updated.length} · 삭제 ${delta.deleted.length}`;
  changes.textContent = JSON.stringify(delta, null, 2);
  accept.disabled = reject.disabled = !dataset.dirty;
}
listen(scope, element('#add'), 'click', () => {
  serial++;
  const id = dataset.insert({ code: `DEMO-${String(serial).padStart(3, '0')}`, name: '새 구성원', team: '미지정' });
  views.get(id)?.inputs[0]?.focus();
});
listen(scope, accept, 'click', () => dataset.acceptChanges());
listen(scope, reject, 'click', () => dataset.rejectChanges());
scope.add(dataset.subscribe(render));
listen(scope, window, 'beforeunload', () => scope.dispose());
render();
