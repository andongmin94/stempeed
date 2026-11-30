// SPDX-License-Identifier: Apache-2.0
/** Development-only, read-only, fixed-route adapter. Never an arbitrary URL proxy. */
export function egovBackend(value) {
  if (value === undefined) return undefined;
  const url = new URL(value);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('EGOV_BACKEND_URL must be a plain HTTP loopback origin');
  }
  return url.origin;
}
export function boardParameters(params) {
  const allowed = new Set(['bbsId', 'pageIndex', 'searchCnd', 'searchWrd']);
  const seen = new Set();
  for (const key of params.keys()) {
    if (!allowed.has(key) || seen.has(key)) throw new TypeError('Unsupported or duplicate query parameter');
    seen.add(key);
  }
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(params.get('bbsId') ?? '') ||
      !/^[1-9][0-9]{0,6}$/.test(params.get('pageIndex') ?? '') ||
      Number(params.get('pageIndex')) > 1_000_000 || params.get('searchCnd') !== '0' ||
      !params.has('searchWrd') || params.get('searchWrd').length > 200) throw new TypeError('Invalid board query');
  return new URLSearchParams(params);
}
function answer(response, status, error) {
  if (response.destroyed || response.writableEnded) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify({ error }));
}
export async function proxyBoard(request, response, search, backend) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET'); answer(response, 405, 'read_only'); return;
  }
  const port = request.socket.localPort;
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const host = request.headers.host;
  // Distinct fixed codes aid diagnostics without echoing headers or credentials.
  if (!hosts.includes(host)) { answer(response, 403, 'invalid_host'); return; }
  if (request.headers.origin && request.headers.origin !== `http://${host}`) {
    answer(response, 403, 'foreign_origin'); return;
  }
  if (request.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(request.headers['sec-fetch-site'])) {
    answer(response, 403, 'cross_site_request'); return;
  }
  let params;
  try { params = boardParameters(search); } catch { answer(response, 400, 'invalid_query'); return; }
  if (!backend) { answer(response, 503, 'backend_not_configured'); return; }
  const url = new URL('/board', backend); url.search = params.toString();
  if (Number(url.port || 80) === port) { answer(response, 503, 'recursive_backend'); return; }
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 10_000);
  const close = () => { if (!response.writableEnded) controller.abort(); };
  response.once('close', close);
  try {
    // No cookie, authorization, Origin, forwarding headers or Set-Cookie is relayed.
    const upstream = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' },
      credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal });
    if (!upstream.ok) {
      await upstream.body?.cancel(); answer(response, upstream.status, 'backend_http_error'); return;
    }
    if (!/^application\/json(?:\s*;|$)/i.test(upstream.headers.get('content-type') ?? '')) {
      await upstream.body?.cancel(); answer(response, 502, 'invalid_backend_content_type'); return;
    }
    const reader = upstream.body?.getReader();
    if (!reader) { answer(response, 502, 'empty_backend_body'); return; }
    const chunks = []; let bytes = 0;
    try {
      while (true) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 2_000_000) {
          await reader.cancel(); answer(response, 502, 'backend_response_too_large'); return;
        }
        chunks.push(part.value);
      }
    } finally { reader.releaseLock(); }
    if (!response.destroyed) {
      response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(Buffer.concat(chunks));
    }
  } catch {
    answer(response, timedOut ? 504 : 502, timedOut ? 'backend_timeout' : 'backend_unavailable');
  } finally {
    clearTimeout(timer); response.removeListener('close', close);
  }
}
