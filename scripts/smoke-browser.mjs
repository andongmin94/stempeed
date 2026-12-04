// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDevServer } from './serve.mjs';
import { createEgovDevServer } from './serve-egovframe.mjs';
import { chromeDump } from './chrome-check.mjs';
const server = createDevServer();
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
try {
  const result = await chromeDump(`http://127.0.0.1:${server.address().port}/tests/workbench.html`);
  assert.match(result.html, /<html[^>]*data-test-result="pass"/);
  const counts = result.html.match(/<title>Stempeed DOM checks: (\d+)\/(\d+)<\/title>/);
  assert.ok(counts && Number(counts[2]) >= 27 && counts[1] === counts[2], 'All browser checks must actually execute');
  console.log(`Actual-URL Workbench: ${counts[1]}/${counts[2]} DOM checks; ${result.version}`);
} finally {
  await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
}

// Save after the browser receives the document but before the first live-preview poll returns.
const dir = await mkdtemp(join(tmpdir(), 'stempeed-preview-browser-'));
const file = join(dir, 'screen.html');
const page = heading => '<!doctype html><html><head><script type="module" src="/preview/screen.js"></script></head>' +
  '<body><h1>' + heading + '</h1></body></html>';
const preview = createEgovDevServer({ previewScreen: file });
let saved = false;
preview.prependListener('request', request => {
  if (request.url === '/preview/' && request.method === 'HEAD' && !saved) {
    writeFileSync(file, page('First save'));
    saved = true;
  }
});
try {
  await writeFile(file, page('Original'));
  await new Promise((resolve, reject) => { preview.once('error', reject); preview.listen(0, '127.0.0.1', resolve); });
  const result = await chromeDump('http://127.0.0.1:' + preview.address().port + '/preview/');
  assert.ok(saved && result.html.includes('<h1>First save</h1>'), 'Initial preview must reload the first saved edit');
  console.log('XFDL first-save preview reloaded; ' + result.version);
} finally {
  await new Promise(resolve => { preview.closeAllConnections(); preview.close(resolve); });
  await rm(dir, { recursive: true, force: true });
}
