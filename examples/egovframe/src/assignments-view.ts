// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import type { AssignmentsClient, AssignmentsOutcome } from './assignments-client.js';
import { mountAssignmentFiles } from './assignments-files.js';
import { mountAssignmentGrid } from './assignments-grid.js';
import { element, listen, trackTextInput } from './form-input.js';

const messages: Record<Exclude<AssignmentsOutcome, 'disposed'>, string> = {
  idle: '업무 배정표를 조회하세요.',
  ready: '서버 기준을 확인했습니다.',
  saved: '업무 배정표를 저장했습니다.',
  dirty: '미저장 수정이 있습니다. 저장하거나 변경을 취소하세요.',
  busy: '이전 요청이 끝난 뒤 다시 시도하세요.',
  invalid: '업무명과 예상 시간을 확인하세요.',
  unauthorized: '세션을 확인하고 다시 로그인하세요. 미저장 입력은 유지했습니다.',
  forbidden: '업무 배정표를 변경할 권한이 없습니다.',
  not_found: '서버에서 해당 업무를 찾지 못했습니다.',
  conflict: '서버 버전이 바뀌었습니다. 다시 조회한 뒤 변경을 검토하세요.',
  uncertain: '서버 응답을 확인하지 못했습니다. 저장하기 전에 다시 조회하세요.',
  refresh_required: '저장하기 전에 서버 값을 다시 조회하세요.',
  reconcile: '서버 값이 달라졌습니다. 아래 값과 현재 변경을 비교하세요.',
};

export function mountAssignments(root: HTMLElement, client: AssignmentsClient, onUnauthorized?: () => void) {
  const scope = new Scope();
  scope.add(() => client.dispose());
  const get = <T extends HTMLElement>(selector: string): T => element(root, selector);
  const searchForm = get<HTMLFormElement>('#assignments-search-form');
  const search = get<HTMLInputElement>('#assignments-search');
  const filter = get<HTMLButtonElement>('#assignments-filter');
  const save = get<HTMLButtonElement>('#assignments-save');
  const reload = get<HTMLButtonElement>('#assignments-reload');
  const discard = get<HTMLButtonElement>('#assignments-discard');
  const reconcile = get<HTMLButtonElement>('#assignments-reconcile');
  const status = get('#assignments-status');
  const results = get('#assignments-results');
  const count = get('#assignments-count');
  const comparison = get('#assignments-comparison');
  const remoteRows = get('#assignments-remote-rows');
  let applied = '';
  let searchDraft = '';
  let owner: string | undefined;
  const searchInput = trackTextInput(scope, search, complete => {
    if (complete) searchDraft = search.value;
    render();
  });
  const grid = mountAssignmentGrid(root, scope, updates => client.editMany(updates), render);
  const matching = () => {
    const rows = client.rows;
    const key = applied.toLowerCase();
    return key ? rows.filter(row => row.taskName.toLowerCase().includes(key) || String(row.id).includes(key)) : rows;
  };
  const files = mountAssignmentFiles(root, scope, client, {
    query: () => ({ text: applied, rows: matching() }),
    commitInput: () => !searchInput.composing && grid.commit(true),
    busyChanged: render,
    report,
  });
  const confirmLeave = (event: BeforeUnloadEvent): void => event.preventDefault();
  const dirty = (): boolean => client.dirty || client.saving || grid.changed;
  scope.add(() => window.removeEventListener('beforeunload', confirmLeave));

  function render(): void {
    const user = client.session()?.userId;
    if (user && owner && owner !== user) {
      grid.cancel();
      searchInput.endComposition();
      searchDraft = applied = '';
    }
    if (user) owner = user;
    else searchInput.endComposition();
    searchInput.sync(user ? searchDraft : '');
    const rows = client.rows;
    const shown = matching();
    results.hidden = !client.visible;
    searchForm.hidden = !client.visible;
    root.setAttribute('aria-busy', String(client.busy));
    const unsaved = dirty();
    root.dataset['unsaved'] = String(unsaved);
    if (unsaved) window.addEventListener('beforeunload', confirmLeave);
    else window.removeEventListener('beforeunload', confirmLeave);
    count.textContent = `전체 ${rows.length}건 · 표시 ${shown.length}건${unsaved ? ' · 미저장 수정 있음' : ''}`;
    grid.render(shown, client.canEdit);
    filter.disabled = !client.visible || searchInput.composing || grid.composing;
    save.disabled = !client.canSubmit || !(client.dirty || grid.changed) || grid.composing;
    reload.disabled = !client.canOpen || client.busy || grid.composing;
    discard.disabled = !(client.canDiscard || grid.changed || grid.hasError) || client.busy || grid.composing;
    comparison.hidden = !client.remote;
    reconcile.disabled = !client.remote || client.busy || grid.composing;
    const fragment = document.createDocumentFragment();
    for (const row of client.remote ?? []) {
      const item = document.createElement('li');
      item.textContent = `${row.id} · ${row.taskName} · ${row.estimatedHours ?? '미입력'} · 버전 ${row.version}`;
      fragment.append(item);
    }
    remoteRows.replaceChildren(fragment);
    files.render();
  }
  function report(outcome: AssignmentsOutcome): void {
    if (scope.disposed || outcome === 'disposed') return;
    root.dataset['assignmentsState'] = outcome;
    status.textContent = messages[outcome];
    if (outcome === 'unauthorized') onUnauthorized?.();
    render();
  }
  async function run(state: 'loading' | 'saving', action: () => Promise<AssignmentsOutcome>): Promise<void> {
    root.dataset['assignmentsState'] = state;
    status.textContent = state === 'loading' ? '업무 배정표를 조회하고 있습니다.' : '업무 배정표를 저장하고 있습니다.';
    const pending = action();
    render();
    report(await pending);
  }
  listen(scope, searchForm, 'submit', event => {
    event.preventDefault();
    if (searchInput.composing || !grid.commit(true)) return;
    applied = search.value.trim();
    render();
  });
  listen(scope, save, 'click', () => {
    if (client.canSubmit && grid.commit(true) && client.canSave) void run('saving', () => client.save());
  });
  listen(scope, reload, 'click', () => {
    if (client.canOpen && !client.busy && grid.commit(true)) void run('loading', () => client.refresh());
  });
  listen(scope, discard, 'click', () => {
    if (client.busy || grid.composing) return;
    grid.cancel();
    report(client.canDiscard ? client.discard() : 'ready');
  });
  listen(scope, reconcile, 'click', () => { if (grid.commit(true)) report(client.reconcile()); });
  report('idle');
  return {
    get dirty(): boolean { return dirty(); },
    activate(): void {
      render();
      if (!client.visible && client.canOpen && !client.busy) void run('loading', () => client.refresh());
    },
    render,
    lock(): void {
      if (client.canOpen) searchDraft = search.value;
      searchInput.endComposition();
      grid.lock();
      files.invalidate();
    },
    dispose: () => scope.dispose(),
  };
}
