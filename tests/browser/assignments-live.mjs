// SPDX-License-Identifier: Apache-2.0
// Runs against the isolated Java/HSQL sample. Each mode uses a fresh synthetic database.
export async function exerciseAssignments(nexacro = false) {
  let stage = 'bootstrap';
  let checks = 0;
  let board = document;
  let host;
  let restoreConfirm;
  const find = selector => board.querySelector(selector);
  const panel = name => find(`[data-work-panel="${name}"]`);
  const tab = name => find(`[data-work-tab="${name}"]`);
  const cell = (id, column) => find(`[data-assignment-id="${id}"] [data-column="${column}"]`);
  const expect = ok => { if (!ok) throw new Error(stage); checks++; };
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    checks++;
  }
  function change(field, value) {
    field.value = value;
    field.dispatchEvent(new board.defaultView.Event('input', { bubbles: true }));
  }
  function key(target, name, options = {}) {
    target.dispatchEvent(new board.defaultView.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...options }));
  }
  function theme(value) {
    const picker = find('#screen-theme');
    picker.focus();
    picker.value = value;
    picker.dispatchEvent(new board.defaultView.Event('change', { bubbles: true }));
    expect(board.activeElement === picker && board.documentElement.dataset.theme === value);
  }
  function clipboard(target, event, text) {
    const data = new board.defaultView.DataTransfer();
    if (text !== undefined) data.setData('text/plain', text);
    target.dispatchEvent(new board.defaultView.ClipboardEvent(event, { clipboardData: data, bubbles: true, cancelable: true }));
    return data.getData('text/plain');
  }
  async function persistedRows() {
    const headers = { 'X-Stempeed-Request': '1' };
    const session = await board.defaultView.fetch('/api/egov/auth/session', { headers });
    expect(session.ok);
    headers['X-Stempeed-CSRF'] = (await session.json()).csrf;
    const result = await board.defaultView.fetch('/api/egov/auth/assignments', { headers });
    expect(result.ok);
    return (await result.json()).rows;
  }
  try {
    if (nexacro) {
      await wait(() => window.nexacro?.getApplication?.()?.mainframe?.probe?.form?.hostAuth?.canLogin);
      host = window.nexacro.getApplication().mainframe.probe.form;
      host.openEmbeddedBoard();
      await wait(() => document.querySelector('iframe[src$="/board-work"]')?.contentDocument?.querySelector('#host-session-status')?.textContent.includes('로그인하세요'));
      board = document.querySelector('iframe[src$="/board-work"]').contentDocument;
    } else await wait(() => find('#authentication')?.dataset.authState === 'anonymous');
    expect(tab('board').getAttribute('aria-selected') === 'true' && find('[data-open-work="assignments"]').disabled);
    stage = 'owner_login';
    if (host) {
      host.HostAuthId.set_value('user'); host.HostAuthPassword.set_value('User@1234'); host.loginHost();
    } else {
      change(find('#login-id'), 'user'); change(find('#login-password'), 'User@1234');
      find('#authentication form').requestSubmit();
    }
    await wait(() => !find('[data-open-work="assignments"]').disabled && find('#rows tr td'));
    stage = 'board_copy';
    const first = find('#rows tr:first-child td:first-child');
    first.click();
    key(board.activeElement, 'ArrowRight', { shiftKey: true });
    const title = first.nextElementSibling.textContent;
    const clipboardTitle = /["\t\r\n]/.test(title) ? '"' + title.replaceAll('"', '""') + '"' : title;
    expect(clipboard(board.activeElement, 'copy') === first.textContent + '\t' + clipboardTitle);
    stage = 'board_theme_preserves_grid';
    const keyword = find('#keyword');
    const publicControlHeight = keyword.getBoundingClientRect().height;
    const publicRowHeight = first.parentElement.getBoundingClientRect().height;
    theme('office');
    expect(first === find('#rows tr:first-child td:first-child') && first.getAttribute('aria-selected') === 'true' &&
      first.nextElementSibling.getAttribute('aria-selected') === 'true');
    expect(keyword.getBoundingClientRect().height < publicControlHeight &&
      first.parentElement.getBoundingClientRect().height < publicRowHeight);
    stage = 'owner_rows';
    find('[data-open-work="assignments"]').click();
    await wait(() => cell(1, 'taskName') && cell(2, 'taskName'));
    expect(tab('assignments').getAttribute('aria-selected') === 'true' && panel('board').hidden);
    const initial = await persistedRows();
    expect(initial.length === 2 && initial[0].id === 1 && initial[0].estimatedHours === 3 &&
      initial[1].id === 2 && initial[1].estimatedHours === null);
    const search = find('#assignments-search');
    change(search, initial[1].taskName); find('#assignments-search-form').requestSubmit();
    expect(!cell(1, 'taskName') && cell(2, 'taskName'));
    change(search, ''); find('#assignments-search-form').requestSubmit();
    const grid = find('#assignments-grid');
    cell(1, 'taskName').click();
    key(grid, 'F2');
    const input = find('#assignments-cell-input');
    expect(board.activeElement === input && input.value === initial[0].taskName);
    change(input, '취소할 입력');
    key(input, 'Escape');
    expect(board.activeElement === grid && cell(1, 'taskName').textContent === initial[0].taskName);
    stage = 'assignment_theme_preserves_invalid_draft';
    key(grid, 'ArrowRight');
    key(grid, 'Enter');
    const invalid = find('#assignments-cell-input');
    change(invalid, '3.5');
    key(invalid, 'Enter');
    invalid.setSelectionRange(1, 2, 'backward');
    const error = find('#assignments-error');
    const header = find('.assignments-header');
    const denseRowHeight = header.getBoundingClientRect().height;
    const denseSearchHeight = search.getBoundingClientRect().height;
    expect(board.activeElement === invalid && invalid.getAttribute('aria-errormessage') === error.id && !error.hidden);
    theme('public');
    expect(header.getBoundingClientRect().height > denseRowHeight && search.getBoundingClientRect().height > denseSearchHeight &&
      find('#assignments-cell-input') === invalid && invalid.value === '3.5' && !error.hidden);
    grid.focus();
    key(grid, 'F2');
    expect(board.activeElement === invalid && invalid.getAttribute('aria-invalid') === 'true' &&
      invalid.selectionStart === 1 && invalid.selectionEnd === 2 && invalid.selectionDirection === 'backward');
    key(invalid, 'Escape');
    key(grid, 'Home', { ctrlKey: true });
    expect(error.hidden && cell(1, 'estimatedHours').textContent === String(initial[0].estimatedHours));
    stage = 'atomic_paste';
    clipboard(grid, 'paste', '변경 보류\t7\r\n실패\t1000');
    expect(!find('#assignments-error').hidden && find('#assignments-save').disabled &&
      cell(1, 'taskName').textContent === initial[0].taskName && cell(2, 'taskName').textContent === initial[1].taskName);
    expect(!find('#assignments-discard').disabled);
    find('#assignments-discard').click();
    expect(find('#assignments-error').hidden && find('#assignments-discard').disabled);
    const names = ['통합 검증 첫 업무', '통합 검증 다음 업무'];
    clipboard(grid, 'paste', names[0] + '\t7\r\n' + names[1] + '\t');
    expect(!find('#assignments-save').disabled && cell(1, 'taskName').textContent === names[0] &&
      cell(2, 'taskName').textContent === names[1]);
    stage = 'tab_focus_draft';
    grid.focus(); tab('board').click(); tab('assignments').click();
    expect(board.activeElement === grid && cell(1, 'taskName').textContent === names[0]);
    stage = 'batch_persist';
    find('#assignments-save').click();
    await wait(() => panel('assignments').dataset.assignmentsState === 'saved' && find('#assignments-save').disabled);
    const saved = await persistedRows();
    expect(saved.length === 2 && saved.every((row, i) => row.id === initial[i].id && row.taskName === names[i] &&
      BigInt(row.version) === BigInt(initial[i].version) + 1n) && saved[0].estimatedHours === 7 && saved[1].estimatedHours === null);
    stage = 'stale_save_disabled';
    const headers = { 'X-Stempeed-Request': '1' };
    const session = await board.defaultView.fetch('/api/egov/auth/session', { headers });
    expect(session.ok);
    const { csrf } = await session.json();
    const competing = await board.defaultView.fetch('/api/egov/auth/assignments', {
      method: 'PATCH', headers: { ...headers, 'X-Stempeed-CSRF': csrf, 'Content-Type': 'application/json' },
      body: JSON.stringify({ changes: [saved[0]] }),
    });
    expect(competing.ok);
    cell(1, 'taskName').click(); key(grid, 'F2');
    change(find('#assignments-cell-input'), '버전 충돌을 확인할 변경');
    key(find('#assignments-cell-input'), 'Enter');
    find('#assignments-save').click();
    await wait(() => panel('assignments').dataset.assignmentsState === 'conflict');
    cell(1, 'taskName').click(); key(grid, 'F2');
    const blockedDraft = find('#assignments-cell-input');
    change(blockedDraft, '다시 조회 전 입력');
    expect(find('#assignments-save').disabled && blockedDraft.value === '다시 조회 전 입력');
    find('#assignments-discard').click();
    expect(find('#assignments-save').disabled && !find('#assignments-cell-input'));
    find('#assignments-reload').click();
    await wait(() => panel('assignments').dataset.assignmentsState === 'ready' &&
      cell(1, 'taskName')?.textContent === names[0] && cell(2, 'taskName')?.textContent === names[1]);
    stage = 'dirty_close';
    cell(1, 'taskName').click(); key(grid, 'F2');
    const draft = find('#assignments-cell-input');
    change(draft, '닫을 때 버릴 초안');
    const decisions = [];
    const original = board.defaultView.confirm;
    let answer = false;
    board.defaultView.confirm = () => { decisions.push(answer); return answer; };
    restoreConfirm = () => { board.defaultView.confirm = original; };
    find('[data-close-work="assignments"]').click();
    expect(decisions.length === 1 && !panel('assignments').hidden && draft.value === '닫을 때 버릴 초안' && board.activeElement === draft);
    answer = true; find('[data-close-work="assignments"]').click();
    expect(decisions.length === 2 && panel('assignments').childElementCount === 0 &&
      !find('[data-unsaved="true"]') && tab('board').getAttribute('aria-selected') === 'true');
    find('[data-open-work="assignments"]').click();
    await wait(() => cell(1, 'taskName')?.textContent === names[0] && cell(2, 'taskName')?.textContent === names[1]);
    stage = 'hidden_session_lock';
    tab('board').click();
    if (host) host.logoutHost();
    else find('#authentication [data-logout]').click();
    await wait(() => find('[data-open-work="assignments"]').disabled && !cell(1, 'taskName') &&
      find('#assignments-results').hidden && !panel('assignments').textContent.includes(names[0]));
    return { pass: true, checks, stage: 'complete' };
  } catch {
    return { pass: false, checks, stage };
  } finally {
    restoreConfirm?.();
  }
}

// The standard three-row assignment fixture plus 240 admin-owned rows are persisted in HSQL.
export async function exerciseAssignmentScale() {
  let stage = 'admin_login';
  let checks = 0;
  const get = selector => document.querySelector(selector);
  const expect = ok => { if (!ok) throw new Error(stage); checks++; };
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    checks++;
  }
  try {
    await wait(() => get('#authentication')?.dataset.authState === 'anonymous');
    get('#login-id').value = 'admin'; get('#login-password').value = 'Admin@1234';
    get('#authentication form').requestSubmit();
    await wait(() => !get('[data-open-work="assignments"]').disabled);
    get('[data-open-work="assignments"]').click();
    const grid = get('#assignments-grid');
    const viewport = get('#assignments-viewport');
    stage = 'database_window';
    await wait(() => grid.getAttribute('aria-rowcount') === '244');
    const key = (name, options = {}) => grid.dispatchEvent(new KeyboardEvent('keydown', {
      key: name, bubbles: true, cancelable: true, ...options,
    }));
    const rendered = () => get('#assignments-rows').children.length;
    const active = () => grid.getAttribute('aria-activedescendant');
    expect(rendered() > 0 && rendered() < 30);
    grid.focus(); key('End', { ctrlKey: true });
    await wait(() => get('#assignments-cell-1239-estimatedHours') && viewport.scrollTop > 0);
    expect(active() === 'assignments-cell-1239-estimatedHours' && rendered() < 30);
    stage = 'large_paste';
    key('Home', { ctrlKey: true });
    for (let i = 0; i < 3; i++) key('ArrowDown');
    expect(active() === 'assignments-cell-1000-taskName');
    const names = Array.from({ length: 33 }, (_, i) => '통합 규모 검증 ' + (i + 1));
    const data = new DataTransfer();
    data.setData('text/plain', names.join('\r\n'));
    grid.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    expect(!get('#assignments-save').disabled);
    get('#assignments-save').click();
    await wait(() => get('[data-work-panel="assignments"]').dataset.assignmentsState === 'saved');
    const headers = { 'X-Stempeed-Request': '1' };
    const session = await fetch('/api/egov/auth/session', { headers });
    expect(session.ok);
    headers['X-Stempeed-CSRF'] = (await session.json()).csrf;
    const response = await fetch('/api/egov/auth/assignments', { headers });
    expect(response.ok);
    const { rows } = await response.json();
    const changed = rows.filter(row => row.id >= 1000 && row.id < 1033);
    expect(rows.length === 243 && changed.length === 33 &&
      changed.every((row, i) => row.id === 1000 + i && row.taskName === names[i] && row.version === '1'));
    return { pass: true, checks, stage: 'complete' };
  } catch {
    return { pass: false, checks, stage };
  }
}
