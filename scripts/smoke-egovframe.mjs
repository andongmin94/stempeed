// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Dataset } from '../packages/data/dist/index.js';
import { BoardQuery, EgovBoardClient, boardSchema } from '../integrations/egovframe-simple/dist/board.js';
import { createDevServer } from './serve.mjs';

const origin = process.env.EGOV_BACKEND_ORIGIN;
if (!origin) throw new Error('EGOV_BACKEND_ORIGIN is required; live tests never fall back to fixtures');
// This experiment permits only an isolated local backend, not an institutional server.
const proxy = createDevServer({ egovOrigin: origin });
const pinned = JSON.parse(await readFile(new URL('../integrations/egovframe-simple/upstream.json', import.meta.url), 'utf8'));
const bbsId = 'BBSMSTR_AAAAAAAAAAAA';
const deadline = Date.now() + 120000;
let ready = false;
while (Date.now() < deadline) {
  try {
    const response = await fetch(new URL(`/board?bbsId=${bbsId}`, origin), { signal: AbortSignal.timeout(2000), credentials: 'omit', redirect: 'error' });
    ready = response.ok;
    await response.body?.cancel();
    if (ready) break;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    // Startup polling only. Never retry a mutation or substitute a synthetic response.
  }
  await delay(500);
}
assert.ok(ready, 'Pinned Java backend did not become ready');
const dataset = new Dataset([], { schema: boardSchema });
const query = new BoardQuery(new EgovBoardClient(new URL('/', origin).href), dataset);
const page = await query.load({ bbsId });
assert.ok(page && page.total > 0, 'Official HSQL seed board must contain data');
assert.ok(dataset.size > 0); assert.equal(dataset.dirty, false);
assert.ok(dataset.rows.every(row => row.values.bbsId === bbsId));
await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
try {
  const throughProxy = await new EgovBoardClient(`http://127.0.0.1:${proxy.address().port}/api/egov/`).list({ bbsId });
  assert.equal(throughProxy.total, page.total);
  assert.deepEqual(throughProxy.items, dataset.rows.map(row => row.values));
  const empty = await query.load({ bbsId, searchWrd: 'STEMPEED_NO_MATCH_2845ce9cf086' });
  assert.equal(empty.total, 0); assert.equal(dataset.size, 0);
  console.log(JSON.stringify({
    test: 'pinned-java-backend-list-and-proxy', upstreamCommit: pinned.commit,
    initialTotal: page.total, result: 'passed', browserE2E: false, authenticatedSave: false,
  }));
} finally {
  query.dispose(); proxy.closeAllConnections(); await new Promise(resolve => proxy.close(resolve));
}
