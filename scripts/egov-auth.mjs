// SPDX-License-Identifier: Apache-2.0
// Loopback development adapter, NOT a production identity/session service.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { ssoGateway } from '../integrations/sso/authorization-code.mjs';
import { assignmentAssistant } from '../integrations/assistant/approval.mjs';
import { parseAssignmentRows } from '../examples/egovframe/dist/assignments-client.js';

const random = () => randomBytes(32).toString('hex');
const maxAssignmentBytes = 1024 * 1024;
const equal = (a, b) => typeof a === 'string' && /^[a-f0-9]{64}$/.test(a) && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
function reply(response, status, data) {
  if (response.destroyed) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}
function sessionId(request, name) {
  const prefix = name + '=';
  const values = (request.headers.cookie ?? '').split(';').map(part => part.trim()).filter(part => part.startsWith(prefix));
  if (values.length !== 1) return undefined;
  const value = values[0].slice(prefix.length);
  return /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}
function setCookie(response, name, id, ttlMs) {
  response.setHeader('Set-Cookie', `${name}=${id}; Path=/api/egov/auth; HttpOnly; SameSite=Strict; Max-Age=${Math.ceil(ttlMs / 1000)}`);
}
async function jsonResponse(response, limit = 65536) {
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('invalid_response');
  const reader = response.body?.getReader();
  if (!reader) throw new Error('invalid_response');
  const chunks = []; let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) { await reader.cancel(); throw new Error('invalid_response'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('invalid_response');
  return parsed;
}
function userOf(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !value.id || value.id.length > 64 ||
      typeof value.name !== 'string' || value.name.length > 200 || !Array.isArray(value.roles) || value.roles.length > 32 ||
      value.roles.some(role => typeof role !== 'string' || !/^ROLE_[A-Z0-9_]{1,64}$/.test(role))) throw new Error('invalid_response');
  // Do not reflect upstream tokens, uniqId, full LoginVO, passwords or error messages.
  return { id: value.id, name: value.name, roles: [...value.roles] };
}
function tokenOf(headers) {
  const cookies = headers.getSetCookie().filter(cookie => cookie.startsWith('ACCESS_TOKEN='));
  if (cookies.length !== 1) throw new Error('invalid_response');
  const token = cookies[0].split(';')[0].slice('ACCESS_TOKEN='.length);
  if (token.length > 8192 || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) ||
      !/;\s*HttpOnly(?:;|$)/i.test(cookies[0])) throw new Error('invalid_response');
  return token;
}
async function readRequestJson(request, signal, limit) {
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')) throw new Error('invalid_body');
  const chunks = []; let size = 0;
  await new Promise((resolve, reject) => {
    const finish = error => {
      request.removeListener('data', data); request.removeListener('end', end);
      request.removeListener('error', failed); request.removeListener('aborted', aborted);
      signal.removeEventListener('abort', aborted);
      if (error) { request.resume(); reject(error); } else resolve();
    };
    const data = chunk => {
      size += chunk.length;
      if (size > limit) finish(new Error('invalid_body')); else chunks.push(chunk);
    };
    const end = () => finish();
    const failed = () => finish(new Error('invalid_body'));
    const aborted = () => finish(new Error('request_aborted'));
    request.on('data', data); request.once('end', end); request.once('error', failed); request.once('aborted', aborted);
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted();
  });
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new Error('invalid_body'); }
}
async function readLogin(request, signal) {
  const input = await readRequestJson(request, signal, 4096);
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).sort().join() !== 'id,password' ||
      typeof input.id !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(input.id) ||
      typeof input.password !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(input.password)) throw new Error('invalid_login');
  return { id: input.id, password: input.password, userSe: 'USR' };
}

function clearToken(session) {
  session.token = undefined;
  session.userId = undefined;
  session.grant = undefined;
  session.sso = undefined;
  session.editorAccess?.abort();
  session.editorAccess = undefined;
}

async function handleEditorResource(request, response, article, session, backend, timeoutMs) {
  const resource = article ? 'article' : 'assignments';
  const upstream = article ? `/stempeed/articles/${article.boardId}/${article.articleId}` : '/stempeed/assignments';
  if (!session.token) { reply(response, 401, { error: 'not_authenticated' }); return; }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(timeoutMs, session.expires - Date.now()));
  const disconnect = () => { if (!response.writableEnded) controller.abort(); };
  response.once('close', disconnect);
  const signal = AbortSignal.any([controller.signal, session.editorAccess.signal]);
  const headers = { Accept: 'application/json', Cookie: `ACCESS_TOKEN=${session.token}` };
  const patch = request.method === 'PATCH';
  try {
    let body;
    let changes;
    if (patch && article) {
      const match = request.headers['if-match'];
      if (match === undefined) { reply(response, 428, { error: 'version_required' }); return; }
      if (!/^"(?:0|[1-9]\d*)"$/.test(match)) { reply(response, 400, { error: 'invalid_version' }); return; }
      const fields = await readRequestJson(request, signal, 32768);
      if (!fields || typeof fields !== 'object' || Object.keys(fields).sort().join() !== 'body,title' ||
          typeof fields.title !== 'string' || !fields.title.trim() || fields.title.length > 100 ||
          typeof fields.body !== 'string' || !fields.body.trim() || fields.body.length > 4000) {
        throw new Error('invalid_body');
      }
      headers['Content-Type'] = 'application/json';
      headers['If-Match'] = match;
      body = JSON.stringify({ title: fields.title, body: fields.body });
    } else if (patch) {
      const input = await readRequestJson(request, signal, maxAssignmentBytes);
      changes = input && typeof input === 'object' && Object.keys(input).length === 1
        ? parseAssignmentRows(input.changes) : undefined;
      if (!changes?.length) throw new Error('invalid_body');
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify({ changes });
    }
    const result = await fetch(backend + upstream, {
      method: request.method, headers, body, signal, redirect: 'error', credentials: 'omit', cache: 'no-store',
    });
    if (result.status !== 200) {
      await result.body?.cancel();
      signal.throwIfAborted();
      if (result.status < 400) throw new Error('invalid_response');
      if (result.status === 401) clearToken(session);
      reply(response, result.status, { error: result.status >= 500 ? `${resource}_unavailable` : `${resource}_rejected` }); return;
    }
    const data = await jsonResponse(result, article ? undefined : maxAssignmentBytes);
    if (!article) {
      const rows = Object.keys(data).length === 1 ? parseAssignmentRows(data.rows) : undefined;
      if (!rows) throw new Error('invalid_response');
      if (changes) {
        const sent = new Map(changes.map(row => [row.id, row]));
        if (rows.length !== sent.size || rows.some(row => {
          const requested = sent.get(row.id);
          return !requested || row.taskName !== requested.taskName || row.estimatedHours !== requested.estimatedHours ||
            BigInt(row.version) !== BigInt(requested.version) + 1n;
        })) throw new Error('invalid_response');
      }
      signal.throwIfAborted();
      reply(response, 200, { rows }); return;
    }
    const { boardId, articleId } = article;
    if (data.boardId !== boardId || data.articleId !== articleId || typeof data.title !== 'string' ||
        typeof data.body !== 'string' || typeof data.version !== 'string' || !/^(?:0|[1-9]\d*)$/.test(data.version)) {
      throw new Error('invalid_response');
    }
    signal.throwIfAborted();
    response.setHeader('ETag', `"${data.version}"`);
    reply(response, 200, { boardId, articleId, title: data.title, body: data.body, version: data.version });
  } catch (error) {
    const status = signal.aborted ? 504 : error.message === 'invalid_body' ? 400 : 502;
    reply(response, status, { error: status === 400 ? `invalid_${resource}` : `${resource}_unavailable` });
  } finally {
    clearTimeout(timer);
    response.removeListener('close', disconnect);
  }
}

/** Bounded local session vault for authentication and the opt-in article bridge. */
export function createAuthHandler({ backend, timeoutMs = 8000, ttlMs = 1800000, maxSessions = 64, editor = false, sso, assistantAudit } = {}) {
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 1800000 || !Number.isSafeInteger(maxSessions) || maxSessions < 1 || maxSessions > 256) throw new RangeError('Invalid development session limits');
  const sessions = new Map();
  const gateway = sso && ssoGateway(sso);
  const assistant = editor && assistantAudit && assignmentAssistant(assistantAudit);
  let closed = false;
  // Global as well as per-session limits: creating a new anonymous session does not reset the burst cap.
  let loginWindow = 0; let loginAttempts = 0;
  const disposeSession = session => { clearToken(session); session.controller?.abort(); };
  const remove = id => { const session = sessions.get(id); if (session) disposeSession(session); sessions.delete(id); };
  function sweep() { for (const [id, session] of sessions) if (session.expires <= Date.now()) remove(id); }
  function fresh() {
    sweep();
    if (sessions.size >= maxSessions) return undefined;
    const session = { csrf: random(), expires: Date.now() + ttlMs, token: undefined, controller: undefined, attempts: 0, window: Date.now() };
    const id = random(); sessions.set(id, session); return { id, session };
  }
  function close() { closed = true; for (const id of sessions.keys()) remove(id); }
  async function handle(request, response, url, local) {
    if (closed) { reply(response, 503, { error: 'closed' }); return; }
    const path = url.pathname;
    const endpoint = path.slice('/api/egov/auth/'.length);
    const article = editor && /^articles\/([A-Za-z0-9_-]{1,64})\/([1-9]\d*)$/.exec(endpoint);
    const assignments = editor && endpoint === 'assignments';
    const ssoRequest = gateway && ['sso/start', 'sso/finish'].includes(endpoint);
    const approval = assistant && endpoint === 'assistant/approve';
    if ((!article && !assignments && !ssoRequest && !approval && !['session', 'login', 'logout'].includes(endpoint)) ||
        (article && !Number.isSafeInteger(Number(article[2]))) || url.search) {
      reply(response, 404, { error: 'not_found' }); return;
    }
    const methods = article || assignments ? ['GET', 'PATCH'] : [endpoint === 'session' ? 'GET' : 'POST'];
    if (!methods.includes(request.method)) {
      response.setHeader('Allow', methods.join(', ')); reply(response, 405, { error: 'method_rejected' }); return;
    }
    const modifies = request.method !== 'GET';
    if (request.headers['x-stempeed-request'] !== '1' ||
        (request.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(request.headers['sec-fetch-site'])) ||
        (modifies && request.headers.origin !== local)) {
      reply(response, 403, { error: 'csrf_rejected' }); return;
    }
    if (!backend) { reply(response, 503, { error: 'backend_not_configured' }); return; }
    sweep();
    // Cookies on the same loopback host are shared across ports, unlike each server's local vault.
    const cookieName = `stempeed_dev_session_${new URL(local).port}`;
    let id = sessionId(request, cookieName); let session = sessions.get(id);
    if (!session) {
      if (endpoint !== 'session') { reply(response, 401, { error: 'session_expired' }); return; }
      const created = fresh();
      if (!created) { reply(response, 503, { error: 'session_capacity' }); return; }
      ({ id, session } = created); setCookie(response, cookieName, id, ttlMs);
    }
    const csrf = request.headers['x-stempeed-csrf'];
    if (!modifies && (assignments || (article && csrf !== undefined)) && !equal(csrf, session.csrf)) {
      reply(response, 401, { error: 'session_changed' }); return;
    }
    if (modifies && !equal(csrf, session.csrf)) {
      reply(response, 403, { error: 'csrf_rejected' }); return;
    }
    if (endpoint === 'logout') {
      // Upstream logout only expires its browser cookie; it does not revoke a JWT.
      // Delete our only credential copy immediately, even if a login/me request is pending.
      remove(id); setCookie(response, cookieName, '', 0); reply(response, 200, { authenticated: false }); return;
    }
    if (session.controller) { reply(response, 409, { error: 'auth_busy' }); return; }
    if (approval) {
      try {
        const body = await readRequestJson(request, AbortSignal.timeout(timeoutMs), 256);
        if (sessions.get(id) !== session || !equal(csrf, session.csrf) || !session.token || session.expires <= Date.now()) {
          reply(response, 401, { error: 'not_authenticated' }); return;
        }
        const status = assistant.approve(session, sessions, body?.code);
        reply(response, status, { approved: status === 200 });
      } catch (error) { reply(response, error.message === 'invalid_body' ? 400 : 503, { approved: false }); }
      return;
    }
    if (ssoRequest && session.token) { reply(response, 409, { error: 'already_authenticated' }); return; }
    if (endpoint === 'sso/start') { reply(response, 200, { url: gateway.start(session, local) }); return; }
    if (article || assignments) {
      const reference = article ? { boardId: article[1], articleId: Number(article[2]) } : undefined;
      await handleEditorResource(request, response, reference, session, backend, timeoutMs);
      return;
    }
    if (endpoint === 'session' && !session.token) {
      reply(response, 200, { authenticated: false, csrf: session.csrf }); return;
    }
    if (endpoint === 'login' || endpoint === 'sso/finish') {
      if (Date.now() - loginWindow >= 60000) { loginWindow = Date.now(); loginAttempts = 0; }
      if (Date.now() - session.window >= 60000) { session.window = Date.now(); session.attempts = 0; }
      if (session.attempts >= 5 || loginAttempts >= 20) {
        response.setHeader('Retry-After', '60'); reply(response, 429, { error: 'login_limited' }); return;
      }
      session.attempts++; loginAttempts++;
    }
    const controller = new AbortController(); session.controller = controller;
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const disconnect = () => { if (!response.writableEnded) controller.abort(); };
    response.once('close', disconnect);
    const current = () => !closed && sessions.get(id) === session && session.expires > Date.now() && !controller.signal.aborted;
    const upstream = async (path, init = {}) => {
      const result = await fetch(`${backend}${path}`, { ...init, redirect: 'error', signal: controller.signal,
        headers: { Accept: 'application/json', ...init.headers }, credentials: 'omit', cache: 'no-store' });
      if (!result.ok) {
        await result.body?.cancel();
        throw new Error(result.status === 401 || result.status === 403 ? 'not_authenticated' : 'upstream_unavailable');
      }
      return result;
    };
    try {
      if (endpoint === 'login') {
        const input = await readLogin(request, controller.signal);
        clearToken(session); // Cancel outstanding use of the previous account.
        const result = await upstream('/auth/login-jwt', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
        const data = await jsonResponse(result);
        if (data.resultCode === '300') { reply(response, 401, { error: 'login_rejected' }); return; }
        if (data.resultCode !== '200') throw new Error('invalid_response');
        const token = tokenOf(result.headers);
        if (!current()) throw new Error('session_changed');
        session.token = token;
        session.editorAccess = new AbortController();
      } else if (endpoint === 'sso/finish') {
        const fields = await readRequestJson(request, controller.signal, 4096);
        const token = await gateway.exchange(session, local, fields, controller.signal, jsonResponse);
        if (!current()) throw new Error('session_changed');
        session.token = token;
        session.editorAccess = new AbortController();
      }
      const result = await upstream('/auth/me', { headers: { Cookie: `ACCESS_TOKEN=${session.token}` } });
      const data = await jsonResponse(result);
      if (data.resultCode === '401') throw new Error('not_authenticated');
      if (data.resultCode !== '200') throw new Error('invalid_response');
      const user = userOf(data.resultVO);
      if (!current()) throw new Error('session_changed');
      session.userId = user.id;
      if (endpoint === 'login' || endpoint === 'sso/finish') {
        // Rotate both identifiers after authentication; the old anonymous handle is invalid.
        sessions.delete(id); id = random(); session.csrf = random(); sessions.set(id, session);
        setCookie(response, cookieName, id, session.expires - Date.now());
      }
      reply(response, 200, { authenticated: true, csrf: session.csrf, user });
    } catch (error) {
      clearToken(session); // Unknown authentication state always fails closed.
      if (error.message === 'not_authenticated' && endpoint === 'session' && current()) {
        reply(response, 200, { authenticated: false, csrf: session.csrf });
      } else {
        const status = controller.signal.aborted ? 504 : ['invalid_login', 'invalid_body', 'invalid_sso'].includes(error.message) || error instanceof SyntaxError ? 400 :
          error.message === 'not_authenticated' ? 401 : error.message === 'session_changed' ? 409 : 502;
        reply(response, status, { error: status === 400 ? 'invalid_login' : status === 401 ? 'not_authenticated' : 'auth_unavailable' });
      }
    } finally {
      clearTimeout(timer); response.removeListener('close', disconnect);
      session.controller = undefined;
    }
  }
  async function redeem(request, response) {
    if (!assistant) { reply(response, 404, { error: 'not_found' }); return; }
    if (request.method !== 'POST' || request.headers.origin || request.headers['sec-fetch-site'] || request.headers.cookie) {
      reply(response, 403, { error: 'approval_required' }); return;
    }
    sweep();
    try {
      const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.authorization ?? '');
      const result = await assistant.redeem(match?.[1], sessions, backend, timeoutMs, jsonResponse);
      reply(response, result ? 200 : 403, result ?? { error: 'approval_required' });
    } catch { reply(response, 503, { error: 'summary_unavailable' }); }
  }
  return { handle, close, redeem };
}
