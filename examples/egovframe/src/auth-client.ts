// SPDX-License-Identifier: Apache-2.0
import { readBoardJson } from './board-contract.js';
import type { BoardFetch } from './board-client.js';

/** Consume a rejected resource response and distinguish stale credentials from a permission denial. */
export async function readSessionRejection(response: Response): Promise<boolean> {
  if (response.status === 403 && response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() === 'application/json') {
    const detail = await readBoardJson(response);
    return detail !== null && typeof detail === 'object' && 'error' in detail && detail.error === 'csrf_rejected';
  }
  await response.body?.cancel();
  return response.status === 401;
}

export interface AuthUser { readonly id: string; readonly name: string; readonly roles: readonly string[]; }
export interface AuthState { readonly status: 'unknown' | 'anonymous' | 'authenticated' | 'disabled'; readonly user?: AuthUser; }
export class AuthError extends Error {
  constructor(readonly kind: 'busy' | 'session' | 'invalid' | 'rejected' | 'network' | 'disposed', readonly status?: number) {
    super(`Authentication: ${kind}`); this.name = 'AuthError';
  }
}
const unknown: AuthState = Object.freeze({ status: 'unknown' });
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AuthError('invalid');
  return value as Record<string, unknown>;
}
function parseSession(input: unknown): { csrf: string; state: AuthState } {
  const data = record(input);
  if (typeof data['csrf'] !== 'string' || !/^[a-f0-9]{64}$/.test(data['csrf'])) throw new AuthError('invalid');
  if (data['authenticated'] === false) return { csrf: data['csrf'], state: Object.freeze({ status: 'anonymous' }) };
  if (data['authenticated'] !== true) throw new AuthError('invalid');
  const user = record(data['user']); const roles = user['roles'];
  if (typeof user['id'] !== 'string' || !user['id'] || user['id'].length > 64 ||
      typeof user['name'] !== 'string' || user['name'].length > 200 || !Array.isArray(roles) || roles.length > 32 ||
      !roles.every((role: unknown): role is string => typeof role === 'string' && /^ROLE_[A-Z0-9_]{1,64}$/.test(role))) throw new AuthError('invalid');
  return { csrf: data['csrf'], state: Object.freeze({ status: 'authenticated', user: Object.freeze({
    id: user['id'], name: user['name'], roles: Object.freeze([...roles]),
  }) }) };
}
/** Upstream wire compatibility only. This digest is password-equivalent; never persist it. */
export async function loginDigest(id: string, password: string): Promise<string> {
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(id) || !password.length || password.length > 512) throw new AuthError('invalid');
  const bytes = new TextEncoder().encode(id + password);
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return btoa(String.fromCharCode(...digest));
  } finally { bytes.fill(0); }
}
/** Example-only auth metadata; business values remain in Dataset. No persistent browser storage. */
export class AuthClient {
  #state: AuthState = unknown;
  #csrf: string | undefined;
  #controller: AbortController | undefined;
  #generation = 0;
  #disposed = false;
  constructor(readonly fetcher: BoardFetch = (url, init) => fetch(url, init), readonly timeoutMs = 12000,
    private readonly beforeSessionChange?: () => void) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid timeout');
  }
  get state(): AuthState { return this.#state; }
  get busy(): boolean { return this.#controller !== undefined; }
  get canLogin(): boolean { return this.#csrf !== undefined && !this.busy && !this.#disposed; }
  get editorSession(): { readonly userId: string; readonly csrf: string } | undefined {
    if (this.#state.status !== 'authenticated' || !this.#state.user || !this.#csrf) return undefined;
    return { userId: this.#state.user.id, csrf: this.#csrf };
  }
  refresh(): Promise<void> { return this.#run('session'); }
  login(id: string, password: string): Promise<void> { return this.#run('login', { id, password }); }
  logout(): Promise<void> {
    // Revoke local display immediately. In-flight login cannot restore it later.
    this.#controller?.abort(); this.#controller = undefined; this.#generation++;
    this.#setSession(unknown, this.#csrf);
    return this.#run('logout');
  }
  invalidate(): void {
    this.#generation++; this.#controller?.abort(); this.#controller = undefined;
    this.#setSession(unknown);
  }
  dispose(): void {
    this.#disposed = true; this.invalidate();
  }
  #setSession(state: AuthState, csrf?: string): void {
    try {
      // Capture native drafts while their outgoing account can still update its Dataset.
      if (!this.#disposed && this.#state.user && (this.#state.user.id !== state.user?.id || this.#csrf !== csrf)) {
        this.beforeSessionChange?.();
      }
    } finally { this.#state = state; this.#csrf = csrf; }
  }
  async #run(endpoint: 'session' | 'login' | 'logout', credentials?: { id: string; password: string }): Promise<void> {
    if (this.#disposed) throw new AuthError('disposed');
    if (this.busy) throw new AuthError('busy');
    if (endpoint !== 'session' && !this.#csrf) throw new AuthError('session');
    const own = ++this.#generation; const controller = new AbortController(); this.#controller = controller;
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const current = (): boolean => !this.#disposed && own === this.#generation && !controller.signal.aborted;
    try {
      let body: string | undefined;
      if (credentials) body = JSON.stringify({ id: credentials.id, password: await loginDigest(credentials.id, credentials.password) });
      if (!current()) throw new AuthError('disposed');
      const headers: Record<string, string> = { Accept: 'application/json', 'X-Stempeed-Request': '1' };
      if (endpoint !== 'session') { headers['X-Stempeed-CSRF'] = this.#csrf!; headers['Content-Type'] = 'application/json'; }
      const response = await this.fetcher(`/api/egov/auth/${endpoint}`, {
        method: endpoint === 'session' ? 'GET' : 'POST', headers,
        ...(body === undefined ? {} : { body }), signal: controller.signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      });
      if (!current()) { await response.body?.cancel(); throw new AuthError('disposed'); }
      if (response.status === 404 && endpoint === 'session') {
        await response.body?.cancel(); this.#setSession(Object.freeze({ status: 'disabled' })); return;
      }
      if (!response.ok) { await response.body?.cancel(); throw new AuthError('rejected', response.status); }
      const data: unknown = await readBoardJson(response);
      if (!current()) throw new AuthError('disposed');
      if (endpoint === 'logout') {
        if (record(data)['authenticated'] !== false) throw new AuthError('invalid');
        this.#setSession(Object.freeze({ status: 'anonymous' }));
      } else {
        const parsed = parseSession(data); this.#setSession(parsed.state, parsed.csrf);
      }
    } catch (error) {
      if (own === this.#generation) this.#setSession(unknown);
      throw error instanceof AuthError ? error : new AuthError('network');
    } finally {
      clearTimeout(timer); if (own === this.#generation) this.#controller = undefined;
    }
  }
}
