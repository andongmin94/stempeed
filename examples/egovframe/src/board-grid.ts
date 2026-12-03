// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '../../../packages/core/dist/index.js';
import { encodeGridText, GridSelection } from './grid-controls.js';
import { listen } from './form-input.js';

/** The board's read-only cells use the same rectangle and TSV conventions as the assignment editor. */
export function mountBoardGrid(scope: Scope, body: HTMLTableSectionElement) {
  const table = body.closest('table');
  if (!table) throw new Error('Missing board table');
  table.setAttribute('role', 'grid');
  table.setAttribute('aria-multiselectable', 'true');
  const help = document.createElement('p');
  help.id = 'board-grid-help';
  help.textContent = '방향키로 셀 이동, Shift와 방향키로 범위 선택, Ctrl+C로 복사.';
  table.parentElement?.before(help);
  table.setAttribute('aria-describedby', help.id);
  const selection = new GridSelection(6);
  const paint = (focus: boolean): void => {
    const { row, column } = selection.active;
    const { top, left, bottom, right } = selection.bounds;
    for (const tr of body.rows) {
      for (const cell of tr.cells) {
        const index = tr.sectionRowIndex;
        const current = index === row && cell.cellIndex === column;
        const button = cell.querySelector('button');
        const target = button && !button.disabled ? button : cell;
        cell.tabIndex = target === cell && current ? 0 : -1;
        if (button) button.tabIndex = current && !button.disabled ? 0 : -1;
        cell.setAttribute('aria-selected', String(index >= top && index <= bottom && cell.cellIndex >= left && cell.cellIndex <= right));
        if (current && focus) target.focus();
      }
    }
  };
  listen(scope, body, 'click', event => {
    const cell = event.target instanceof Element ? event.target.closest('td') : null;
    const row = cell?.parentElement;
    if (!cell || !(row instanceof HTMLTableRowElement)) return;
    selection.select({ row: row.sectionRowIndex, column: cell.cellIndex }, event instanceof MouseEvent && event.shiftKey);
    paint(true);
  });
  listen(scope, body, 'keydown', event => {
    if (event instanceof KeyboardEvent && selection.move(event, body.rows.length, body.rows.length)) {
      event.preventDefault();
      paint(true);
    }
  });
  listen(scope, body, 'copy', event => {
    if (!(event instanceof ClipboardEvent) || !event.clipboardData || !body.contains(document.activeElement)) return;
    if (!window.getSelection()?.isCollapsed) return;
    const { top, left, bottom, right } = selection.bounds;
    const values = Array.from(body.rows).slice(top, bottom + 1).map(row =>
      Array.from(row.cells).slice(left, right + 1).map(cell => cell.textContent ?? ''));
    event.clipboardData.setData('text/plain', encodeGridText(values));
    event.preventDefault();
  });
  return {
    render() {
      if (selection.active.row >= body.rows.length || selection.bounds.bottom >= body.rows.length)
        selection.select({ row: 0, column: 0 });
      paint(false);
    },
  };
}
