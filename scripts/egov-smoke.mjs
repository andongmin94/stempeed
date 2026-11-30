// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createDevServer } from './serve.mjs';
import { BoardQuery, backendRevision } from '../examples/egovframe/dist/board.js';
if (!process.env.EGOV_BACKEND_URL) throw new Error('An explicit local seeded backend is required; no mock fallback');
const server = createDevServer({ egovBackend: process.env.EGOV_BACKEND_URL });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const q = new BoardQuery((path, init) => fetch(base + path, init));
try {
  const search = { boardId: 'BBSMSTR_AAAAAAAAAAAA', page: 1, keyword: '' };
  const first = await q.load(search); assert.equal(first.kind, 'loaded', JSON.stringify(first));
  assert.ok(q.dataset.size > 0, 'The pinned sample seed must contain articles');
  assert.equal(q.dataset.dirty, false);
  const title = q.dataset.rows[0].values.title;
  const second = await q.load({ ...search, keyword: title }); assert.equal(second.kind, 'loaded');
  assert.ok(q.dataset.rows.some(row => row.values.title === title), 'Title search must return the selected seeded article');
  console.log(`PASS real eGovFrame board listing + title search, source ${backendRevision}`);
  console.log(`Validated ${q.dataset.size} row(s); no user tokens or response bodies logged.`);
} finally { q.dispose(); await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }); }
