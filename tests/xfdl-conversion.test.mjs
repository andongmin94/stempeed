// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createEgovDevServer } from '../scripts/serve-egovframe.mjs';

const exec = promisify(execFile);
const sample = 'tools/xfdl/sample/BoardSearch.xfdl';
const mapping = 'tools/xfdl/sample/board-search.json';
const convert = (...args) => exec(process.platform === 'win32' ? 'python' : 'python3', ['tools/xfdl/convert.py', ...args]);
async function temp(t) {
  const dir = await mkdtemp(join(tmpdir(), 'stempeed-conversion-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function start(t, options) {
  const server = createEgovDevServer(options);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  return 'http://127.0.0.1:' + server.address().port;
}

test('XFDL keeps source bytes, reports manual behavior and enables only the reviewed search', async t => {
  const source = await readFile(sample);
  const dir = await temp(t);
  const output = join(dir, 'converted');
  await convert(sample, output, '--binding', mapping);
  const html = await readFile(join(output, 'screen.html'), 'utf8');
  const report = JSON.parse(await readFile(join(output, 'conversion.json'), 'utf8'));
  assert.deepEqual(await readFile(sample), source);
  assert.equal(report.sha256, createHash('sha256').update(source).digest('hex'));
  assert.equal(report.binding.handler, 'findBoards');
  assert.deepEqual(report.controls, ['Heading', 'Keyword', 'Search', 'Result']);
  assert.ok(report.manual.some(item => item.item === 'Script'));
  assert.ok(report.manual.some(item => item.item === '@onclick'));
  assert.match(html, /<label for="Keyword">제목 검색<\/label>/);
  assert.match(html, /<button id="Search" type="submit">조회<\/button>/);
  assert.match(html, /id="Result" role="status"/);
  assert.doesNotMatch(html, /findBoards|CDATA|window\.fetch/);
  await writeFile(join(output, 'screen.html'), 'user edit');
  await assert.rejects(convert(sample, output));
  assert.equal(await readFile(join(output, 'screen.html'), 'utf8'), 'user edit');
});

test('unknown controls have a manual placeholder and legacy script or secret defaults do not run', async t => {
  const dir = await temp(t);
  const source = join(dir, 'unmapped.xfdl');
  const output = join(dir, 'out');
  await writeFile(source, '<FDL version="2.1"><Form id="Demo"><Layouts><Layout>' +
    '<Static id="Note" text="&lt;em&gt;기록&lt;/em&gt;"/><Static id="Lines" text="Line  A&#10;Line  B"/><Grid id="Invoices"/>' +
    '<Edit id="Secret" password="true" value="synthetic-secret"/><Button id="Run" onclick="oldCode"/>' +
    '</Layout></Layouts><Script>oldCode()</Script></Form></FDL>');
  await convert(source, output);
  const html = await readFile(join(output, 'screen.html'), 'utf8');
  assert.match(html, /수동 이전 필요 · Grid Invoices/);
  const report = JSON.parse(await readFile(join(output, 'conversion.json'), 'utf8'));
  assert.ok(report.manual.some(item => item.path === 'Layout/Grid#Invoices'));
  assert.ok(report.manual.some(item => item.path === 'Layout/Edit#Secret' && item.item.startsWith('@value omitted')));
  assert.doesNotMatch(JSON.stringify(report), /synthetic-secret/);
  assert.match(html, /&lt;em&gt;기록&lt;\/em&gt;/);
  assert.match(html, /id="Lines">Line  A\r?\nLine  B<\/p>/);
  assert.match(html, /<link rel="stylesheet" href="\/preview\/screen\.css">/);
  assert.match(html, /id="Secret" type="password" value=""/);
  assert.match(html, /<button id="Run" type="button" disabled><\/button>/);
  assert.doesNotMatch(html, /synthetic-secret|oldCode/);
  await assert.rejects(convert(source, join(dir, 'bad'), '--binding', mapping));
  await writeFile(source, '<!DOCTYPE FDL><FDL version="2.1"/>');
  await assert.rejects(convert(source, join(dir, 'dtd')));
});

test('the preview serves its selected HTML, fixed assets and saved revisions', async t => {
  const dir = await temp(t);
  const screen = join(dir, 'draft.html');
  await writeFile(screen, '<title>초안</title>');
  const disabled = await start(t, {});
  assert.equal((await fetch(disabled + '/preview/')).status, 404);
  const url = await start(t, { previewScreen: screen });
  const get = await fetch(url + '/preview/');
  assert.equal(await get.text(), '<title>초안</title>');
  assert.ok(get.headers.get('etag'));
  assert.equal(get.headers.get('server-timing'), 'screen;desc=' + get.headers.get('etag'));
  assert.match(get.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const first = await fetch(url + '/preview/', { method: 'HEAD' });
  assert.equal(first.headers.get('etag'), get.headers.get('etag'));
  assert.equal(await first.text(), '');
  await writeFile(screen, '<title>저장한 값</title>');
  const changed = await fetch(url + '/preview/');
  assert.notEqual(changed.headers.get('etag'), first.headers.get('etag'));
  assert.equal(await changed.text(), '<title>저장한 값</title>');
  assert.equal((await fetch(url + '/preview/screen.js')).status, 200);
  const css = await fetch(url + '/preview/screen.css');
  assert.match(css.headers.get('content-type'), /^text\/css/);
  assert.match(await css.text(), /white-space:\s*pre-wrap/);
  assert.equal((await fetch(url + '/preview/conversion.json')).status, 404);
  assert.equal((await fetch(url + '/preview/?file=other.html')).status, 404);
  assert.equal((await fetch(url + '/preview/', { method: 'POST' })).status, 405);
});
