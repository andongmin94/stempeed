// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardQuery, BoardError, parseBoardPage, boardPath } from '../examples/egovframe/dist/board.js';
import { boardResponse, response, search, deferred } from './fixtures/egovframe.mjs';

const snapshot = q => JSON.stringify({ rows: q.dataset.rows, changes: q.dataset.getChanges(), revision: q.dataset.revision });
function failure(fn, kind) { assert.throws(fn, error => error instanceof BoardError && error.kind === kind); }

test('board parser projects validated rows and drops user metadata', () => {
  const data = boardResponse(); const page = parseBoardPage(data, search);
  assert.deepEqual(page.rows[0], { boardId: search.boardId, articleId: '1', title: '가상 게시물', views: 3, author: '가상 작성자', createdAt: '2026-11-30' });
  assert.equal(JSON.stringify(page).includes('TEST-ONLY'), false);
  assert.ok(Object.isFrozen(page) && Object.isFrozen(page.rows) && Object.isFrozen(page.rows[0]));
  data.result.resultList[0].nttSj = 'outside'; assert.equal(page.rows[0].title, '가상 게시물');
});
test('empty result and nullable metadata are explicit, not fabricated defaults', () => {
  const data = boardResponse(); data.result.resultList = []; data.result.resultCnt = 0; data.result.paginationInfo.totalRecordCount = 0;
  assert.deepEqual(parseBoardPage(data, search).rows, []);
  const nullable = boardResponse(); nullable.result.resultList[0].frstRegisterNm = null; nullable.result.resultList[0].frstRegisterPnttm = null;
  assert.equal(parseBoardPage(nullable, search).rows[0].author, null);
});
for (const [name, mutate] of Object.entries({
  envelope: d => { d.resultCode = '200'; },
  payload: d => { d.result = null; },
  page: d => { d.result.paginationInfo.currentPageNo = 2; },
  count: d => { d.result.resultCnt = '1'; },
  countMismatch: d => { d.result.paginationInfo.totalRecordCount = 2; },
  pageSize: d => { d.result.paginationInfo.recordCountPerPage = 0; },
  title: d => { d.result.resultList[0].nttSj = 1; },
  id: d => { d.result.resultList[0].nttId = Number.MAX_SAFE_INTEGER + 1; },
  stringId: d => { d.result.resultList[0].nttId = '1'; },
  wrongBoard: d => { d.result.resultList[0].bbsId = 'OTHER'; },
  missingAuthor: d => { delete d.result.resultList[0].frstRegisterNm; },
  negativeViews: d => { d.result.resultList[0].inqireCo = -1; },
  notList: d => { d.result.resultList = {}; },
  duplicate: d => { d.result.resultList.push(d.result.resultList[0]); d.result.resultCnt = d.result.paginationInfo.totalRecordCount = 2; },
})) test(`board parser rejects ${name}`, () => { const d = boardResponse(); mutate(d); failure(() => parseBoardPage(d, search), 'protocol'); });
test('HTTP-200 application error is not a successful empty list', () => {
  failure(() => parseBoardPage({ resultCode: 900, resultMessage: 'FAKE-SENSITIVE-TEXT' }, search), 'application');
  try { parseBoardPage({ resultCode: 900, resultMessage: 'FAKE-SENSITIVE-TEXT' }, search); }
  catch (error) { assert.equal(String(error).includes('FAKE-SENSITIVE'), false); }
});
test('query URL encodes Korean and separators without inserting another parameter', () => {
  const url = new URL(boardPath({ ...search, keyword: '한글 & pageIndex=2+#' }), 'http://example.test');
  assert.equal(url.pathname, '/api/egov/board'); assert.equal(url.searchParams.getAll('pageIndex').length, 1);
  assert.equal(url.searchParams.get('searchWrd'), '한글 & pageIndex=2+#');
});
for (const patch of [{ page: 0 }, { page: 1.2 }, { page: 1_000_001 }, { boardId: '../admin' }, { keyword: 'x'.repeat(201) }]) {
  test(`query refuses invalid input ${JSON.stringify(patch).slice(0, 35)}`, () => assert.throws(() => boardPath({ ...search, ...patch }), TypeError));
}
test('success passes read-only no-credential fetch options and commits exactly once', async () => {
  let calls = 0;
  const q = new BoardQuery(async (path, init) => {
    calls++; assert.match(path, /^\/api\/egov\/board\?/); assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error'); assert.equal(init.cache, 'no-store');
    assert.ok(init.signal instanceof AbortSignal); assert.equal(new Headers(init.headers).has('Authorization'), false);
    return response();
  });
  assert.equal((await q.load(search)).kind, 'loaded'); assert.equal(calls, 1);
  assert.equal(q.dataset.size, 1); assert.equal(q.dataset.dirty, false); assert.equal(q.dataset.revision, 1); q.dispose();
});
test('malformed replacement preserves previous rows, original and revision', async () => {
  let value = boardResponse(); const q = new BoardQuery(async () => response(value));
  await q.load(search); const before = snapshot(q);
  value = boardResponse('new'); value.result.resultList.push({ broken: true });
  const result = await q.load(search); assert.equal(result.kind, 'failed'); assert.equal(result.error.kind, 'protocol');
  assert.equal(snapshot(q), before); q.dispose();
});
for (const [name, fetcher, expected, code] of [
  ['http', async () => new Response('no', { status: 401 }), 'http', 401],
  ['application', async () => response({ resultCode: 403 }), 'application', 403],
  ['content-type', async () => new Response('<html>not JSON</html>'), 'protocol'],
  ['malformed-json', async () => new Response('{', { headers: { 'Content-Type': 'application/json' } }), 'protocol'],
  ['network', async () => { throw Error('PRIVATE-ENDPOINT'); }, 'network'],
]) test(`transport handles ${name} without retry or private error content`, async () => {
  let calls = 0; const q = new BoardQuery(async (...args) => { calls++; return fetcher(...args); });
  const result = await q.load(search); assert.equal(result.kind, 'failed'); assert.equal(result.error.kind, expected);
  if (code) assert.equal(result.error.code, code);
  assert.equal(calls, 1); assert.equal(q.dataset.revision, 0); assert.equal(JSON.stringify(result).includes('PRIVATE'), false); q.dispose();
});
test('old late success cannot overwrite a newer result even if fetch ignores cancellation', async () => {
  const old = deferred(); let calls = 0;
  const q = new BoardQuery(() => ++calls === 1 ? old.promise : Promise.resolve(response(boardResponse('new'))));
  const first = q.load(search); assert.equal((await q.load(search)).kind, 'loaded');
  old.resolve(response(boardResponse('old'))); assert.equal((await first).kind, 'superseded');
  assert.equal(q.dataset.rows[0].values.title, 'new'); assert.equal(q.dataset.revision, 1); q.dispose();
});
test('new invalid query still invalidates the older request', async () => {
  const old = deferred(); const q = new BoardQuery(() => old.promise);
  const first = q.load(search); await assert.rejects(q.load({ ...search, page: 0 }), TypeError);
  old.resolve(response()); assert.equal((await first).kind, 'superseded'); assert.equal(q.dataset.size, 0); q.dispose();
});
test('late old rejection cannot erase a newer success', async () => {
  const old = deferred(); let calls = 0; const q = new BoardQuery(() => ++calls === 1 ? old.promise : Promise.resolve(response()));
  const first = q.load(search); await q.load(search); old.reject(Error('late'));
  assert.equal((await first).kind, 'superseded'); assert.equal(q.dataset.size, 1); q.dispose();
});
test('explicit cancellation during response body parsing preserves Dataset', async () => {
  const body = deferred(); const entered = deferred();
  const q = new BoardQuery(async () => ({ ok: true, headers: new Headers({ 'Content-Type': 'application/json' }), text() { entered.resolve(); return body.promise; } }));
  const loading = q.load(search); await entered.promise; q.cancel(); body.resolve(JSON.stringify(boardResponse()));
  assert.equal((await loading).kind, 'cancelled'); assert.equal(q.dataset.size, 0); q.dispose();
});
test('timeout is distinguished from a manual cancel', async () => {
  const q = new BoardQuery((_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Error('abort')), { once: true })), 5);
  assert.equal((await q.load(search)).kind, 'timeout'); assert.equal(q.dataset.revision, 0); q.dispose();
});
test('dispose invalidates pending work and rejects reuse', async () => {
  const pending = deferred(); const q = new BoardQuery(() => pending.promise); const loading = q.load(search);
  q.dispose(); q.dispose(); pending.resolve(response()); assert.equal((await loading).kind, 'superseded');
  assert.equal(q.dataset.size, 0); await assert.rejects(q.load(search), /disposed/);
});
test('dirty rows block a query before any request', async () => {
  let calls = 0; const q = new BoardQuery(async () => { calls++; return response(); });
  await q.load(search); q.dataset.update(q.dataset.rows[0].id, { title: 'local edit' });
  const result = await q.load(search); assert.equal(result.error.kind, 'conflict'); assert.equal(calls, 1); q.dispose();
});
test('revision guard protects edits made and accepted during a request', async () => {
  const pending = deferred(); let calls = 0; const q = new BoardQuery(() => ++calls === 1 ? Promise.resolve(response()) : pending.promise);
  await q.load(search); const loading = q.load(search);
  q.dataset.update(q.dataset.rows[0].id, { title: 'local edit' }); q.dataset.acceptChanges();
  pending.resolve(response()); const result = await loading; assert.equal(result.error.kind, 'conflict');
  assert.equal(q.dataset.rows[0].values.title, 'local edit'); q.dispose();
});
test('post-commit subscriber failure is not a network failure or retry', async () => {
  let calls = 0; const q = new BoardQuery(async () => { calls++; return response(); });
  q.dataset.subscribe(() => { throw Error('observer'); }); const result = await q.load(search);
  assert.equal(result.kind, 'notification-error'); assert.equal(q.dataset.size, 1); assert.equal(calls, 1); q.dispose();
});
