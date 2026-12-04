// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '../../../packages/core/dist/index.js';
import type { AssignmentEdit, AssignmentPatch, AssignmentRow, AssignmentsClient, AssignmentsOutcome } from './assignments-client.js';
import { createAssignmentsWorkbook, parseAssignmentsWorkbook, type WorkbookIssue, type WorkbookRow } from './assignments-workbook.js';
import { element, listen } from './form-input.js';
import { maxWorkbookBytes } from './xlsx-package.js';

interface AssignmentFileActions {
  readonly query: () => { readonly text: string; readonly rows: readonly AssignmentRow[] };
  readonly commitInput: () => boolean;
  readonly busyChanged: () => void;
  readonly report: (outcome: AssignmentsOutcome) => void;
}

const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const importFields = [['taskName', 'B'], ['estimatedHours', 'C']] as const;
interface WorkbookRevision extends AssignmentEdit { readonly row: WorkbookRow }

export function mountAssignmentFiles(root: HTMLElement, scope: Scope, client: AssignmentsClient, actions: AssignmentFileActions) {
  const toolbar = element(root, '#assignments-files');
  const download = element<HTMLButtonElement>(toolbar, '#assignments-xlsx-download');
  const picker = element<HTMLInputElement>(toolbar, '#assignments-xlsx-file');
  const apply = element<HTMLButtonElement>(toolbar, '#assignments-xlsx-apply');
  const print = element<HTMLButtonElement>(toolbar, '#assignments-print');
  const status = element(toolbar, '#assignments-files-status');
  const issues = element(toolbar, '#assignments-files-issues');
  let pending: {
    session: ReturnType<AssignmentsClient['session']>;
    revisions: readonly WorkbookRevision[];
  } | undefined;
  let busy = false;
  let report: HTMLElement | undefined;
  let session = client.session();
  const sameSession = (): boolean => {
    const active = client.session();
    return !!session && active?.userId === session.userId && active.csrf === session.csrf;
  };

  function display(message: string, errors: readonly WorkbookIssue[] = []): void {
    status.textContent = message;
    const fragment = document.createDocumentFragment();
    for (const { cell, message } of errors) {
      const item = document.createElement('li');
      item.textContent = cell + ' · ' + message;
      fragment.append(item);
    }
    issues.replaceChildren(fragment);
    issues.hidden = !errors.length;
  }

  function removeReport(): void { report?.remove(); report = undefined; }
  listen(scope, window, 'afterprint', removeReport);
  scope.add(removeReport);

  function render(): void {
    if (!sameSession()) {
      pending = undefined;
      picker.value = '';
      display('');
      removeReport();
      session = client.session();
    }
    toolbar.hidden = !client.visible;
    picker.disabled = !client.canRefresh || !client.visible || busy;
    apply.disabled = !pending || !client.canSubmit || busy;
    download.disabled = print.disabled = !client.visible || client.busy || busy;
    toolbar.setAttribute('aria-busy', String(busy));
  }

  function invalidate(): void {
    pending = undefined;
    session = undefined;
    render();
  }

  function checkRevisions(rows: readonly WorkbookRow[], reviewed?: ReadonlyMap<number, AssignmentPatch>):
    { revisions: WorkbookRevision[]; errors: WorkbookIssue[] } {
    const visible = new Map(client.rows.map(row => [row.id, row]));
    const baseline = new Map(client.baselineRows.map(row => [row.id, row]));
    const revisions: WorkbookRevision[] = [];
    const errors: WorkbookIssue[] = [];
    for (const row of rows) {
      const current = visible.get(row.id);
      const original = baseline.get(row.id);
      if (!current || !original) {
        errors.push({ cell: 'A' + row.sheetRow, message: '현재 계정의 조회 범위에 이 배정 ID가 없습니다.' });
        continue;
      }
      if (row.version !== original.version) {
        errors.push({ cell: 'D' + row.sheetRow, message: '서버의 버전이 바뀌었습니다. 다시 내보낸 파일을 사용하세요.' });
        continue;
      }
      const patch: AssignmentPatch = {};
      for (const [field, column] of importFields) {
        if (reviewed && !Object.hasOwn(reviewed.get(row.id) ?? {}, field)) continue;
        const fromFile = row[field];
        if (fromFile === original[field] || fromFile === current[field]) continue;
        if (current[field] !== original[field]) {
          errors.push({ cell: column + row.sheetRow, message: '파일과 화면에서 같은 셀을 다르게 수정했습니다.' });
        } else Object.assign(patch, { [field]: fromFile });
      }
      if (Object.keys(patch).length) revisions.push({ id: row.id, row, patch });
    }
    return { revisions, errors };
  }

  async function preview(file: File): Promise<void> {
    pending = undefined;
    if (!sameSession() || !client.canRefresh || !actions.commitInput()) { render(); return; }
    if (!file.name.toLowerCase().endsWith('.xlsx') || file.size > maxWorkbookBytes) {
      display('1 MiB 이하의 .xlsx 파일을 선택하세요.');
      render();
      return;
    }
    busy = true;
    const started = session;
    const stillCurrent = (): boolean => !scope.disposed && sameSession() && session === started;
    display('XLSX 셀과 서버의 최신 배정표를 확인하고 있습니다.');
    render();
    try {
      let workbook;
      try {
        workbook = await parseAssignmentsWorkbook(await file.arrayBuffer());
      } catch (error) {
        if (stillCurrent()) display('파일을 읽을 수 없습니다. 내보낸 업무 배정표의 XLSX 형식을 확인하세요.');
        return;
      }
      if (!stillCurrent()) return;
      if (workbook.issues.length) {
        display('변경을 적용하지 않았습니다. 아래 셀을 수정하세요.', workbook.issues);
        return;
      }
      if (!actions.commitInput()) {
        display('편집 중인 입력을 확인한 뒤 파일을 다시 선택하세요.');
        return;
      }
      const refresh = client.refresh();
      actions.busyChanged();
      const outcome = await refresh;
      if (!stillCurrent()) return;
      actions.report(outcome);
      if (outcome !== 'ready' || !client.canSubmit) {
        if (stillCurrent()) display('서버의 최신 배정표를 확인한 뒤 파일을 다시 선택하세요.');
        return;
      }
      const { revisions, errors } = checkRevisions(workbook.rows);
      if (errors.length) {
        display('변경을 적용하지 않았습니다. 아래 셀을 확인하세요.', errors);
      } else if (!revisions.length) {
        display('적용할 변경이 없습니다.');
      } else {
        pending = { session: started, revisions };
        display(revisions.length + '건의 변경을 확인했습니다. 적용 후 배정표 저장을 눌러 서버에 저장하세요.');
      }
    } finally {
      busy = false;
      if (!scope.disposed) actions.busyChanged();
    }
  }

  listen(scope, picker, 'change', () => {
    const file = picker.files?.[0];
    picker.value = '';
    if (file && !picker.disabled) void preview(file);
  });
  listen(scope, apply, 'click', () => {
    if (!pending || pending.session !== session || !sameSession() || !client.canSubmit || !actions.commitInput()) return;
    const previous = pending;
    pending = undefined;
    const reviewed = new Map(previous.revisions.map(({ id, patch }) => [id, patch]));
    const { revisions, errors } = checkRevisions(previous.revisions.map(edit => edit.row), reviewed);
    if (errors.length || !client.editMany(revisions)) {
      display('변경을 적용하지 않았습니다. 파일을 다시 확인하세요.', errors);
      render();
      return;
    }
    display(revisions.length ? revisions.length + '건을 배정표에 적용했습니다. 배정표 저장을 눌러 서버에 저장하세요.'
      : '적용할 변경이 없습니다.');
    actions.report(client.dirty ? 'dirty' : 'ready');
  });

  async function withCurrentScope(output: () => void): Promise<void> {
    if (busy || !client.visible || !client.canRefresh || !sameSession() || !actions.commitInput()) return;
    const started = session;
    const stillCurrent = (): boolean => !scope.disposed && sameSession() && session === started;
    busy = true;
    try {
      const refresh = client.refresh();
      actions.busyChanged();
      const outcome = await refresh;
      if (!stillCurrent()) return;
      actions.report(outcome === 'ready' && client.dirty ? 'dirty' : outcome);
      if (outcome === 'ready' && stillCurrent() && client.canSubmit) output();
    } finally {
      busy = false;
      if (!scope.disposed) actions.busyChanged();
    }
  }

  function downloadWorkbook(): void {
    try {
      const url = URL.createObjectURL(new Blob([createAssignmentsWorkbook(actions.query().rows)], { type: mime }));
      const link = document.createElement('a');
      link.href = url;
      link.download = '업무-배정표.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch {
      display('조회 결과의 XLSX 파일을 만들지 못했습니다.');
    }
  }

  function printReport(): void {
    const { text, rows } = actions.query();
    removeReport();
    report = document.createElement('section');
    report.className = 'assignments-print';
    const heading = document.createElement('h1');
    heading.textContent = '업무 배정표';
    const summary = document.createElement('p');
    summary.textContent = '검색: ' + (text || '전체') + ' · ' + rows.length + '건' +
      (client.dirty ? ' · 미저장 수정 포함' : '');
    const table = document.createElement('table');
    const header = table.createTHead().insertRow();
    for (const label of ['배정 ID', '업무명', '예상 시간']) {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = label;
      header.append(th);
    }
    const data = table.createTBody();
    for (const row of rows) {
      const tr = data.insertRow();
      for (const value of [String(row.id), row.taskName, row.estimatedHours?.toString() ?? '미입력']) {
        tr.insertCell().textContent = value;
      }
    }
    report.append(heading, summary, table);
    document.body.append(report);
    window.print();
  }

  listen(scope, download, 'click', () => { void withCurrentScope(downloadWorkbook); });
  listen(scope, print, 'click', () => { void withCurrentScope(printReport); });
  return { render, invalidate };
}

