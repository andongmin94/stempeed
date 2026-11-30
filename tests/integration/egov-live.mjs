// SPDX-License-Identifier: Apache-2.0
// Opt-in integration against a disposable pinned official backend, never a mock fallback.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createDevServer } from '../../scripts/serve.mjs';
import { BoardReader } from '../../examples/egovframe/dist/board.js';

const target = JSON.parse(await readFile(new URL('../../integrations/egovframe/target.json',import.meta.url),'utf8'));
const origin = process.env.EGOV_BASE_URL;
if (!origin) throw new Error('EGOV_BASE_URL is required; start the pinned disposable backend first');
const server = createDevServer({ egovOrigin: origin });
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const reader = new BoardReader((path, init) => fetch(new URL(path,base), init));
try {
  const query = { bbsId: target.boardId, pageIndex: 1, keyword: '' };
  assert.equal(await reader.load(query), true, JSON.stringify(reader.state));
  assert.ok(reader.dataset.size > 0, 'Expected official seed rows, not a fabricated empty success');
  assert.equal(reader.dataset.dirty,false);
  const total = reader.page.total;
  const rowCount = reader.dataset.size;
  assert.equal(await reader.load({...query,keyword:`stempeed_no_match_${crypto.randomUUID()}`}),true,JSON.stringify(reader.state));
  assert.equal(reader.dataset.size,0);
  assert.equal(reader.page.total,0);
  const result = { targetCommit: target.commit, checkedAt: new Date().toISOString(), transport: 'HTTP through read-only loopback proxy',
    officialSeedRows: rowCount, officialTotal: total, unmatchedQueryRows: 0, datasetClean: true,
    loginVerified: false, saveVerified: false, browserE2EVerified: false };
  console.log(JSON.stringify(result,null,2));
  if(process.env.EGOV_EVIDENCE_PATH) await writeFile(process.env.EGOV_EVIDENCE_PATH,JSON.stringify(result,null,2)+'\n');
} finally {
  reader.dispose();
  await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});
}
