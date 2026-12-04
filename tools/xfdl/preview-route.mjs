// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';

const assets = new Map([
  ['/preview/screen.js', ['screen.js', 'text/javascript; charset=utf-8']],
  ['/preview/screen.css', ['screen.css', 'text/css; charset=utf-8']],
]);

export function screenPreview(filename) {
  if (typeof filename !== 'string' || extname(filename).toLowerCase() !== '.html') throw new TypeError('Expected a screen HTML file');
  const file = resolve(filename);
  return async function serve(request, response, url) {
    const html = url.pathname === '/preview/';
    const asset = assets.get(url.pathname);
    if (url.search || (!html && !asset)) {
      response.writeHead(404).end(); return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end(); return;
    }
    try {
      const body = await readFile(html ? file : new URL(asset[0], import.meta.url));
      if (html) {
        const revision = createHash('sha256').update(body).digest('hex');
        response.setHeader('ETag', '"' + revision + '"');
        // Navigation timing exposes the revision of the document the browser actually rendered.
        response.setHeader('Server-Timing', 'screen;desc="' + revision + '"');
      }
      response.writeHead(200, { 'Content-Type': html ? 'text/html; charset=utf-8' : asset[1] });
      response.end(request.method === 'HEAD' ? undefined : body);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    }
  };
}
