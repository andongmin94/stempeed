// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardError, boardQuery, normalizeSearch, parseBoardPage, readBoardJson, maxResponseBytes } from '../examples/egovframe/dist/board-contract.js';
import { article, envelope, search, response } from './fixtures/egovframe.mjs';

const invalid = fn => assert.throws(fn, e => e instanceof BoardError && e.kind === 'invalid_response');
test('eGov contract projects only supported scalar fields into frozen rows', () => {
  const input = envelope(); input.result.user = { password: 'FAKE-DO-NOT-RETAIN' };
  const page = parseBoardPage(input, search());
  assert.deepEqual(page.rows[0], { boardId: search().bbsId, articleId: 1, title: '가상 게시물 1', views: 0, author: '가상 작성자', createdAt: '2026-01-01' });
  assert.ok(Object.isFrozen(page) && Object.isFrozen(page.rows) && Object.isFrozen(page.rows[0]) && Object.isFrozen(page.search));
  assert.equal(JSON.stringify(page).includes('FAKE-DO-NOT-RETAIN'), false);
  input.result.resultList[0].nttSj = 'outside'; assert.equal(page.rows[0].title, '가상 게시물 1');
});
test('eGov request uses title search and URL-encodes text without adding query keys', () => {
  const params = new URLSearchParams(boardQuery({ ...search(), searchWrd: '한글 & pageIndex=99+?' }));
  assert.equal(params.get('searchCnd'), '0'); assert.equal(params.get('pageIndex'), '1');
  assert.equal(params.get('searchWrd'), '한글 & pageIndex=99+?'); assert.equal([...params.keys()].length, 4);
  assert.equal(normalizeSearch({ bbsId: search().bbsId, pageIndex: 1 }).searchWrd, '');
});
for (const [label, patch] of Object.entries({
  emptyId: { bbsId: '' }, pathId: { bbsId: '../admin' }, foreignUrl: { bbsId: 'https://example.test' },
  zeroPage: { pageIndex: 0 }, fractionalPage: { pageIndex: 1.5 }, hugePage: { pageIndex: 2147483648 },
  typedPage: { pageIndex: '1' }, searchType: { searchWrd: 1 }, longSearch: { searchWrd: 'x'.repeat(201) },
})) test(`eGov request rejects ${label}`, () => assert.throws(() => boardQuery({ ...search(), ...patch })));
test('eGov success code is numeric 200, not the old Swagger example zero', () => {
  for (const code of [0, 403, 900]) assert.throws(() => parseBoardPage({ resultCode: code, resultMessage: 'SECRET' }, search()), e => {
    assert.equal(e.kind, 'business'); assert.equal(e.code, code); assert.equal(String(e).includes('SECRET'), false); return true;
  });
  invalid(() => parseBoardPage({ resultCode: '200' }, search()));
});
for (const [label, edit] of Object.entries({
  missingResult: x => { delete x.result; }, missingList: x => { delete x.result.resultList; },
  totalString: x => { x.result.resultCnt = '1'; }, negativeTotal: x => { x.result.resultCnt = -1; },
  fewerTotal: x => { x.result.resultCnt = 0; }, wrongPage: x => { x.result.paginationInfo.currentPageNo = 2; },
  zeroSize: x => { x.result.paginationInfo.recordCountPerPage = 0; }, hugeSize: x => { x.result.paginationInfo.recordCountPerPage = 1001; },
  tooManyRows: x => { x.result.resultList = [article(1), article(2)]; x.result.resultCnt = 2; x.result.paginationInfo.recordCountPerPage = 1; },
  duplicateIds: x => { x.result.resultList = [article(), article()]; x.result.resultCnt = 2; },
  otherBoard: x => { x.result.resultList[0].bbsId = 'OTHER'; },
  unsafeLong: x => { x.result.resultList[0].nttId = 9007199254740992; },
  stringId: x => { x.result.resultList[0].nttId = '1'; },
  nullTitle: x => { x.result.resultList[0].nttSj = null; },
  badViews: x => { x.result.resultList[0].inqireCo = -1; },
  missingAuthor: x => { delete x.result.resultList[0].frstRegisterNm; },
})) test(`eGov contract rejects ${label}`, () => { const input = envelope(); edit(input); invalid(() => parseBoardPage(input, search())); });
test('eGov contract allows null display metadata and empty result pages', () => {
  const item = article(); item.frstRegisterNm = item.frstRegisterPnttm = null;
  assert.equal(parseBoardPage(envelope([item]), search()).rows[0].author, null);
  assert.deepEqual(parseBoardPage(envelope([]), search()).rows, []);
});
test('eGov parser does not execute accessors or custom array iterators', () => {
  const input = envelope(); let calls = 0;
  Object.defineProperty(input.result.resultList[0], 'nttSj', { get() { calls++; return 'bad'; }, enumerable: true });
  invalid(() => parseBoardPage(input, search())); assert.equal(calls, 0);
  const other = envelope(); other.result.resultList[Symbol.iterator] = () => { throw Error('must not invoke'); };
  assert.equal(parseBoardPage(other, search()).rows.length, 1);
  const sparse = envelope(); sparse.result.resultList = new Array(1); invalid(() => parseBoardPage(sparse, search()));
});
test('eGov parser leaves markup as inert string data and rejects missing envelopes', () => {
  const item = article(); item.nttSj = '<img src=x onerror=alert(1)>';
  assert.equal(parseBoardPage(envelope([item]), search()).rows[0].title, item.nttSj);
  for (const input of [null, [], {}, 'login page']) invalid(() => parseBoardPage(input, search()));
});
test('bounded JSON reader accepts declared JSON and rejects HTML or malformed JSON', async () => {
  assert.deepEqual(await readBoardJson(response()), envelope());
  for (const r of [new Response('<html>login</html>'), new Response('{', { headers: { 'Content-Type': 'application/json' } })]) {
    await assert.rejects(readBoardJson(r), e => e.kind === 'invalid_response');
  }
});
test('bounded JSON reader rejects oversized declared and chunked bodies', async () => {
  await assert.rejects(readBoardJson(new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': String(maxResponseBytes + 1) } })), BoardError);
  let cancelled = false;
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(maxResponseBytes + 1)); }, cancel() { cancelled = true; } });
  await assert.rejects(readBoardJson(new Response(stream, { headers: { 'Content-Type': 'application/json' } })), BoardError);
  assert.equal(cancelled, true);
});

test('JSON reader rejects malformed UTF-8 as an invalid response', async () => {
  const r = new Response(new Uint8Array([123, 255, 125]), { headers: { 'Content-Type': 'application/json' } });
  await assert.rejects(readBoardJson(r), e => e.kind === 'invalid_response');
});
