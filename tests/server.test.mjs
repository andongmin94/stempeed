// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDevServer } from '../scripts/serve.mjs';

test('development server serves only the allowlist and refuses writes', async context => {
  const server = createDevServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const home = await fetch(base);
  assert.equal(home.status, 200); assert.match(await home.text(), /Dataset Workbench/);
  assert.match(home.headers.get('content-security-policy'), /connect-src 'none'/);
  for (const path of ['/.git/config', '/.env', '/package.json', '/../package.json', '/%2e%2e/package.json', '/node_modules/typescript/package.json']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
  assert.equal((await fetch(base, { method: 'POST' })).status, 405);
  assert.equal(await (await fetch(base, { method: 'HEAD' })).text(), '');
  assert.equal((await fetch(base + '/packages/data/dist/index.js')).status, 200);
});

test('all browser module imports resolve through the explicit allowlist', async context => {
  const server = createDevServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  const pending = ['/examples/workbench/dist/main.js', '/tests/browser/entry.mjs'].map(path => new URL(path, base).href);
  const visited = new Set();
  while (pending.length) {
    const url = pending.pop();
    if (visited.has(url)) continue;
    visited.add(url);
    const response = await fetch(url);
    assert.equal(response.status, 200, url);
    assert.match(response.headers.get('content-type'), /text\/javascript/);
    const source = await response.text();
    for (const match of source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('.'), 'runtime imports stay relative');
      pending.push(new URL(match[1], url).href);
    }
  }
  for (const path of ['/packages/data/dist/schema.js', '/examples/workbench/dist/text-draft.js', '/examples/workbench/dist/workbench.js', '/tests/browser/workbench.mjs']) {
    assert.ok(visited.has(new URL(path, base).href), path);
  }
  const checks = await fetch(base + '/tests/workbench.html');
  assert.equal(checks.status, 200); assert.match(await checks.text(), /tests\/browser\/entry.mjs/);
  assert.match(checks.headers.get('content-security-policy'), /script-src 'self'/);
  for (const path of ['/packages/data/src/schema.ts', '/packages/data/dist/schema.d.ts', '/packages/data/dist/schema.js.map']) {
    assert.equal((await fetch(base + path)).status, 404, path);
  }
});
