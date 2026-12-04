// SPDX-License-Identifier: Apache-2.0
export interface GridPosition { readonly row: number; readonly column: number; }

export class GridSelection {
  #active: GridPosition = { row: 0, column: 0 };
  #anchor = this.#active;

  constructor(readonly columnCount: number) {}
  get active(): GridPosition { return this.#active; }
  get bounds(): { top: number; bottom: number; left: number; right: number } {
    const { row, column } = this.#active;
    const anchor = this.#anchor;
    return { top: Math.min(row, anchor.row), bottom: Math.max(row, anchor.row),
      left: Math.min(column, anchor.column), right: Math.max(column, anchor.column) };
  }
  select(position: GridPosition, extend = false): void {
    this.#active = position;
    if (!extend) this.#anchor = position;
  }
  move(event: KeyboardEvent, rowCount: number, pageRows: number): boolean {
    if (!rowCount || event.altKey || event.isComposing) return false;
    let { row, column } = this.#active;
    const all = event.ctrlKey || event.metaKey;
    switch (event.key) {
      case 'ArrowUp': row = all ? 0 : row - 1; break;
      case 'ArrowDown': row = all ? rowCount - 1 : row + 1; break;
      case 'ArrowLeft': column = all ? 0 : column - 1; break;
      case 'ArrowRight': column = all ? this.columnCount - 1 : column + 1; break;
      case 'Home': column = 0; if (all) row = 0; break;
      case 'End': column = this.columnCount - 1; if (all) row = rowCount - 1; break;
      case 'PageUp': row -= pageRows; break;
      case 'PageDown': row += pageRows; break;
      default: return false;
    }
    this.select({ row: Math.max(0, Math.min(rowCount - 1, row)),
      column: Math.max(0, Math.min(this.columnCount - 1, column)) }, event.shiftKey);
    return true;
  }
}

export function encodeGridText(matrix: readonly (readonly string[])[]): string {
  return matrix.map(row => row.map(value => (row.length === 1 && !value) || /["\t\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value).join('\t')).join('\r\n');
}

/** Accept rectangular TSV, including the CSV quoting convention used by spreadsheets. */
export function decodeGridText(text: string): string[][] | undefined {
  const matrix: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let closed = false;
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[index + 1] === '"') { cell += '"'; index++; }
      else { quoted = false; closed = true; }
      continue;
    }
    if (char === '\t' || char === '\n' || char === '\r') {
      row.push(cell);
      cell = '';
      closed = false;
      if (char !== '\t') {
        if (char === '\r' && text[index + 1] === '\n') index++;
        matrix.push(row); row = [];
      }
      continue;
    }
    if (closed) return undefined;
    if (char === '"' && !cell) quoted = true;
    else cell += char;
  }
  if (quoted) return undefined;
  if (row.length || cell || closed || !matrix.length) matrix.push([...row, cell]);
  return matrix.every(item => item.length === matrix[0]?.length) ? matrix : undefined;
}
