// SPDX-License-Identifier: Apache-2.0
// Runs on a served board-list page. Synthetic volume and IME tests use the real browser DOM.
export async function exerciseAssignmentsGrid() {
  let stage = 'setup';
  let checks = 0;
  let scope;
  const theme = document.querySelector('#screen-theme');
  const originalTheme = theme.value;
  const fixture = document.createElement('section');
  fixture.innerHTML = '<p id="assignments-error" hidden></p><p id="assignments-current-row"></p>' +
    '<div id="assignments-grid" role="grid" tabindex="0"><div class="assignments-header" role="row">' +
    '<div role="columnheader">업무명</div><div role="columnheader">예상 시간</div></div>' +
    '<div id="assignments-viewport" role="presentation">' +
    '<div id="assignments-rows" role="rowgroup"></div></div></div>';
  const styles = document.createElement('link');
  styles.rel = 'stylesheet';
  styles.href = '/assignments.css';
  const get = selector => fixture.querySelector(selector);
  const verify = condition => { if (!condition) throw new Error(stage); checks++; };
  const key = (target, name, options = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options }));
  const clipboard = (target, event, text) => {
    const data = new DataTransfer();
    if (text !== undefined) data.setData('text/plain', text);
    target.dispatchEvent(new ClipboardEvent(event, { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  };
  const input = (target, value, isComposing = false) => {
    target.value = value;
    target.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing }));
  };
  const settleLayout = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const setTheme = value => {
    theme.value = value;
    theme.dispatchEvent(new Event('change', { bubbles: true }));
  };
  try {
    const loaded = new Promise((resolve, reject) => { styles.onload = resolve; styles.onerror = reject; });
    document.head.append(styles);
    document.body.prepend(fixture);
    await loaded;
    const [{ Scope }, { mountAssignmentGrid }] = await Promise.all([
      import('/packages/core/dist/index.js'), import('/examples/egovframe/dist/assignments-grid.js'),
    ]);
    scope = new Scope();
    const total = 5000;
    const rows = Array.from({ length: total }, (_, index) => ({ id: index + 1, taskName: `업무 ${index + 1}`, estimatedHours: null, version: '0' }));
    const start = performance.now();
    let mutations = 0;
    const widget = mountAssignmentGrid(fixture, scope, edits => {
      for (const { id, patch } of edits) Object.assign(rows[id - 1], patch);
      mutations++;
      return true;
    }, () => widget.render(rows, true));
    widget.render(rows, true);
    const grid = get('#assignments-grid');
    const viewport = get('#assignments-viewport');
    const canvas = get('#assignments-rows');
    const rendered = [canvas.children.length];
    stage = 'virtual_grid';
    verify(grid.getAttribute('aria-rowcount') === String(total + 1) && rendered[0] < 24);
    grid.focus();
    key(grid, 'End', { ctrlKey: true });
    verify(grid.getAttribute('aria-activedescendant') === `assignments-cell-${total}-estimatedHours` && viewport.scrollTop > 0);
    verify(get('#assignments-current-row').textContent === `선택한 업무 ${total}번 · 버전 0`);
    rendered.push(canvas.children.length);
    key(grid, 'Home', { ctrlKey: true });
    key(grid, 'ArrowRight', { shiftKey: true });
    key(grid, 'ArrowDown', { shiftKey: true });
    stage = 'clipboard_rectangle';
    verify(clipboard(grid, 'copy') === '업무 1\t\r\n업무 2\t');
    clipboard(grid, 'paste', '첫째 변경\t18\r\n둘째 변경\t1000');
    verify(mutations === 0 && rows[0].taskName === '업무 1' && rows[1].taskName === '업무 2' && !get('#assignments-error').hidden);
    clipboard(grid, 'paste', '첫째 변경\t18\r\n둘째 변경\t');
    verify(mutations === 1 && rows[0].taskName === '첫째 변경' && rows[0].estimatedHours === 18 && rows[1].estimatedHours === null);
    verify(clipboard(grid, 'copy') === '첫째 변경\t18\r\n둘째 변경\t');
    stage = 'native_cell_validation';
    key(grid, 'Home', { ctrlKey: true });
    key(grid, 'ArrowRight');
    key(grid, 'F2');
    const duration = get('#assignments-cell-input');
    input(duration, '3.5');
    key(duration, 'Enter');
    verify(document.activeElement === duration && duration.getAttribute('aria-invalid') === 'true' && rows[0].estimatedHours === 18);
    key(duration, 'Escape');
    verify(document.activeElement === grid && !get('#assignments-cell-input') && rows[0].estimatedHours === 18);
    stage = 'composition_across_virtual_scroll';
    key(grid, 'Home', { ctrlKey: true });
    key(grid, 'Enter');
    const editor = get('#assignments-cell-input');
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    input(editor, '조합ㅎ', true);
    editor.setSelectionRange(2, 3, 'backward');
    viewport.scrollTop = 10000;
    viewport.dispatchEvent(new Event('scroll'));
    rendered.push(canvas.children.length);
    verify(viewport.scrollTop >= 10000 && Math.max(...rendered) < 24);
    verify(document.activeElement === editor && editor === get('#assignments-cell-input') && editor.value === '조합ㅎ' &&
      editor.selectionStart === 2 && editor.selectionEnd === 3 && widget.composing);
    key(editor, 'Enter', { isComposing: true });
    verify(mutations === 1 && rows[0].taskName === '첫째 변경');
    editor.value = '조합한 업무';
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '업무' }));
    key(editor, 'Enter');
    verify(document.activeElement === grid && rows[0].taskName === '조합한 업무' && mutations === 2 && viewport.scrollTop === 0);

    stage = 'tab_focus_preserves_native_draft';
    key(grid, 'Enter');
    const draft = get('#assignments-cell-input');
    input(draft, '저장 전 업무');
    draft.setSelectionRange(1, 3, 'backward');
    for (const attribute of ['data-work-tab', 'data-open-work', 'data-close-work']) {
      const button = document.createElement('button');
      button.setAttribute(attribute, 'board');
      fixture.prepend(button);
      button.focus();
      draft.focus();
      verify(get('#assignments-cell-input') === draft && mutations === 2 && draft.value === '저장 전 업무' &&
        draft.selectionStart === 1 && draft.selectionEnd === 3 && draft.selectionDirection === 'backward');
      button.remove();
    }
    grid.focus();
    verify(!get('#assignments-cell-input') && rows[0].taskName === '저장 전 업무' && mutations === 3);

    stage = 'nontext_clipboard_preserves_hours';
    key(grid, 'Home', { ctrlKey: true });
    key(grid, 'ArrowRight');
    const image = new DataTransfer();
    image.items.add(new File(['fixture'], 'not-a-cell.png', { type: 'image/png' }));
    const pasteImage = new ClipboardEvent('paste', { clipboardData: image, bubbles: true, cancelable: true });
    grid.dispatchEvent(pasteImage);
    verify(!pasteImage.defaultPrevented && rows[0].estimatedHours === 18 && mutations === 3);
    clipboard(grid, 'paste', '');
    verify(rows[0].estimatedHours === null && mutations === 4);

    stage = 'virtual_geometry_at_both_densities';
    const header = get('.assignments-header');
    const publicHeight = header.getBoundingClientRect().height;
    verify(document.documentElement.dataset.theme === 'public' && canvas.clientHeight === publicHeight * total);
    viewport.scrollTop = publicHeight * 3000;
    await settleLayout();
    theme.focus();
    setTheme('office');
    await settleLayout();
    const officeHeight = header.getBoundingClientRect().height;
    const row = get('[aria-rowindex="3002"]');
    verify(officeHeight < publicHeight && canvas.clientHeight === officeHeight * total && canvas.children.length < 24);
    verify(document.activeElement === theme && grid.getAttribute('aria-activedescendant') === 'assignments-cell-1-estimatedHours');
    verify(Math.abs(viewport.scrollTop / officeHeight - 3000) < 1 &&
      Math.abs(row.getBoundingClientRect().y - viewport.getBoundingClientRect().y) < 1 &&
      row.getBoundingClientRect().height === officeHeight);
    grid.focus();
    key(grid, 'End', { ctrlKey: true });
    const last = get(`[aria-rowindex="${total + 1}"]`);
    verify(grid.getAttribute('aria-activedescendant') === `assignments-cell-${total}-estimatedHours` &&
      Math.abs(last.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom) < 1);
    setTheme('public');
    await settleLayout();
    verify(document.activeElement === grid && canvas.clientHeight === publicHeight * total &&
      grid.getAttribute('aria-activedescendant') === `assignments-cell-${total}-estimatedHours` &&
      Math.abs(last.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom) < 1);
    stage = 'theme_change_while_grid_hidden';
    theme.focus();
    fixture.hidden = true;
    await settleLayout();
    setTheme('office');
    await settleLayout();
    fixture.hidden = false;
    widget.render(rows, true);
    await settleLayout();
    verify(canvas.clientHeight === officeHeight * total &&
      grid.getAttribute('aria-activedescendant') === `assignments-cell-${total}-estimatedHours` &&
      Math.abs(last.getBoundingClientRect().bottom - viewport.getBoundingClientRect().bottom) < 1);
    stage = 'clipboard_single_column_blank';
    key(grid, 'Home', { ctrlKey: true });
    key(grid, 'ArrowRight');
    clipboard(grid, 'paste', '7');
    key(grid, 'ArrowDown', { shiftKey: true });
    const hours = clipboard(grid, 'copy');
    verify(hours === '7\r\n""');
    get('#assignments-cell-3-estimatedHours').click();
    clipboard(grid, 'paste', '12\r\n13');
    clipboard(grid, 'paste', hours);
    verify(rows[2].estimatedHours === 7 && rows[3].estimatedHours === null);
    stage = 'double_click_cell_only';
    const heading = get('.assignments-header [role="columnheader"]');
    const previousCell = get('#assignments-cell-2-estimatedHours');
    previousCell.click();
    heading.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    verify(!get('#assignments-cell-input'));
    previousCell.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const clickedEditor = get('#assignments-cell-input');
    verify(document.activeElement === clickedEditor && clickedEditor.getAttribute('aria-label') === '2번 예상 시간');
    key(clickedEditor, 'Escape');
    return { pass: true, checks, stage: 'complete', total, rendered, milliseconds: performance.now() - start };
  } catch {
    return { pass: false, checks, stage };
  } finally {
    scope?.dispose();
    fixture.remove();
    styles.remove();
    setTheme(originalTheme);
  }
}
