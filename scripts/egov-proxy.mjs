// SPDX-License-Identifier: Apache-2.0
// Development-only, public GET adapter. Never proxy auth, cookies, arbitrary URLs or writes.
export function createBoardProxy(origin) {
  let backend;
  if (origin !== undefined) {
    const url = new URL(origin);
    if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
        Number(url.port) < 1024 || url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      throw new TypeError('EGOV_BASE_URL must be http://127.0.0.1:<port>, without credentials or a path');
    }
    backend = url.origin;
  }
  const send = (response, status, message) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify({ resultCode: status, resultMessage: message }));
  };
  return async (request, response, url) => {
    if (request.method !== 'GET') { response.setHeader('Allow', 'GET'); send(response, 405, 'Read-only integration'); return; }
    const query = url.searchParams;
    const keys = ['bbsId', 'pageIndex', 'searchCnd', 'searchWrd'];
    if ([...query.keys()].some(key => !keys.includes(key)) || keys.some(key => query.getAll(key).length !== 1) ||
        !/^[A-Za-z0-9_]{1,64}$/.test(query.get('bbsId')) || !/^[1-9]\d{0,6}$/.test(query.get('pageIndex')) ||
        Number(query.get('pageIndex')) > 1000000 || query.get('searchCnd') !== '0' || query.get('searchWrd').length > 100) {
      send(response, 400, 'Invalid board query'); return;
    }
    if (!backend) { send(response, 503, 'Set EGOV_BASE_URL to the pinned local backend; no mock fallback'); return; }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const disconnected = () => controller.abort();
    response.once('close', disconnected);
    try {
      const target = new URL('/board', backend);
      target.search = query.toString();
      const upstream = await fetch(target, { method: 'GET', headers: { Accept: 'application/json' },
        redirect: 'error', signal: controller.signal });
      if (!/^application\/json\b/i.test(upstream.headers.get('content-type') ?? '')) throw new Error('Expected JSON');
      if (!upstream.body) throw new Error('Empty upstream body');
      const chunks = [];
      let bytes = 0;
      for await (const chunk of upstream.body) {
        bytes += chunk.byteLength;
        if (bytes > 1024 * 1024) { controller.abort(); throw new Error('Response exceeds one MiB'); }
        chunks.push(Buffer.from(chunk));
      }
      if (response.destroyed) return;
      // Deliberately do not forward Set-Cookie, Location or other upstream headers.
      response.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8' });
      response.end(Buffer.concat(chunks));
    } catch {
      if (!response.destroyed) send(response, 502, 'Local eGovFrame backend unavailable or invalid response');
    } finally {
      clearTimeout(timer);
      response.removeListener('close', disconnected);
    }
  };
}
