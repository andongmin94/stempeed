// SPDX-License-Identifier: Apache-2.0
const message = document.getElementById('message');
const button = document.querySelector('button');
const approval = document.getElementById('approve');
const returning = location.pathname === '/sso/return';
const params = new URLSearchParams(location.search);
if (returning) history.replaceState(null, '', '/sso/');

async function api(endpoint, body, csrf) {
  const response = await fetch('/api/egov/auth/' + endpoint, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', redirect: 'error',
    headers: { 'X-Stempeed-Request': '1', ...(csrf && { 'X-Stempeed-CSRF': csrf }), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (endpoint === 'assistant/approve' && response.status === 409 && (await response.json()).approved === false) {
    throw new Error('대기 중인 승인이 있습니다. 기존 조회를 마치거나 승인이 만료된 뒤 다시 시도하세요.');
  }
  if (!response.ok) throw new Error('인증 또는 승인을 확인할 수 없습니다. 업무 화면에서 로그인 상태를 확인하세요.');
  return response.json();
}

async function initialize() {
  let session = await api('session');
  if (approval) {
    if (!session.authenticated) { message.textContent = '먼저 업무 화면에서 로그인하세요.'; return; }
    message.textContent = session.user.id + ' 계정으로 승인합니다.';
    button.disabled = false;
    approval.addEventListener('submit', async event => {
      event.preventDefault();
      button.disabled = true;
      try {
        await api('assistant/approve', { code: document.getElementById('code').value }, session.csrf);
        approval.reset();
        message.textContent = '1회 조회를 승인했습니다. 도구에서 집계를 읽을 수 있습니다.';
      } catch (error) {
        message.textContent = error.message;
        try {
          const updated = await api('session');
          if (updated.csrf !== session.csrf) {
            approval.reset();
            message.textContent = updated.authenticated
              ? updated.user.id + ' 계정으로 변경됐습니다. 코드를 다시 입력하고 승인하세요.'
              : '먼저 업무 화면에서 로그인한 뒤 승인 페이지를 다시 여세요.';
          }
          session = updated;
        } catch { message.textContent = '세션 상태를 확인하지 못했습니다. 승인 페이지를 다시 여세요.'; return; }
      }
      button.disabled = !session.authenticated;
    });
    return;
  }
  if (returning) {
    const fields = ['code', 'state', 'iss'];
    const account = session.authenticated ? ' 현재 로그인 계정은 ' + session.user.id + '입니다.' : '';
    if (params.has('error') || fields.some(key => params.getAll(key).length !== 1 || !params.get(key))) {
      message.textContent = '기관 인증이 취소됐거나 응답이 올바르지 않습니다.' + account;
      return;
    }
    if (session.authenticated) {
      message.textContent = '이미 로그인된 세션이 있어 이번 기관 인증을 적용하지 않았습니다.' + account;
      return;
    }
    session = await api('sso/finish', Object.fromEntries(fields.map(key => [key, params.get(key)])), session.csrf);
  }
  if (session.authenticated) {
    message.textContent = session.user.id + ' 계정으로 로그인했습니다. 넥사크로로 돌아가면 세션 확인을 누르세요.';
    return;
  }
  button.disabled = false;
  button.addEventListener('click', async () => {
    button.disabled = true;
    try { location.assign((await api('sso/start', {}, session.csrf)).url); }
    catch (error) { message.textContent = error.message; button.disabled = false; }
  });
}
initialize().catch(error => { message.textContent = error.message; });
