// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { BoardReader, EgovReadError, boardSearch, parseBoardPage } from '../examples/egovframe/dist/board.js';
import { createDevServer } from '../scripts/serve.mjs';
import { createBoardProxy } from '../scripts/egov-proxy.mjs';
const query = { bbsId: 'BBSMSTR_AAAAAAAAAAAA', pageIndex: 1, keyword: '' };
function payload(title = '가상 게시물', pageIndex = 1) {
  return { resultCode: 200, resultMessage: '성공', result: {
    resultList: [{ bbsId: query.bbsId, nttId: 1, nttSj: title, inqireCo: 0, frstRegisterNm: null, frstRegisterPnttm: '2026-11-30', unused: 'not stored' }],
    resultCnt: 1, paginationInfo: { currentPageNo: pageIndex, recordCountPerPage: 10, totalRecordCount: 1 }, user: { notForDisplay: true },
  } };
}
const response = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
const deferred = () => { let resolve; let reject; const promise = new Promise((a,b) => { resolve=a; reject=b; }); return { promise, resolve, reject }; };
async function listen(server, context) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  context.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('official envelope maps only explicit fields to immutable Dataset rows', () => {
  const input = payload(); const page = parseBoardPage(input, query); input.result.resultList[0].nttSj = 'outside';
  assert.equal(page.rows[0].title, '가상 게시물'); assert.ok(Object.isFrozen(page.rows[0]));
  assert.deepEqual(Object.keys(page.rows[0]), ['bbsId','nttId','title','views','author','created']);
  assert.equal(page.rows[0].author, null); assert.equal(page.pageSize, 10);
});
test('empty result is valid and is different from no successful response', () => {
  const value = payload(); value.result.resultList = []; value.result.resultCnt = 0; value.result.paginationInfo.totalRecordCount = 0;
  assert.deepEqual(parseBoardPage(value, query).rows, []);
});
for (const [name, change] of [
  ['wrong envelope', x => { x.resultCode = '200'; }],
  ['missing rows', x => { delete x.result.resultList; }],
  ['wrong board', x => { x.result.resultList[0].bbsId = 'OTHER'; }],
  ['unsafe Java long', x => { x.result.resultList[0].nttId = Number.MAX_SAFE_INTEGER+1; }],
  ['string id', x => { x.result.resultList[0].nttId = '1'; }],
  ['invalid title', x => { x.result.resultList[0].nttSj = {}; }],
  ['missing author', x => { delete x.result.resultList[0].frstRegisterNm; }],
  ['negative count', x => { x.result.resultCnt = -1; }],
  ['different total', x => { x.result.paginationInfo.totalRecordCount = 2; }],
  ['different page', x => { x.result.paginationInfo.currentPageNo = 2; }],
  ['invalid page size', x => { x.result.paginationInfo.recordCountPerPage = 0; }],
  ['duplicate identity', x => { x.result.resultList.push(x.result.resultList[0]); x.result.resultCnt=2; x.result.paginationInfo.totalRecordCount=2; }],
]) test(`contract rejects ${name}`, () => { const value=payload(); change(value); assert.throws(() => parseBoardPage(value, query), EgovReadError); });
test('HTTP 200 with an application error is not success and does not echo server content', () => {
  assert.throws(() => parseBoardPage({resultCode:403,resultMessage:'sensitive upstream detail'},query), error => error.status===403 && !error.message.includes('sensitive'));
});
test('search has exact supported parameters and URL-encodes Korean', () => {
  const params=new URLSearchParams(boardSearch({...query,keyword:'행정 & 정보'}));
  assert.equal(params.get('searchWrd'), '행정 & 정보'); assert.equal(params.get('searchCnd'),'0'); assert.equal(params.size,4);
  for (const bad of [{bbsId:'../secret'},{pageIndex:0},{pageIndex:1.5},{keyword:'a'.repeat(101)}]) assert.throws(() => boardSearch({...query,...bad}),RangeError);
});
test('load uses only public GET, omits credentials and marks parsed rows clean', async () => {
  let init; const reader=new BoardReader(async (url,options) => { init=options; assert.match(url,/^\/egov\/api\/board\?/); return response(payload()); });
  assert.equal(await reader.load(query),true); assert.equal(init.method,'GET'); assert.equal(init.credentials,'omit'); assert.equal(init.redirect,'error');
  assert.equal(reader.dataset.dirty,false); assert.equal(reader.state.phase,'ready'); assert.equal(reader.page.total,1);
});
test('slow old request cannot replace a newer successful result even if fetch ignores abort', async () => {
  const first=deferred(); let calls=0; let signal;
  const reader=new BoardReader(async (_,init) => ++calls===1 ? (signal=init.signal, first.promise) : response(payload('new')));
  const old=reader.load(query); const newer=reader.load({...query,keyword:'new'});
  assert.equal(await newer,true); assert.equal(signal.aborted,true); first.resolve(response(payload('old'))); assert.equal(await old,false);
  assert.equal(reader.dataset.rows[0].values.title,'new'); assert.equal(reader.state.phase,'ready');
});
test('stale failure cannot turn latest successful request into an error', async () => {
  const first=deferred(); let calls=0; const reader=new BoardReader(async()=>++calls===1?first.promise:response(payload('new')));
  const old=reader.load(query); await reader.load(query); first.reject(new Error('old')); await old; assert.equal(reader.state.phase,'ready');
});
test('cancel and dispose prevent late writes and further loads after disposal', async () => {
  const first=deferred(); const reader=new BoardReader(async()=>first.promise); const pending=reader.load(query); reader.cancel();
  first.resolve(response(payload())); assert.equal(await pending,false); assert.equal(reader.dataset.size,0); assert.equal(reader.state.phase,'idle');
  reader.dispose(); reader.dispose(); await assert.rejects(reader.load(query), /disposed/);
});
test('failed reload preserves last valid rows and paging metadata', async () => {
  let calls=0; const reader=new BoardReader(async()=>++calls===1?response(payload()):response({resultCode:900}));
  await reader.load(query); const before=reader.dataset.rows; const page=reader.page;
  assert.equal(await reader.load(query),false); assert.deepEqual(reader.dataset.rows,before); assert.equal(reader.page,page); assert.equal(reader.state.phase,'error');
});
test('bad JSON, content type, HTTP errors and network failures do not fabricate data', async () => {
  for (const fetcher of [async()=>new Response('bad',{headers:{'Content-Type':'application/json'}}),async()=>new Response('<html>'),
    async()=>new Response('',{status:401}),async()=>{throw new Error('private endpoint details');}]) {
    const reader=new BoardReader(fetcher); assert.equal(await reader.load(query),false); assert.equal(reader.dataset.size,0);
    assert.equal(reader.state.phase,'error'); assert.ok(!reader.state.message.includes('private endpoint'));
  }
});
test('dirty Dataset blocks query and edits during an in-flight query are not overwritten', async () => {
  const pending=deferred(); let calls=0; const reader=new BoardReader(async()=>++calls===1?response(payload()):pending.promise);
  await reader.load(query); const id=reader.dataset.rows[0].id; const load=reader.load(query); reader.dataset.update(id,{title:'local'});
  pending.resolve(response(payload('server'))); assert.equal(await load,false); assert.equal(reader.dataset.get(id).values.title,'local');
  assert.equal(await reader.load(query),false); assert.equal(calls,2);
});
test('revision change during query blocks replacement even after edits are reverted', async () => {
  const pending=deferred(); let calls=0; const reader=new BoardReader(async()=>++calls===1?response(payload()):pending.promise);
  await reader.load(query); const id=reader.dataset.rows[0].id; const load=reader.load(query);
  reader.dataset.update(id,{title:'edit'}); reader.dataset.rejectChanges(); pending.resolve(response(payload('server')));
  assert.equal(await load,false); assert.equal(reader.dataset.get(id).values.title,'가상 게시물');
});
test('subscriber failure is reported as committed and page metadata matches changed data', async () => {
  const reader=new BoardReader(async()=>response(payload())); reader.dataset.subscribe(()=>{throw Error('observer');});
  assert.equal(await reader.load(query),false); assert.equal(reader.state.committed,true); assert.equal(reader.dataset.size,1); assert.equal(reader.page.total,1);
});
test('timeout aborts actual fetch and keeps error distinct from cancellation', async () => {
  const reader=new BoardReader(async(_,init)=>new Promise((_,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true})),5);
  assert.equal(await reader.load(query),false); assert.equal(reader.state.phase,'error'); assert.match(reader.state.message,/초과/);
});
test('even an abort-ignoring transport cannot apply a timed-out response', async () => {
  const reader=new BoardReader(async()=>{await new Promise(resolve=>setTimeout(resolve,15));return response(payload());},5);
  assert.equal(await reader.load(query),false); assert.equal(reader.dataset.size,0); assert.equal(reader.state.phase,'error');
});
test('query identity is copied before the caller can mutate it', async () => {
  const pending=deferred(); const reader=new BoardReader(async()=>pending.promise); const input={...query}; const load=reader.load(input); input.bbsId='OTHER';
  pending.resolve(response(payload())); assert.equal(await load,true);
});

test('proxy configuration only permits explicit literal loopback origins', () => {
  for (const origin of ['https://example.com','http://localhost:8080','http://127.0.0.1:80','http://127.0.0.1:8080/private','http://u:p@127.0.0.1:8080','http://127.0.0.1:8080/?url=x']) {
    assert.throws(()=>createBoardProxy(origin));
  }
  assert.equal(typeof createBoardProxy('http://127.0.0.1:8080'),'function');
});
test('unconfigured backend fails explicitly; no mock fallback or writes', async context => {
  const base=await listen(createDevServer(),context);
  const result=await fetch(`${base}/egov/api/board?${boardSearch(query)}`); assert.equal(result.status,503);
  assert.equal((await fetch(`${base}/egov/api/board?${boardSearch(query)}`,{method:'POST'})).status,405);
  assert.equal((await fetch(`${base}/egov/api/board?${boardSearch(query)}`,{method:'HEAD'})).status,405);
  const html=await fetch(base+'/egov/'); assert.equal(html.status,200); assert.match(html.headers.get('content-security-policy'),/connect-src 'self'/);
  assert.match((await fetch(base)).headers.get('content-security-policy'),/connect-src 'none'/);
});
test('proxy is fixed read-only route with bounded query; no credentials/cookies forwarded', async context => {
  let observed; let count=0;
  const upstream=await listen(createServer((request,res)=>{count++;observed=request;res.writeHead(200,{'Content-Type':'application/json','Set-Cookie':'SHOULD_NOT_PASS=1'});res.end(JSON.stringify(payload()));}),context);
  const base=await listen(createDevServer({egovOrigin:upstream}),context);
  const result=await fetch(`${base}/egov/api/board?${boardSearch(query)}`,{headers:{Cookie:'SECRET=1',Authorization:'Bearer NOT-FOR-UPSTREAM'}});
  assert.equal(result.status,200); assert.equal(result.headers.get('set-cookie'),null); assert.equal(observed.headers.cookie,undefined); assert.equal(observed.headers.authorization,undefined); assert.equal(observed.method,'GET'); assert.match(observed.url,/^\/board\?/);
  for (const search of ['',boardSearch(query)+'&url=http://example.com',boardSearch(query)+'&bbsId=OTHER',boardSearch({...query,pageIndex:1}).replace('pageIndex=1','pageIndex=-1')]) {
    assert.equal((await fetch(`${base}/egov/api/board?${search}`)).status,400);
  }
  assert.equal((await fetch(base+'/egov/api/auth/login-jwt')).status,404); assert.equal(count,1);
});
test('proxy refuses redirected, oversized and non-JSON responses', async context => {
  let mode=0;
  const upstream=await listen(createServer((req,res)=>{
    if(mode===0){res.writeHead(302,{Location:'http://example.invalid/'});res.end();}
    else if(mode===1){res.writeHead(200,{'Content-Type':'text/html'});res.end('<html>');}
    else {res.writeHead(200,{'Content-Type':'application/json'});res.end('x'.repeat(1024*1024+1));}
  }),context);
  const base=await listen(createDevServer({egovOrigin:upstream}),context);
  for(mode=0;mode<3;mode++) assert.equal((await fetch(`${base}/egov/api/board?${boardSearch(query)}`)).status,502);
});
test('egov page complete module graph is served from explicit routes', async context => {
  const base=await listen(createDevServer(),context); const pending=[new URL('/examples/egovframe/dist/main.js',base).href];const visited=new Set();
  while(pending.length){const url=pending.pop();if(visited.has(url))continue;visited.add(url);const r=await fetch(url);assert.equal(r.status,200,url);assert.match(r.headers.get('content-type'),/text\/javascript/);const source=await r.text();
    for(const match of source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)){assert.ok(match[1].startsWith('.'));pending.push(new URL(match[1],url).href);}}
  assert.ok(visited.has(new URL('/packages/data/dist/schema.js',base).href));
  for(const path of ['/examples/egovframe/src/main.ts','/examples/egovframe/dist/board.d.ts','/integrations/egovframe/target.json'])assert.equal((await fetch(base+path)).status,404);
});
