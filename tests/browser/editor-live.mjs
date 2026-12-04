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
    const savedTitle = '스템피드 "회계" &quot;분기&quot; 저장된 제목';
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
      find('#rows').children.length === 1 && find('#rows tr').cells[1].textContent === expected &&
      find(rowButton) && !find(rowButton).disabled);
    stage = 'open_detail';
    find(rowButton).click();
    if (reloaded) find('#keyword').focus();
    await wait(() => find('#article-title').value === expected && !find('#article-body').disabled);
    await wait(() => document.activeElement === find(reloaded ? '#keyword' : '#article-title'));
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
      const otherBody = '다른 편집자가 먼저 저장한 본문\r\n둘째 줄';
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
      const body = find('#article-body');
      await wait(() => body.value === otherBody.replace('\r\n', '\n'));
      expectLeaveGuard('discard_conflict_allows_leave', false);
      body.focus();
      body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      expectLeaveGuard('unchanged_composition_on_crlf_allows_leave', false);
      body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
      expectLeaveGuard('ended_composition_on_crlf_keeps_baseline', false);
      stage = 'composition_during_version_check';
      const peerBody = otherBody + ' 외부 수정';
      const peer = await fetch(path, { method: 'PATCH', headers: {
        ...headers, 'X-Stempeed-CSRF': session.csrf, 'Content-Type': 'application/json',
        'If-Match': '"' + (await second.json()).version + '"',
      }, body: JSON.stringify({ title: savedTitle, body: peerBody }) });
      if (!peer.ok) throw new Error(stage);
      find('#article-refresh').click();
      body.focus();
      body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const nativeDraft = body.value + ' 한';
      input('#article-body', nativeDraft);
      await wait(() => find('#article-editor').dataset.editorState === 'reconcile' &&
        find('#article-server-body').textContent === peerBody && body.value === nativeDraft);
      body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '한' }));
      find('#article-save').click();
      const stored = await (await fetch(path, { headers })).json();
      if (!find('#article-save').disabled || stored.body !== peerBody || stored.version !== (await peer.json()).version) throw new Error(stage);
      find('#article-discard').click();
      await wait(() => body.value === peerBody.replace('\r\n', '\n'));
      const originalBody = body.value;
      body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      input('#article-body', `${originalBody} 새 초안`);
      body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: ' 새 초안' }));
      expectLeaveGuard('committed_composition_on_crlf_blocks_leave', true);
      body.value = originalBody;
      body.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'historyUndo' }));
      expectLeaveGuard('restored_crlf_body_keeps_baseline', false);
      stage = 'session_check_during_composition';
      // Log out from the same origin as another tab, then let the UI discover the expired session.
      const ended = await fetch('/api/egov/auth/logout', {
        method: 'POST', headers: { ...headers, 'X-Stempeed-CSRF': session.csrf },
      });
      if (!ended.ok) throw new Error(stage);
      find('#authentication [data-refresh]').click();
      body.focus();
      body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      const draft = originalBody + ' 한';
      body.value = draft;
      body.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: '한' }));
      await wait(() => find('#authentication').dataset.authState === 'anonymous' && body.value === '' && body.disabled);
      expectLeaveGuard('hidden_composition_blocks_leave', true);
      input('#login-id', 'admin');
      input('#login-password', 'Admin@1234');
      find('#authentication form').requestSubmit();
      await wait(() => find('#authentication').dataset.authState === 'authenticated' && body.value === draft &&
        !find('#article-save').disabled);
      find('#article-discard').click();
      await wait(() => body.value === originalBody);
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

      stage = 'article_field_validation';
      input('#article-title', '   ');
      find('#article-save').click();
      await wait(() => find('#article-editor').dataset.editorState === 'invalid' &&
        document.activeElement === title && title.getAttribute('aria-invalid') === 'true' &&
        title.getAttribute('aria-errormessage') === 'article-title-error' && !find('#article-title-error').hidden);
      stage = 'article_theme_preserves_validation';
      const publicHeight = title.getBoundingClientRect().height;
      const theme = find('#screen-theme');
      theme.focus();
      theme.value = 'office';
      theme.dispatchEvent(new Event('change', { bubbles: true }));
      if (document.activeElement !== theme || document.documentElement.dataset.theme !== 'office' ||
          title !== find('#article-title') || title.value !== '   ' || title.getBoundingClientRect().height >= publicHeight ||
          title.getAttribute('aria-errormessage') !== 'article-title-error' || find('#article-title-error').hidden) throw new Error(stage);
      title.focus();
      if (document.activeElement !== title || getComputedStyle(title).outlineStyle !== 'solid' ||
          getComputedStyle(title).borderColor !== getComputedStyle(find('#article-title-error')).color) throw new Error(stage);
      checks += 2;
      input('#article-title', seededTitle);
      if (title.hasAttribute('aria-invalid') || !find('#article-title-error').hidden) throw new Error(stage);
      expectLeaveGuard('correcting_invalid_title_allows_leave', false);

      input('#article-title', savedTitle);
      expectLeaveGuard('edited_title_blocks_leave', true);
      await wait(() => !find('#article-save').disabled);
      find('#article-save').focus();
      find('#article-save').click();
      input('#article-title', seededTitle);
      stage = 'pending_without_local_delta';
      if (find('#article-editor').getAttribute('aria-busy') !== 'true' || find('#article-draft').textContent) throw new Error(stage);
      expectLeaveGuard('pending_save_blocks_leave', true);
      input('#article-title', savedTitle);
      stage = 'clean_save';
      await wait(() => find('#article-editor').dataset.editorState === 'saved' && find('#article-save').disabled);
      stage = 'save_confirmation_focus';
      if (document.activeElement !== find('#article-status')) throw new Error(stage);
      checks++;
      expectLeaveGuard('successful_clean_save_allows_leave', false);

      input('#article-body', savedBody);
      await wait(() => !find('#article-save').disabled);
      find('#article-save').focus();
      find('#article-save').click();
      input('#article-body', laterBody);
      expectLeaveGuard('edit_during_save_blocks_leave', true);
      stage = 'composition_during_save';
      const body = find('#article-body');
      const composingBody = `${laterBody} ㅎ`;
      body.focus();
      body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
      body.value = composingBody;
      body.setSelectionRange(4, 6, 'backward');
      body.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      if (find('#article-editor').getAttribute('aria-busy') !== 'true') throw new Error(stage);
      await wait(() => find('#article-editor').dataset.editorState === 'saved');
      if (body.value !== composingBody || document.activeElement !== body || body.selectionStart !== 4 ||
          body.selectionEnd !== 6 || body.selectionDirection !== 'backward' || !find('#article-save').disabled) throw new Error(stage);
      checks++;
      stage = 'newer_input';
      const completedBody = `${laterBody} 한글`;
      body.value = completedBody;
      body.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '한글' }));
      await wait(() => body.value === completedBody && document.activeElement === body && !find('#article-save').disabled);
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
// The CI fixture exercises the same-origin session contract without a Nexacro SDK installation.
export async function exerciseHostSession() {
  let stage = 'host_anonymous';
  let checks = 0;
  const board = document.querySelector('iframe').contentDocument;
  const find = selector => board.querySelector(selector);
  async function wait(predicate) {
    const deadline = performance.now() + 8000;
    while (!predicate()) {
      if (performance.now() >= deadline) throw new Error(stage);
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    checks++;
  }
  const { AuthClient } = await import('/examples/egovframe/dist/auth-client.js');
  const host = new AuthClient();
  const signal = () => window.dispatchEvent(new Event('stempeed-session-change'));
  const row = '[data-article-open="90000011"]';
  const saved = '호스트 로그인 세션으로 저장한 본문';
  try {
    await wait(() => find(row)?.disabled && find('#host-session-status').textContent.includes('로그인하세요'));
    if (find('input[type="password"]')) throw new Error(stage);
    stage = 'host_login';
    await host.refresh();
    await host.login('admin', 'Admin@1234'); // Public test account, fresh sample DB only.
    signal();
    await wait(() => !find(row).disabled);
    find(row).click();
    await wait(() => !find('#article-form').hidden && !find('#article-body').disabled);
    stage = 'host_save';
    const body = find('#article-body');
    body.value = saved;
    body.dispatchEvent(new Event('input', { bubbles: true }));
    find('#article-save').click();
    await wait(() => find('#article-editor').dataset.editorState === 'saved');
    const url = '/api/egov/auth/articles/BBSMSTR_AAAAAAAAAAAA/90000011';
    const detail = await fetch(url, { headers: { 'X-Stempeed-Request': '1' } });
    if (!detail.ok || (await detail.json()).body !== saved) throw new Error(stage);
    checks++;
    stage = 'host_unavailable';
    body.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    body.value = '조합 중인 초안';
    body.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
    if (!find('#article-save').disabled) throw new Error(stage);
    window.dispatchEvent(new Event('stempeed-session-unavailable'));
    await wait(() => find(row).disabled && body.value === '' && find('#article-save').disabled);
    signal();
    await wait(() => !find('#article-save').disabled && body.value === '조합 중인 초안');
    stage = 'host_logout';
    await host.logout();
    await host.refresh();
    // A separate tab has replaced the cookie. This editor still holds the old CSRF until it saves.
    find('#article-save').click();
    await wait(() => find('#article-editor').dataset.editorState === 'unauthorized' &&
      find(row).disabled && body.value === '' && find('#article-form').hidden && find('#article-save').disabled);
    signal();
    await wait(() => find(row).disabled && find('#article-form').hidden && find('#article-save').disabled);
    if (body.value !== '' || find('#article-editor').dataset.unsaved !== 'true') throw new Error(stage);
    checks++;
    return { pass: true, checks, stage: 'complete' };
  } catch {
    return { pass: false, checks, stage };
  } finally {
    host.dispose();
  }
}
