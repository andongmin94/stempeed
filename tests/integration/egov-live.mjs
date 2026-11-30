// SPDX-License-Identifier: Apache-2.0
// Opt-in integration against a disposable pinned official backend, never a mock fallback.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createDevServer } from '../../scripts/serve.mjs';
import { BoardReader } from '../../examples/egovframe/dist/board.js';

const target = JSON.parse(await readFile(new URL('../../integrations/egovframe/target.json', import.meta.url), 'utf8'));
const origin = process.env.EGOV_BASE_URL;
if (!origin) throw new Error('EGOV_BASE_URL is required; start the pinned disposable backend first');
// Validates the literal loopback origin before any request, including optional fixture writes.
const server = createDevServer({ egovOrigin: origin });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const reader = new BoardReader((path, init) => fetch(new URL(path, base), init));

/** Test preparation only: never imported by browser code or the read-only proxy. */
async function provisionDisposableArticle() {
  // These are documented PUBLIC DEMO credentials, not production or repository secrets.
  // Protocol source: the pinned EgovLoginServiceImpl / EgovFileScrty and default HSQL fixture.
  const password = createHash('sha256').update('admin').update('Admin@1234').digest('base64');
  const login = await fetch(new URL('/auth/login-jwt', origin), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ id: 'admin', password, userSe: 'USR' }),
  });
  assert.equal(login.ok, true, 'Disposable fixture login HTTP failed');
  const authenticated = await login.json();
  assert.ok(authenticated.resultCode === 200 || authenticated.resultCode === '200', 'Disposable fixture login refused');
  const cookie = login.headers.getSetCookie().find(value => value.startsWith('ACCESS_TOKEN='))?.split(';')[0];
  assert.ok(cookie, 'Expected demo HttpOnly login cookie');
  const title = `스템피드 조회 실증 ${randomUUID()}`;
  const body = new FormData();
  body.set('bbsId', target.boardId);
  body.set('nttSj', title);
  body.set('nttCn', 'Synthetic CI fixture, no personal information. Destroy this temporary database after testing.');
  body.set('useAt', 'Y');
  body.set('replyAt', 'N');
  body.set('ntceBgnde', '20260101');
  body.set('ntceEndde', '29991231');
  const created = await fetch(new URL('/board', origin), {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { Cookie: cookie, Accept: 'application/json' }, body,
  });
  assert.equal(created.ok, true, 'Disposable fixture creation HTTP failed');
  const result = await created.json();
  assert.equal(result.resultCode, 200, 'Official API refused disposable fixture creation');
  // Never return, print, store or expose the cookie through the application proxy.
  return title;
}

try {
  const query = { bbsId: target.boardId, pageIndex: 1, keyword: '' };
  assert.equal(await reader.load(query), true, JSON.stringify(reader.state));
  let fixtureTitle;
  if (process.env.EGOV_SEED_FIXTURE === '1') {
    // Refuse writes to a populated board. This flag is only for a fresh disposable demo database.
    assert.equal(reader.page.total, 0, 'Fixture seeding requires an empty disposable board');
    assert.equal(reader.dataset.size, 0);
    fixtureTitle = await provisionDisposableArticle();
    assert.equal(await reader.load(query), true, JSON.stringify(reader.state));
    assert.equal(reader.dataset.size, 1, 'The real backend must return the inserted fixture');
    assert.equal(reader.dataset.rows[0].values.title, fixtureTitle);
  }
  assert.ok(reader.dataset.size > 0, 'Nonempty proof requires a real article; only a fresh disposable demo may use EGOV_SEED_FIXTURE=1');
  assert.equal(reader.dataset.dirty, false);
  const total = reader.page.total;
  const rowCount = reader.dataset.size;
  if (fixtureTitle) {
    assert.equal(await reader.load({ ...query, keyword: fixtureTitle }), true, JSON.stringify(reader.state));
    assert.equal(reader.dataset.size, 1, 'Korean title search must return the exact fixture');
    assert.equal(reader.dataset.rows[0].values.title, fixtureTitle);
  }
  assert.equal(await reader.load({ ...query, keyword: `stempeed_no_match_${randomUUID()}` }), true, JSON.stringify(reader.state));
  assert.equal(reader.dataset.size, 0);
  assert.equal(reader.page.total, 0);
  const result = {
    targetCommit: target.commit, checkedAt: new Date().toISOString(), transport: 'HTTP through read-only loopback proxy',
    fixtureProvisionedViaOfficialApi: fixtureTitle !== undefined,
    verifiedRows: rowCount, verifiedTotal: total, koreanTitleSearchVerified: fixtureTitle !== undefined,
    unmatchedQueryRows: 0, datasetClean: true,
    // Fixture setup is not the application's login/save implementation or browser verification.
    loginVerified: false, saveVerified: false, browserE2EVerified: false,
  };
  console.log(JSON.stringify(result, null, 2));
  if (process.env.EGOV_EVIDENCE_PATH) await writeFile(process.env.EGOV_EVIDENCE_PATH, JSON.stringify(result, null, 2) + '\n');
} finally {
  reader.dispose();
  await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
}
