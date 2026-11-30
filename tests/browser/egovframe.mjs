// SPDX-License-Identifier: Apache-2.0
import { mountBoard } from '../../examples/egovframe/dist/page.js';
import { BoardQuery } from '../../examples/egovframe/dist/board.js';
import { boardResponse, response, deferred } from '../fixtures/egovframe.mjs';
const assert = (value, message) => { if (!value) throw new Error(message); };
const equal = (a, b, message) => assert(Object.is(a, b), `${message}: ${a} !== ${b}`);
async function settled(root) {
  for (let n = 0; n < 100; n++) {
    if (root.dataset.queryState !== 'loading') return;
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  throw new Error('UI did not settle');
}
function fixture(fetcher) {
  const root = document.createElement('main'); root.id = 'egov-test';
  // Fixed fixture markup; response values are NEVER interpolated into HTML.
  root.innerHTML = '<code id="backend-revision"></code><form id="board-search"><input id="board-id" value="BBSMSTR_AAAAAAAAAAAA"><input id="keyword"><button>조회</button></form>' +
    '<p id="board-status"></p><p id="board-count"></p><button id="cancel-query">취소</button><button id="previous-page">이전</button><button id="next-page">다음</button><table><tbody id="articles"></tbody></table>';
  document.body.append(root);
  const query = new BoardQuery(fetcher); const app = mountBoard(root, query);
  return { root, query, find: selector => root.querySelector(selector),
    submit: () => root.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    cleanup: () => { app.dispose(); root.remove(); } };
}
export async function runBoardChecks() {
  const results = [];
  async function test(name, fetcher, check) {
    const f = fixture(fetcher);
    try { await check(f); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: String(error) }); }
    finally { f.cleanup(); }
  }
  await test('idle does not fabricate rows or call the backend', async () => { throw Error('unexpected fetch'); }, async f => {
    equal(f.query.dataset.size, 0, 'rows'); equal(f.root.dataset.queryState, 'idle', 'state');
    assert(f.find('#cancel-query').disabled && f.find('#next-page').disabled, 'idle actions');
  });
  await test('successful HTTP-shaped fixture renders from Dataset', async () => response(), async f => {
    f.submit(); await settled(f.root);
    equal(f.root.dataset.queryState, 'loaded', 'state'); equal(f.find('#articles').children.length, 1, 'row');
    assert(f.find('#board-count').textContent.includes('전체 1건'), 'count'); equal(f.query.dataset.dirty, false, 'baseline');
  });
  await test('HTML-looking titles are text, not executable DOM', async () => response(boardResponse('<img src=x onerror=alert(1)>')), async f => {
    f.submit(); await settled(f.root); equal(f.find('#articles').querySelectorAll('img').length, 0, 'no img');
    assert(f.find('#articles').textContent.includes('<img'), 'literal title');
  });
  let fail = false;
  await test('backend failure preserves displayed accepted rows', async () => fail ? new Response('offline', { status: 503 }) : response(), async f => {
    f.submit(); await settled(f.root); const before = f.find('#articles').textContent;
    fail = true; f.submit(); await settled(f.root);
    equal(f.find('#articles').textContent, before, 'old result'); assert(f.find('#board-status').textContent.includes('연결되지'), 'configuration guidance');
  });
  const older = deferred(); let calls = 0;
  await test('late request cannot replace the latest UI', () => ++calls === 1 ? older.promise : Promise.resolve(response(boardResponse('새 결과'))), async f => {
    f.submit(); f.submit(); await settled(f.root); older.resolve(response(boardResponse('옛 결과'))); await Promise.resolve(); await Promise.resolve();
    assert(f.find('#articles').textContent.includes('새 결과'), 'latest remains'); equal(f.query.dataset.revision, 1, 'one commit');
  });
  let pageCalls = [];
  await test('page navigation uses last applied criteria, not an unsubmitted draft', async path => {
    const p = new URL(path, 'http://local'); pageCalls.push(p); const data = boardResponse('가상', Number(p.searchParams.get('pageIndex')));
    data.result.resultCnt = data.result.paginationInfo.totalRecordCount = 12; return response(data);
  }, async f => {
    f.find('#keyword').value = '처음'; f.submit(); await settled(f.root); f.find('#keyword').value = '미제출';
    f.find('#next-page').click(); await settled(f.root); equal(pageCalls[1].searchParams.get('searchWrd'), '처음', 'stable filter');
    equal(pageCalls[1].searchParams.get('pageIndex'), '2', 'page 2'); assert(!f.find('#previous-page').disabled, 'back available');
  });
  await test('cancellation clears busy state without inventing data', (_, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(Error('abort')), { once: true })), async f => {
    f.submit(); assert(!f.find('#cancel-query').disabled, 'cancel available'); f.find('#cancel-query').click(); await settled(f.root);
    equal(f.root.dataset.queryState, 'cancelled', 'cancelled'); equal(f.query.dataset.size, 0, 'empty'); equal(f.root.getAttribute('aria-busy'), 'false', 'not busy');
  });
  await test('invalid search is explained without a request', async () => { throw Error('unexpected fetch'); }, async f => {
    f.find('#board-id').value = '../admin'; f.submit(); await settled(f.root);
    equal(f.root.dataset.queryState, 'invalid', 'invalid'); assert(f.find('#board-status').textContent.includes('게시판 ID'), 'guidance');
  });
  return results;
}
