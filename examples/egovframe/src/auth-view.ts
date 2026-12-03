// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { AuthClient, AuthError } from './auth-client.js';

/** Example login panel; does not gate business authorization on client-side roles. */
export function mountAuth(root: HTMLElement, client = new AuthClient(), onRender?: () => void, beforeLogout?: () => void) {
  const scope = new Scope(); scope.add(() => client.dispose());
  function get<T extends HTMLElement>(selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing authentication element: ${selector}`);
    return element;
  }
  const form = get<HTMLFormElement>('form');
  const id = get<HTMLInputElement>('[name="id"]');
  const password = get<HTMLInputElement>('[name="password"]');
  const login = get<HTMLButtonElement>('[data-login]');
  const logout = get<HTMLButtonElement>('[data-logout]');
  const refresh = get<HTMLButtonElement>('[data-refresh]');
  const message = get<HTMLElement>('[data-auth-message]');
  let composing = false; let operation = 0;
  function render(): void {
    root.dataset['authState'] = client.state.status;
    root.setAttribute('aria-busy', String(client.busy));
    login.disabled = !client.canLogin;
    refresh.disabled = client.busy;
    logout.disabled = client.state.status !== 'authenticated';
    onRender?.();
  }
  async function run(action: () => Promise<void>): Promise<void> {
    const own = ++operation;
    message.textContent = '인증 상태를 확인하고 있습니다.';
    try {
      const pending = action(); render(); await pending;
      if (scope.disposed || own !== operation) return;
      const state = client.state;
      message.textContent = state.status === 'authenticated'
        ? `${state.user!.name} (${state.user!.id}) 로그인됨. 권한은 서버에서 검사합니다.`
        : state.status === 'disabled' ? '인증 실험이 꺼져 있습니다. 개발 서버의 STEMPEED_EGOV_AUTH=1 설정이 필요합니다.'
        : '로그인되지 않았습니다. 인증 상태 확인 후 로그인할 수 있습니다.';
    } catch (error) {
      if (scope.disposed || own !== operation) return;
      message.textContent = error instanceof AuthError && error.status === 401
        ? '로그인이 거부되었거나 세션이 만료되었습니다. 인증 상태 확인 후 다시 시도하세요.'
        : '인증을 확인하지 못했습니다. 로그인 성공으로 처리하지 않습니다. 인증 상태 확인을 눌러 주세요.';
    } finally { if (!scope.disposed && own === operation) render(); }
  }
  function listen(target: EventTarget, name: string, handler: EventListener): void {
    target.addEventListener(name, handler); scope.add(() => target.removeEventListener(name, handler));
  }
  listen(form, 'compositionstart', () => { composing = true; });
  listen(form, 'compositionend', () => { composing = false; });
  listen(form, 'submit', event => {
    event.preventDefault(); if (composing || !client.canLogin) return;
    const secret = password.value; password.value = '';
    void run(() => client.login(id.value, secret));
  });
  listen(logout, 'click', () => { password.value = ''; beforeLogout?.(); void run(() => client.logout()); });
  listen(refresh, 'click', () => { void run(() => client.refresh()); });
  scope.add(() => { password.value = ''; message.textContent = ''; root.dataset['authState'] = 'disposed'; });
  render(); void run(() => client.refresh());
  return { refresh: () => run(() => client.refresh()), dispose: () => scope.dispose() };
}
