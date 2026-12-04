// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '../../../packages/core/dist/index.js';
import type { AssignmentRow } from './assignments-client.js';
import { element, isCompositionKey, listen, parseIntegerInput, showInputError, textError, textareaValue, trackTextInput } from './form-input.js';
import { decodeGridText, encodeGridText, GridSelection } from './grid-controls.js';

type Patch = Partial<Pick<AssignmentRow, 'taskName' | 'estimatedHours'>>;
interface Edit { readonly id: number; readonly patch: Patch; }
interface RowView { readonly row: HTMLDivElement; readonly cells: HTMLDivElement[]; readonly text: HTMLSpanElement[]; }
interface Draft { readonly id: number; readonly column: number; readonly initial: string; }
const overscan = 4;
const columns = ['taskName', 'estimatedHours'] as const;
const labels = ['업무명', '예상 시간'] as const;

function display(row: AssignmentRow, column: number): string {
  return column === 0 ? row.taskName : String(row.estimatedHours ?? '');
}
function parse(value: string, column: number): { patch: Patch } | { error: string } {
  if (column === 0) {
    const error = textError(value, '업무명', 80);
    return error ? { error } : { patch: { taskName: value } };
  }
  const hours = parseIntegerInput(value, 0, 999, true);
  return hours === undefined ? { error: '예상 시간은 0~999의 정수로 입력하거나 비워 두세요.' } : { patch: { estimatedHours: hours } };
}

/** A two-column editing adapter over the shared focus, rectangle and TSV rules. */
export function mountAssignmentGrid(root: HTMLElement, scope: Scope,
  edit: (updates: readonly Edit[]) => boolean, changed: () => void) {
  const grid = element<HTMLDivElement>(root, '#assignments-grid');
  const header = element<HTMLDivElement>(root, '.assignments-header');
  const viewport = element<HTMLDivElement>(root, '#assignments-viewport');
  const canvas = element<HTMLDivElement>(root, '#assignments-rows');
  const currentRow = element(root, '#assignments-current-row');
  const error = element(root, '#assignments-error');
  const field = document.createElement('textarea');
  field.id = 'assignments-cell-input';
  field.className = 'assignments-cell-input';
  field.rows = 1;
  const views = new Map<number, RowView>();
  const selection = new GridSelection(columns.length);
  let rowHeight = readRowHeight();
  let rows: readonly AssignmentRow[] = [];
  let indexes = new Map<number, number>();
  let activeId: number | undefined;
  let editable = false;
  let draft: Draft | undefined;
  let deferredBlur = false;
  let attempted = false;
  const input = trackTextInput(scope, field, complete => {
    if (complete && deferredBlur) { deferredBlur = false; commit(); }
    else if (complete && attempted && draft) showInputError(field, error, fieldIssue());
    changed();
  });

  function fieldIssue(): string {
    if (!draft) return '';
    const result = parse(field.value, draft.column);
    return 'error' in result ? result.error : '';
  }
  function setError(message: string): void { showInputError(field, error, message); }
  function pasteError(message: string): void { setError(message); changed(); }
  function readRowHeight(): number {
    // The header and body rows share a CSS height, including when this work tab is hidden.
    return Number.parseFloat(getComputedStyle(header).height);
  }
  function layout(): void {
    const height = readRowHeight();
    if (height > 0 && height !== rowHeight) {
      const top = viewport.scrollTop;
      const atEnd = top > 0 && rows.length * rowHeight - viewport.clientHeight - top < 1;
      const firstRow = top / rowHeight;
      rowHeight = height;
      const canvasHeight = rows.length * height;
      canvas.style.height = `${canvasHeight}px`;
      viewport.scrollTop = atEnd ? canvasHeight - viewport.clientHeight : firstRow * height;
    }
    paint();
  }
  function pageRows(): number { return Math.max(1, Math.floor(viewport.clientHeight / rowHeight)); }
  function cellId(id: number, column: number): string { return `assignments-cell-${id}-${columns[column]}`; }
  function createRow(record: AssignmentRow): RowView {
    const row = document.createElement('div');
    row.className = 'assignments-row';
    row.role = 'row';
    row.dataset['assignmentId'] = String(record.id);
    const cells = columns.map((name, column) => {
      const cell = document.createElement('div');
      cell.role = 'gridcell';
      cell.id = cellId(record.id, column);
      cell.dataset['column'] = name;
      cell.setAttribute('aria-colindex', String(column + 1));
      row.append(cell);
      return cell;
    });
    const text = cells.map(cell => {
      const span = document.createElement('span');
      cell.append(span);
      return span;
    });
    return { row, cells, text };
  }
  function paint(): void {
    canvas.style.height = `${rows.length * rowHeight}px`;
    const offset = Math.floor(viewport.scrollTop / rowHeight);
    const start = Math.max(0, offset - overscan);
    const end = Math.min(rows.length, offset + pageRows() + overscan + 1);
    const rendered = new Set<number>();
    for (let index = start; index < end; index++) rendered.add(index);
    if (rows[selection.active.row]) rendered.add(selection.active.row);
    const editingIndex = draft === undefined ? undefined : indexes.get(draft.id);
    if (editingIndex !== undefined) rendered.add(editingIndex);
    for (const [id, view] of views) {
      const index = indexes.get(id);
      if (index === undefined || !rendered.has(index)) { view.row.remove(); views.delete(id); }
    }
    const range = selection.bounds;
    let position = 0;
    for (const index of [...rendered].sort((a, b) => a - b)) {
      const record = rows[index]!;
      const view = views.get(record.id) ?? createRow(record);
      views.set(record.id, view);
      const current = canvas.children[position++];
      if (current !== view.row) canvas.insertBefore(view.row, current ?? null);
      view.row.setAttribute('aria-rowindex', String(index + 2));
      view.row.style.top = `${index * rowHeight}px`;
      view.cells.forEach((cell, column) => {
        const text = view.text[column]!;
        const value = display(record, column);
        if (text.textContent !== value) text.textContent = value;
        const selected = index >= range.top && index <= range.bottom && column >= range.left && column <= range.right;
        cell.setAttribute('aria-selected', String(selected));
        cell.setAttribute('aria-readonly', String(!editable));
        cell.dataset['active'] = String(index === selection.active.row && column === selection.active.column);
        const editing = editable && draft?.id === record.id && draft.column === column;
        text.hidden = editing;
        if (editing && field.parentElement !== cell) cell.append(field);
      });
    }
    if (!editable && field.isConnected) field.remove();
    const active = rows[selection.active.row];
    if (active) {
      activeId = active.id;
      grid.setAttribute('aria-activedescendant', cellId(active.id, selection.active.column));
    }
    else grid.removeAttribute('aria-activedescendant');
    const rowSummary = active ? `선택한 업무 ${active.id}번 · 버전 ${active.version}` : '';
    if (currentRow.textContent !== rowSummary) currentRow.textContent = rowSummary;
    grid.setAttribute('aria-rowcount', String(rows.length + 1));
  }

  function reveal(): void {
    const top = selection.active.row * rowHeight;
    const bottom = top + rowHeight;
    const current = viewport.scrollTop;
    if (top < current) viewport.scrollTop = top;
    else if (bottom > current + viewport.clientHeight) viewport.scrollTop = bottom - viewport.clientHeight;
    paint();
  }
  function clearDraft(): void {
    draft = undefined;
    deferredBlur = attempted = false;
    input.endComposition();
    field.remove();
    field.value = '';
    setError('');
    paint();
  }
  function commit(focusInvalid = false): boolean {
    if (!draft) return true;
    if (!editable || input.composing) return false;
    if (field.value !== draft.initial) {
      const parsed = parse(field.value, draft.column);
      if ('error' in parsed || !edit([{ id: draft.id, patch: parsed.patch }])) {
        attempted = true;
        setError('error' in parsed ? parsed.error : '수정할 수 없는 셀입니다.');
        if (focusInvalid) field.focus();
        changed();
        return false;
      }
    }
    clearDraft();
    changed();
    return true;
  }
  function begin(): void {
    const { row, column } = selection.active;
    const record = rows[row];
    if (!editable || !record) return;
    const newDraft = !draft;
    if (newDraft) {
      const initial = textareaValue(display(record, column));
      draft = { id: record.id, column, initial };
      field.value = initial;
      if (column === 0) field.maxLength = 80;
      else field.removeAttribute('maxlength');
      field.inputMode = column === 0 ? 'text' : 'numeric';
      field.setAttribute('aria-label', `${record.id}번 ${labels[column]}`);
      setError('');
    }
    reveal();
    field.focus();
    if (newDraft) field.select();
    changed();
  }
  function choose(event: MouseEvent): void {
    const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-column]') : null;
    if (!cell || field.contains(event.target as Node)) return;
    const id = Number(cell.parentElement?.dataset['assignmentId']);
    const row = indexes.get(id);
    if (row === undefined || !commit(true)) return;
    const hadError = !error.hidden;
    setError('');
    selection.select({ row, column: cell.dataset['column'] === 'taskName' ? 0 : 1 }, event.shiftKey);
    grid.focus({ preventScroll: true });
    reveal();
    if (hadError) changed();
  }
  listen(scope, grid, 'click', event => { if (event instanceof MouseEvent) choose(event); });
  listen(scope, grid, 'dblclick', event => {
    const target = event.target;
    if (!(target instanceof Element) || field.contains(target)) return;
    const cell = target.closest('[data-column]');
    if (cell?.id === grid.getAttribute('aria-activedescendant')) begin();
  });
  listen(scope, grid, 'keydown', event => {
    if (!(event instanceof KeyboardEvent) || event.target === field || isCompositionKey(event, input.composing)) return;
    if ((event.key === 'Enter' || event.key === 'F2') && rows.length) { event.preventDefault(); begin(); return; }
    if (!commit(true)) return;
    if (selection.move(event, rows.length, pageRows())) { event.preventDefault(); reveal(); }
  });
  listen(scope, field, 'keydown', event => {
    if (!(event instanceof KeyboardEvent) || isCompositionKey(event, input.composing)) return;
    if (event.key === 'Escape') {
      event.preventDefault(); clearDraft(); grid.focus({ preventScroll: true }); reveal(); changed();
    } else if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (commit(true)) { grid.focus({ preventScroll: true }); reveal(); }
    } else if (event.key === 'Tab') {
      const { row, column } = selection.active;
      const next = row * columns.length + column + (event.shiftKey ? -1 : 1);
      if (!commit(true)) { event.preventDefault(); return; }
      grid.focus({ preventScroll: true });
      if (next >= 0 && next < rows.length * columns.length) {
        event.preventDefault();
        selection.select({ row: Math.floor(next / columns.length), column: next % columns.length });
        reveal();
      }
    }
  });
  listen(scope, field, 'blur', event => {
    const next = event instanceof FocusEvent ? event.relatedTarget : null;
    // Work-tab and theme navigation leave the input mounted with its draft and selection.
    if (field.closest('[hidden]') || (next instanceof Element &&
        next.closest('[data-work-tab], [data-open-work], [data-close-work], #screen-theme'))) return;
    if (input.composing) deferredBlur = true;
    else if (editable) commit();
  });
  listen(scope, grid, 'copy', event => {
    if (!(event instanceof ClipboardEvent) || event.target === field || !event.clipboardData || !rows.length) return;
    const { top, bottom, left, right } = selection.bounds;
    const matrix = rows.slice(top, bottom + 1).map(row => columns.slice(left, right + 1).map((_, offset) => display(row, left + offset)));
    event.clipboardData.setData('text/plain', encodeGridText(matrix));
    event.preventDefault();
  });
  listen(scope, grid, 'paste', event => {
    if (!(event instanceof ClipboardEvent) || event.target === field || !editable || !rows.length ||
        !event.clipboardData?.types.includes('text/plain')) return;
    const { top, left } = selection.bounds;
    const matrix = decodeGridText(event.clipboardData.getData('text/plain'));
    event.preventDefault();
    if (!matrix?.[0] || top + matrix.length > rows.length || left + matrix[0].length > columns.length) {
      pasteError('붙여넣을 표의 범위나 형식을 확인하세요.');
      return;
    }
    const updates: Edit[] = [];
    for (const [row, cells] of matrix.entries()) {
      const patch: Patch = {};
      for (const [column, value] of cells.entries()) {
        const parsed = parse(value, left + column);
        if ('error' in parsed) { pasteError(parsed.error); return; }
        Object.assign(patch, parsed.patch);
      }
      updates.push({ id: rows[top + row]!.id, patch });
    }
    if (!commit(true)) return;
    if (!edit(updates)) { pasteError('붙여넣을 수 없는 셀이 있습니다.'); return; }
    setError('');
    selection.select({ row: top, column: left });
    selection.select({ row: top + (matrix.length - 1), column: left + (matrix[0].length - 1) }, true);
    changed(); reveal();
  });
  listen(scope, viewport, 'scroll', paint);
  const observer = new ResizeObserver(layout);
  observer.observe(header);
  observer.observe(viewport);
  scope.add(() => observer.disconnect());
  return {
    get changed(): boolean { return draft !== undefined && field.value !== draft.initial; },
    get composing(): boolean { return input.composing; },
    get hasError(): boolean { return !error.hidden; },
    commit,
    cancel: clearDraft,
    lock(): void { input.endComposition(); deferredBlur = false; commit(); },
    render(next: readonly AssignmentRow[], allowEdit: boolean): void {
      const identityChanged = next.length !== rows.length || next.some((row, index) => row.id !== rows[index]?.id);
      if (identityChanged) {
        indexes = new Map(next.map((record, index) => [record.id, index]));
        const id = draft?.id ?? activeId;
        const row = id === undefined ? undefined : indexes.get(id);
        selection.select({ row: row ?? 0, column: selection.active.column });
      }
      rows = next;
      editable = allowEdit;
      paint();
    },
  };
}
