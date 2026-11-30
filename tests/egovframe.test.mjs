// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get as httpGet } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Dataset, DatasetNotificationError } from '../packages/data/dist/index.js';
import { EgovBoardClient, BoardQuery, EgovReadError, boardSchema, parseBoardPage, boardSearchParams } from '../integrations/egovframe-simple/dist/board.js';
import { createDevServer } from '../scripts/serve.mjs';
import { sourceViolations } from '../scripts/check-policy.mjs';

// Synthetic public records, not captured institution data. Not a substitute for the live upstream test.
const bbsId = 'BBSMSTR_AAAAAAAAAAAA';
const row = (title = '가상 게시물') => ({ bbsId, nttId: 1, nttSj: title, inqireCo: 0, frstRegisterNm: null, frstRegisterPnttm: '2026-11-30' });
const envelope = (items = [row()]) => ({ resultCode: 200, resultMessage: 'unused', result: {
  resultList: items, resultCnt: items.length,
  paginationInfo: { currentPageNo: 1, recordCountPerPage: 10, totalRecordCount: items.length },
  user: { ignoredSensitiveMetadata: 'NOT-A-REAL-USER' },
} });
const response = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json;charset=UTF-8' } });
const failure = kind => error => error instanceof EgovReadError && error.kind === kind;
const client = request => new EgovBoardClient('http://127.0.0.1:18080/', request);
const data = () => new Dataset([row('old')], { schema: boardSchema });
const deferred = () => { let resolve; let reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const snapshot = dataset => ({ rows: dataset.rows, revision: dataset.revision, changes: dataset.getChanges() });
async function serve(context, server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('adapter maps only display columns and freezes rows/page', () => {
  const input = envelope(); input.result.resultList[0].extra = 'unused';
  const page = parseBoardPage(input);
  assert.deepEqual(page.items, [row()]); assert.equal(page.total, 1);
  assert.ok(Object.isFrozen(page)); assert.ok(Object.isFrozen(page.items)); assert.ok(Object.isFrozen(page.items[0]));
  assert.equal(JSON.stringify(page).includes('NOT-A-REAL-USER'), false);
});
test('empty response page is valid', () => assert.deepEqual(parseBoardPage(envelope([])).items, []));
for (const [name, mutate] of Object.entries({
  badEnvelope: value => { value.resultCode = '200'; },
  badId: value => { value.result.resultList[0].nttId = Number.MAX_SAFE_INTEGER + 1; },
  badTitle: value => { value.result.resultList[0].nttSj = {}; },
  missingNullable: value => { delete value.result.resultList[0].frstRegisterNm; },
  negativeCount: value => { value.result.resultCnt = -1; },
  countMismatch: value => { value.result.paginationInfo.totalRecordCount = 3; },
  wrongPage: value => { value.result.paginationInfo.currentPageNo = 0; },
  duplicateRows: value => { value.result.resultList.push(row()); value.result.resultCnt = 2; value.result.paginationInfo.totalRecordCount = 2; },
})) test(`adapter rejects ${name}`, () => {
  const value = envelope(); mutate(value); assert.throws(() => parseBoardPage(value), failure('protocol'));
});
test('application failure with HTTP success never echoes upstream messages', async () => {
  const secret = 'FAKE-PRIVATE-ERROR';
  await assert.rejects(client(async () => response({ resultCode: 900, resultMessage: secret })).list({ bbsId }), error => {
    assert.equal(error.kind, 'application'); assert.equal(error.status, 900);
    assert.equal(String(error).includes(secret), false); return true;
  });
});
test('requests use encoded search and never send authentication or follow redirects', async () => {
  const c = new EgovBoardClient('http://127.0.0.1:18080/api/egov/', async (url, init) => {
    assert.equal(url.pathname, '/api/egov/board');
    assert.equal(url.searchParams.get('searchWrd'), '한글 & #=?');
    assert.equal(url.searchParams.get('searchCnd'), '0');
    assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error'); assert.equal(init.method, 'GET');
    assert.equal(new Headers(init.headers).get('authorization'), null); return response(envelope());
  });
  await c.list({ bbsId, searchWrd: '한글 & #=?' });
});
test('invalid query is rejected before network and invalid config before construction', async () => {
  let called = 0; const c = client(async () => { called++; return response(envelope()); });
  for (const search of [{ bbsId: '../admin' }, { bbsId, pageIndex: 0 }, { bbsId, pageIndex: 1.5 }, { bbsId, pageIndex: 100001 }, { bbsId, searchWrd: '\n' }]) {
    await assert.rejects(c.list(search), TypeError);
  }
  assert.equal(called, 0);
  for (const base of ['ftp://localhost/', 'http://user:secret@localhost/', 'http://localhost/?token=x', 'http://localhost/#x', 'http://localhost/prefix']) {
    assert.throws(() => new EgovBoardClient(base), TypeError);
  }
});
test('HTTP, content-type and malformed JSON failures remain distinct', async () => {
  await assert.rejects(client(async () => new Response('private', { status: 403 })).list({ bbsId }), error => error.kind === 'http' && error.status === 403);
  await assert.rejects(client(async () => new Response('<html>private</html>')).list({ bbsId }), failure('protocol'));
  await assert.rejects(client(async () => new Response('{', { headers: { 'Content-Type': 'application/json' } })).list({ bbsId }), failure('protocol'));
});
test('response size limit is enforced without retaining upstream body in the error', async () => {
  await assert.rejects(client(async () => response({ huge: 'x'.repeat(2 * 1024 * 1024) })).list({ bbsId }), failure('protocol'));
});
test('requested board and page must match the response', async () => {
  await assert.rejects(client(async () => response(envelope())).list({ bbsId: 'OTHER' }), failure('protocol'));
  await assert.rejects(client(async () => response(envelope())).list({ bbsId, pageIndex: 2 }), failure('protocol'));
});
test('request criteria are captured before awaiting the response', async () => {
  const pending = deferred(); const search = { bbsId, pageIndex: 1 };
  const result = client(() => pending.promise).list(search); search.bbsId = 'OTHER'; search.pageIndex = 2;
  pending.resolve(response(envelope())); assert.equal((await result).pageIndex, 1);
});
test('abort and timeout are reported without retry', async () => {
  let calls = 0;
  const request = (_url, init) => new Promise((_resolve, reject) => {
    calls++; init.signal.addEventListener('abort', () => reject(new Error('abort')), { once: true });
  });
  const c = new EgovBoardClient('http://127.0.0.1:18080/', request, 10);
  await assert.rejects(c.list({ bbsId }), failure('timeout')); assert.equal(calls, 1);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(c.list({ bbsId }, controller.signal), failure('aborted')); assert.equal(calls, 1);
});
test('accepted page populates the existing Dataset as a clean baseline', async () => {
  const dataset = data(); const query = new BoardQuery(client(async () => response(envelope())), dataset);
  const page = await query.load({ bbsId }); assert.equal(page.total, 1);
  assert.equal(dataset.rows[0].values.nttSj, '가상 게시물'); assert.equal(dataset.dirty, false);
});
test('a late stale response cannot overwrite a newer result even when transport ignores abort', async () => {
  const first = deferred(); let calls = 0; const dataset = data();
  const query = new BoardQuery(client(() => ++calls === 1 ? first.promise : Promise.resolve(response(envelope([row('new')])))), dataset);
  const old = query.load({ bbsId }); await query.load({ bbsId }); first.resolve(response(envelope([row('stale')])));
  assert.equal(await old, undefined); assert.equal(dataset.rows[0].values.nttSj, 'new');
});
test('malformed last row leaves the entire Dataset and baseline unchanged', async () => {
  const dataset = data(); const before = snapshot(dataset); const bad = row(); bad.nttId = 2; bad.nttSj = null;
  const query = new BoardQuery(client(async () => response(envelope([row(), bad]))), dataset);
  await assert.rejects(query.load({ bbsId }), failure('protocol')); assert.deepEqual(snapshot(dataset), before);
});
test('local edits before a request prevent network; edits during a request are never overwritten', async () => {
  const pending = deferred(); const dataset = data(); let calls = 0;
  const query = new BoardQuery(client(() => { calls++; return pending.promise; }), dataset);
  const loading = query.load({ bbsId }); dataset.update(dataset.rows[0].id, { nttSj: 'local' });
  await assert.rejects(query.load({ bbsId }), failure('local_edits')); assert.equal(calls, 1);
  pending.resolve(response(envelope())); await assert.rejects(loading, failure('local_edits'));
  assert.equal(dataset.rows[0].values.nttSj, 'local'); assert.equal(dataset.dirty, true);
});
test('cancel and disposal discard pending results', async () => {
  for (const method of ['cancel', 'dispose']) {
    const pending = deferred(); const dataset = data(); const before = snapshot(dataset);
    const query = new BoardQuery(client(() => pending.promise), dataset);
    const loading = query.load({ bbsId }); query[method](); pending.resolve(response(envelope()));
    assert.equal(await loading, undefined); assert.deepEqual(snapshot(dataset), before);
    if (method === 'dispose') await assert.rejects(query.load({ bbsId }), /disposed/);
  }
});
test('invalid new criteria do not cancel a valid in-flight request', async () => {
  const pending = deferred(); const dataset = data(); const query = new BoardQuery(client(() => pending.promise), dataset);
  const loading = query.load({ bbsId }); await assert.rejects(query.load({ bbsId, pageIndex: 0 }), TypeError);
  pending.resolve(response(envelope())); assert.equal((await loading).total, 1);
});
test('committed subscriber errors propagate even if subscriber also cancels the query', async () => {
  const dataset = data(); const query = new BoardQuery(client(async () => response(envelope())), dataset);
  dataset.subscribe(() => { query.cancel(); throw new Error('subscriber'); });
  await assert.rejects(query.load({ bbsId }), error => error instanceof DatasetNotificationError && error.committed);
  assert.equal(dataset.rows[0].values.nttSj, '가상 게시물');
});
test('proxy fails closed when not configured and supports only its fixed read route', async context => {
  const base = await serve(context, createDevServer());
  assert.equal((await fetch(`${base}/api/egov/board?bbsId=${bbsId}`)).status, 503);
  assert.equal((await fetch(`${base}/api/egov/login`)).status, 404);
  assert.equal((await fetch(`${base}/api/egov/board`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${base}/api/egov/board`, { method: 'HEAD' })).status, 405);
  assert.match((await fetch(`${base}/egovframe`)).headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match((await fetch(base)).headers.get('content-security-policy'), /connect-src 'none'/);
  for (const origin of ['https://example.com/', 'http://127.0.0.1/', 'http://127.0.0.1:8080/other', 'http://user:secret@127.0.0.1:8080/', 'http://127.0.0.1:8080/?url=other']) {
    assert.throws(() => createDevServer({ egovOrigin: origin }), TypeError);
  }
});
test('proxy forwards only allowlisted search parameters and never cookies or authorization', async context => {
  let count = 0;
  const upstream = await serve(context, createServer((req, res) => {
    count++; const url = new URL(req.url, 'http://localhost'); assert.equal(url.pathname, '/board');
    assert.equal(url.searchParams.get('searchWrd'), '한글 &');
    assert.equal(req.headers.cookie, undefined); assert.equal(req.headers.authorization, undefined);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': 'NEVER_FORWARD=1' }); res.end(JSON.stringify(envelope()));
  }));
  const base = await serve(context, createDevServer({ egovOrigin: upstream }));
  const url = `${base}/api/egov/board?${boardSearchParams({ bbsId, searchWrd: '한글 &' })}`;
  const result = await fetch(url, { headers: { Cookie: 'DO_NOT_SEND=1', Authorization: 'Bearer not-a-real-token' } });
  assert.equal(result.status, 200); assert.equal(result.headers.get('set-cookie'), null);
  assert.equal(parseBoardPage(await result.json()).total, 1); assert.equal(count, 1);
  for (const suffix of ['&url=http://example.com', '&bbsId=OTHER', '&searchCnd=1']) assert.equal((await fetch(url + suffix)).status, 400);
  assert.equal((await fetch(url, { headers: { Origin: 'https://other.example' } })).status, 403);
  const rejectedHost = await new Promise((resolve, reject) => {
    const request = httpGet(url, { headers: { Host: 'attacker.example:4173' } }, result => {
      result.resume(); result.on('end', () => resolve(result.statusCode));
    });
    request.on('error', reject);
  });
  assert.equal(rejectedHost, 403);
  assert.equal(count, 1);
});
test('proxy does not follow upstream redirects', async context => {
  let count = 0;
  const upstream = await serve(context, createServer((_req, res) => { count++; res.writeHead(302, { Location: '/private' }); res.end(); }));
  const base = await serve(context, createDevServer({ egovOrigin: upstream }));
  assert.equal((await fetch(`${base}/api/egov/board?bbsId=${bbsId}`)).status, 502); assert.equal(count, 1);
});
test('new integration source remains dependency-free and all browser module URLs resolve', async context => {
  for (const path of ['integrations/egovframe-simple/src/board.ts', 'examples/egovframe/src/main.ts']) {
    assert.deepEqual(sourceViolations(await readFile(new URL(`../${path}`, import.meta.url), 'utf8')), []);
  }
  const base = await serve(context, createDevServer());
  const pending = [new URL('/examples/egovframe/dist/main.js', base).href]; const visited = new Set();
  while (pending.length) {
    const url = pending.pop(); if (visited.has(url)) continue; visited.add(url);
    const result = await fetch(url); assert.equal(result.status, 200, url);
    for (const match of (await result.text()).matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)) {
      assert.ok(match[1].startsWith('.')); pending.push(new URL(match[1], url).href);
    }
  }
  assert.ok(visited.has(new URL('/integrations/egovframe-simple/dist/board.js', base).href));
  assert.equal((await fetch(`${base}/integrations/egovframe-simple/src/board.ts`)).status, 404);
});
