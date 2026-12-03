// SPDX-License-Identifier: Apache-2.0
// Run in the real editor page of the isolated 12-post HSQL sample.
export async function exerciseArticleForm(reloaded) {
  let stage = 'initial';
  let checks = 0;
  const find = selector => document.querySelector(selector);
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    checks++;
  }
  function input(selector, value) {
    const field = find(selector);
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function expectLeaveGuard(step, expected) {
    stage = step;
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    if (event.defaultPrevented !== expected) throw new Error(stage);
    checks++;
  }
  try {
    const seededTitle = 'STEMPEED-CI-게시글-12';
    const seededBody = 'Synthetic integration-test post; no real user data.';
    const savedTitle = '스템피드 통합검사 저장된 제목';
    const savedBody = '실제 HSQL에 저장한 본문';
    const laterBody = '응답 전에 입력한 다음 본문';
    const rowButton = '[data-article-open="90000012"]';
    await wait(() => find('main[data-article-editor="enabled"]') && find('main').dataset.state === 'ready');
    stage = 'login';
    if (!reloaded) {
      await wait(() => find('#authentication').dataset.authState === 'anonymous');
      input('#login-id', 'admin');
      input('#login-password', 'Admin@1234'); // Public example account in the isolated DB.
      find('#authentication form').requestSubmit();
    }
    await wait(() => find('#authentication').dataset.authState === 'authenticated');
    stage = 'search';
    const expected = reloaded ? savedTitle : seededTitle;
    input('#keyword', expected);
    find('#search-form').requestSubmit();
    await wait(() => find('main').dataset.state === 'ready' &&
      find('#rows').children.length === 1 && find(rowButton) && !find(rowButton).disabled);
    stage = 'open_detail';
    find(rowButton).click();
    await wait(() => find('#article-title').value === expected && !find('#article-body').disabled);
    expectLeaveGuard('clean_article_allows_leave', false);
    if (reloaded) {
      stage = 'persisted_fields';
      await wait(() => find('#article-body').value === savedBody);
      // Another editor saves this same disposable article while the form is open.
      stage = 'other_editor';
      const path = '/api/egov/auth/articles/BBSMSTR_AAAAAAAAAAAA/90000012';
      const headers = { 'X-Stempeed-Request': '1' };
      const session = await (await fetch('/api/egov/auth/session', { headers })).json();
      const current = await (await fetch(path, { headers })).json();
      const otherBody = '다른 편집자가 먼저 저장한 본문';
      const second = await fetch(path, { method: 'PATCH', headers: {
        ...headers, 'X-Stempeed-CSRF': session.csrf, 'Content-Type': 'application/json',
        'If-Match': '"' + current.version + '"',
      }, body: JSON.stringify({ title: savedTitle, body: otherBody }) });
      if (!second.ok) throw new Error(stage);
      stage = 'stale_version';
      input('#article-body', laterBody);
      find('#article-save').click();
      await wait(() => find('#article-editor').dataset.editorState === 'conflict' && find('#article-body').value === laterBody);
      expectLeaveGuard('conflicting_draft_blocks_leave', true);
      find('#article-refresh').click();
      await wait(() => find('#article-editor').dataset.editorState === 'reconcile' &&
        find('#article-server-body').textContent === otherBody && find('#article-body').value === laterBody);
      find('#article-discard').click();
      await wait(() => find('#article-body').value === otherBody);
      expectLeaveGuard('discard_conflict_allows_leave', false);
      stage = 'other_account';
      find('#authentication [data-logout]').click();
      await wait(() => find('#authentication').dataset.authState === 'anonymous');
      find('#authentication [data-refresh]').click();
      await wait(() => !find('#authentication [data-login]').disabled);
      input('#login-id', 'user');
      input('#login-password', 'User@1234');
      find('#authentication form').requestSubmit();
      await wait(() => find('#authentication').dataset.authState === 'authenticated' && !find(rowButton).disabled);
      find(rowButton).click();
      await wait(() => find('#article-editor').dataset.editorState === 'forbidden' && find('#article-body').value === '');
    } else {
      stage = 'verify_seed';
      await wait(() => find('#article-body').value === seededBody);
      const title = find('#article-title');
      title.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      expectLeaveGuard('unchanged_composition_allows_leave', false);
      input('#article-title', '조합 중인 제목');
      expectLeaveGuard('changed_composition_blocks_leave', true);
      title.value = seededTitle;
      title.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      expectLeaveGuard('canceled_composition_allows_leave', false);

      input('#article-title', savedTitle);
      expectLeaveGuard('edited_title_blocks_leave', true);
      await wait(() => !find('#article-save').disabled);
      find('#article-save').click();
      input('#article-title', seededTitle);
      stage = 'pending_without_local_delta';
      if (find('#article-editor').getAttribute('aria-busy') !== 'true' || find('#article-draft').textContent) throw new Error(stage);
      expectLeaveGuard('pending_save_blocks_leave', true);
      input('#article-title', savedTitle);
      stage = 'clean_save';
      await wait(() => find('#article-editor').dataset.editorState === 'saved' && find('#article-save').disabled);
      expectLeaveGuard('successful_clean_save_allows_leave', false);

      input('#article-body', savedBody);
      await wait(() => !find('#article-save').disabled);
      find('#article-save').click();
      input('#article-body', laterBody);
      expectLeaveGuard('edit_during_save_blocks_leave', true);
      stage = 'newer_input';
      await wait(() => find('#article-editor').dataset.editorState === 'saved' &&
        find('#article-body').value === laterBody && !find('#article-save').disabled);
      expectLeaveGuard('newer_draft_after_save_blocks_leave', true);
      find('#article-discard').click();
      stage = 'discard_newer_input';
      await wait(() => find('#article-body').value === savedBody && find('#article-save').disabled);
      expectLeaveGuard('discard_newer_draft_allows_reload', false);
    }
    return { pass: true, checks, stage: 'complete' };
  } catch {
    return { pass: false, checks, stage };
  }
}
