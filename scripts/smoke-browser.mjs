// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createDevServer } from './serve.mjs';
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
