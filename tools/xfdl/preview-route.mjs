// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

export function screenPreview(filename) {
  if (typeof filename !== 'string' || extname(filename).toLowerCase() !== '.html') throw new TypeError('Expected a screen HTML file');
  const file = resolve(filename);
  return async function serve(request, response, url) {
    if (url.search || !['/preview/', '/preview/screen.js'].includes(url.pathname)) {
      response.writeHead(404).end(); return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
    }
    const html = url.pathname === '/preview/';
    try {
      const body = await readFile(html ? file : new URL('./screen.js', import.meta.url));
      if (html) {
        const revision = createHash('sha256').update(body).digest('hex');
        response.setHeader('ETag', '"' + revision + '"');
        // Navigation timing exposes the revision of the document the browser actually rendered.
        response.setHeader('Server-Timing', 'screen;desc="' + revision + '"');
      }
      response.writeHead(200, { 'Content-Type': html ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  };
}
