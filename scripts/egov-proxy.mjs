// SPDX-License-Identifier: Apache-2.0
import { boardSearchParams } from '../integrations/egovframe-simple/dist/board.js';

/** Deliberately limited development bridge, not an authentication proxy or production gateway. */
export function createEgovProxy(origin) {
  let upstream;
  if (origin !== undefined) {
    upstream = new URL(origin);
    if (upstream.protocol !== 'http:' || upstream.hostname !== '127.0.0.1' ||
        !upstream.port || Number(upstream.port) < 1024 || upstream.username || upstream.password ||
        upstream.pathname !== '/' || upstream.search || upstream.hash) throw new TypeError('Use a loopback backend origin with an explicit port');
  }
  return async (request, response) => {
    const fail = (status, code) => {
      if (response.destroyed || response.writableEnded) return;
      response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(JSON.stringify({ error: code }));
    };
    if (!upstream) { fail(503, 'backend_not_configured'); return; }
    const host = request.headers.host ?? '';
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host) ||
        (request.headers.origin && request.headers.origin !== `http://${host}`) ||
        request.headers['sec-fetch-site'] === 'cross-site') { fail(403, 'origin_rejected'); return; }
    const incoming = new URL(request.url, 'http://localhost');
    const allowed = new Set(['bbsId', 'pageIndex', 'searchCnd', 'searchWrd']);
    if ([...incoming.searchParams.keys()].some(key => !allowed.has(key) || incoming.searchParams.getAll(key).length !== 1) ||
        (incoming.searchParams.has('searchCnd') && incoming.searchParams.get('searchCnd') !== '0')) {
      fail(400, 'invalid_query'); return;
    }
    let query;
    try {
      query = boardSearchParams({
        bbsId: incoming.searchParams.get('bbsId') ?? '',
        pageIndex: incoming.searchParams.has('pageIndex') ? Number(incoming.searchParams.get('pageIndex')) : 1,
        searchWrd: incoming.searchParams.get('searchWrd') ?? '',
      });
    } catch { fail(400, 'invalid_query'); return; }
    const target = new URL('/board', upstream);
    target.search = query.toString();
    const controller = new AbortController();
    const abort = () => controller.abort();
    response.once('close', abort);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort(); }, 10000);
    try {
      const remote = await fetch(target, {
        method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit',
        redirect: 'error', signal: controller.signal,
      });
      if (!remote.ok) { await remote.body?.cancel(); fail(remote.status, 'upstream_http_error'); return; }
      if (!/^application\/json(?:\s*;|$)/i.test(remote.headers.get('content-type') ?? '') || !remote.body) {
        await remote.body?.cancel(); fail(502, 'upstream_not_json'); return;
      }
      const reader = remote.body.getReader();
      const chunks = []; let size = 0;
      try {
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          size += chunk.value.byteLength;
          if (size > 2 * 1024 * 1024) { await reader.cancel(); fail(502, 'upstream_too_large'); return; }
          chunks.push(chunk.value);
        }
      } finally { reader.releaseLock(); }
      const bytes = Buffer.concat(chunks);
      JSON.parse(bytes.toString('utf8')); // Reject HTML/invalid payloads; never forward upstream cookies or headers.
      if (!response.destroyed) {
        response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        response.end(bytes);
      }
    } catch { fail(timedOut ? 504 : 502, timedOut ? 'upstream_timeout' : 'upstream_unavailable'); }
    finally { clearTimeout(timer); response.removeListener('close', abort); }
  };
}
