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
