// SPDX-License-Identifier: Apache-2.0
// Only for an isolated checkout of the pinned official backend with its embedded demo HSQLDB.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { createEgovDevServer, backendOrigin } from './serve-egovframe.mjs';
import { chromeDump } from './chrome-check.mjs';
import { BoardClient } from '../examples/egovframe/dist/board-client.js';
const pin = JSON.parse(await readFile(new URL('../integrations/egovframe/upstream.json', import.meta.url), 'utf8'));
const backend = backendOrigin(process.env.STEMPEED_EGOV_BACKEND);
if (!backend || !process.env.STEMPEED_EGOV_SOURCE) throw new Error('Explicit backend origin and pinned source checkout are required');
const exec = promisify(execFile);
const { stdout } = await exec('git', ['-C', process.env.STEMPEED_EGOV_SOURCE, 'rev-parse', 'HEAD']);
assert.equal(stdout.trim(), pin.commit, 'Backend source revision differs from reviewed contract');
let ready = false;
for (let attempt = 0; attempt < 90; attempt++) {
  try {
    const response = await fetch(`${backend}/actuator/health`, { signal: AbortSignal.timeout(1500), redirect: 'error' });
    if (response.ok && (await response.json()).status === 'UP') { ready = true; break; }
  } catch (error) {
    // Startup polling is explicitly bounded; this is not a swallowed runtime failure.
    if (attempt === 89) throw new Error('Pinned backend did not become healthy', { cause: error });
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.equal(ready, true, 'Pinned backend health did not report UP');
const server = createEgovDevServer({ backend });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const origin = `http://127.0.0.1:${server.address().port}`;
const client = new BoardClient((url, init) => fetch(new URL(url, origin), init));
try {
  const search = { bbsId: 'BBSMSTR_AAAAAAAAAAAA', pageIndex: 1, searchWrd: '' };
  const result = await client.load(search);
  assert.equal(result.status, 'ok', 'Official backend must satisfy the pinned wire contract');
  assert.ok(client.dataset.size > 0 && client.page.total > 0, 'Expected official embedded HSQL demo board entries');
  const count = client.dataset.size;
  const title = client.dataset.rows[0].values.title.slice(0, 20);
  assert.ok(title.length > 0);
  const filtered = await client.load({ ...search, searchWrd: title });
  assert.equal(filtered.status, 'ok'); assert.ok(client.dataset.size > 0, 'Real server-side title filtering returned no demo rows');
  const second = await client.load({ ...search, pageIndex: 2 });
  assert.equal(second.status, 'ok'); assert.equal(client.page.search.pageIndex, 2);
  const invalid = await fetch(`${backend}/board?bbsId=${search.bbsId}&pageIndex=0`, { redirect: 'error' });
  assert.equal((await invalid.json()).resultCode, 900, 'Official controller input error code changed');
  let browser = 'not run';
  if (process.env.STEMPEED_BROWSER_CHECK === '1') {
    const rendered = await chromeDump(origin);
    assert.match(rendered.html, /<main[^>]*data-state="ready"/);
    assert.match(rendered.html, /<tbody id="rows">\s*<tr>/);
    browser = rendered.version;
  }
  const report = {
    sourceCommit: pin.commit, backendVersion: pin.version, node: process.version,
    initialRowCount: count, publicList: 'pass', serverSearch: 'pass', secondPage: 'pass',
    backendInputRejection: 'pass', browser,
    notCovered: ['login', 'writes', 'real IME', 'Nexacro', 'KRDS conformance', 'production security'],
  };
  await writeFile(resolve('egovframe-live-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  client.dispose();
  await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
}
