// SPDX-License-Identifier: Apache-2.0
// Only for an isolated pinned official backend: empty HSQL or explicit synthetic SQL test data.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEgovDevServer, backendOrigin } from './serve-egovframe.mjs';
import { authSmoke } from './smoke-egov-auth.mjs';
import { chromeDump } from './chrome-check.mjs';
import { chromeChecks } from './chrome-auth-check.mjs';
import { exerciseArticleForm, exerciseHostSession } from '../tests/browser/editor-live.mjs';
import { exerciseAssignments, exerciseAssignmentScale } from '../tests/browser/assignments-live.mjs';
import { exerciseAssignmentsGrid } from '../tests/browser/assignments-grid.mjs';
import { exerciseAssignmentFiles } from '../tests/browser/assignments-files.mjs';
import { BoardClient } from '../examples/egovframe/dist/board-client.js';
const pin = JSON.parse(await readFile(new URL('../integrations/egovframe/upstream.json', import.meta.url), 'utf8'));
const datasetMode = process.env.STEMPEED_EGOV_DATASET;
const editor = process.env.STEMPEED_EGOV_EDITOR === '1';
if (editor && (datasetMode !== 'seeded' || process.env.STEMPEED_BROWSER_CHECK !== '1')) {
  throw new Error('The editor smoke requires a fresh seeded HSQL example and Chrome');
}
if (datasetMode !== 'empty' && datasetMode !== 'seeded') throw new Error('Explicit STEMPEED_EGOV_DATASET=empty|seeded is required');
const backend = backendOrigin(process.env.STEMPEED_EGOV_BACKEND);
if (!backend || !process.env.STEMPEED_EGOV_SOURCE) throw new Error('Explicit backend origin and pinned source checkout are required');
const exec = promisify(execFile);
const { stdout } = await exec('git', ['-C', process.env.STEMPEED_EGOV_SOURCE, 'rev-parse', 'HEAD']);
assert.equal(stdout.trim(), pin.commit, 'Backend source revision differs from reviewed contract');
let ready = false;
for (let attempt = 0; attempt < 90; attempt++) {
  try {
    const response = await fetch(`${backend}/actuator/health`, { signal: AbortSignal.timeout(1500), redirect: 'error' });
    if (response.ok && (await response.json()).status === 'UP') { ready = true; break; }
  } catch (error) {
    // Startup polling is explicitly bounded; this is not a swallowed runtime failure.
    if (attempt === 89) throw new Error('Pinned backend did not become healthy', { cause: error });
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
}
assert.equal(ready, true, 'Pinned backend health did not report UP');
const nexacroWreDir = editor ? fileURLToPath(new URL('../tests/fixtures/session-host/', import.meta.url)) : undefined;
const server = createEgovDevServer({ backend, auth: true, authTests: true, editor, nexacroWreDir });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const origin = `http://127.0.0.1:${server.address().port}`;
const client = new BoardClient((url, init) => fetch(new URL(url, origin), init));
try {
  const search = { bbsId: 'BBSMSTR_AAAAAAAAAAAA', pageIndex: 1, searchWrd: '' };
  const result = await client.load(search);
  assert.equal(result.status, 'ok', 'Official backend must satisfy the pinned wire contract');
  const count = client.dataset.size;
  if (datasetMode === 'seeded') {
    assert.equal(client.page.total, 12, 'Expected exactly the 12 synthetic SQL test posts');
    assert.equal(count, 10, 'First page must contain 10 seeded posts');
    assert.ok(client.dataset.rows.every(row => /^STEMPEED-CI-게시글-\d{2}$/.test(row.values.title)));
    const title = client.dataset.rows[0].values.title;
    const filtered = await client.load({ ...search, searchWrd: title });
    assert.equal(filtered.status, 'ok');
    assert.equal(client.dataset.size, 1, 'Exact synthetic title must select one real DB row');
    assert.equal(client.dataset.rows[0].values.title, title);
  } else {
    // Reviewed shtdb.sql initializes board metadata but contains no article INSERTs.
    assert.equal(client.page.total, 0, 'Unmodified official HSQL initialization must be empty');
    assert.equal(count, 0);
  }
  const second = await client.load({ ...search, pageIndex: 2 });
  assert.equal(second.status, 'ok'); assert.equal(client.page.search.pageIndex, 2);
  assert.equal(client.dataset.size, datasetMode === 'seeded' ? 2 : 0);
  const empty = await client.load({ ...search, searchWrd: 'STEMPEED-NO-MATCH-7bc93d' });
  assert.equal(empty.status, 'ok'); assert.equal(client.dataset.size, 0); assert.equal(client.page.total, 0);
  const invalid = await fetch(`${backend}/board?bbsId=${search.bbsId}&pageIndex=0`, { redirect: 'error' });
  assert.equal((await invalid.json()).resultCode, 900, 'Official controller input error code changed');
  let browser = 'not run';
  if (process.env.STEMPEED_BROWSER_CHECK === '1') {
    const rendered = await chromeDump(origin);
    assert.match(rendered.html, /<main[^>]*data-state="ready"/);
    if (datasetMode === 'seeded') assert.match(rendered.html, /<tbody id="rows">\s*<tr>/);
    else assert.match(rendered.html, /<tbody id="rows">\s*<\/tbody>/);
    browser = rendered.version;
  }
  const authentication = await authSmoke(origin, process.env.STEMPEED_BROWSER_CHECK === '1');
  let articleEditing;
  let sharedSession;
  let assignments;
  if (editor) {
    const list = await chromeDump(origin + '/board-list');
    assert.match(list.html, /<main[^>]*data-state="ready"/);
    assert.match(list.html, /<tbody id="rows">\s*<tr>/);
    assert.doesNotMatch(list.html, /id="(?:authentication|article-editor)"|data-article-open=/);
    const run = await chromeChecks(origin, '/', [false, true].map(reloaded => `(${exerciseArticleForm})(${reloaded})`));
    assert.ok(run.pass, `Article browser workflow stopped at ${run.stage}`);
    articleEditing = { persistedAfterReload: true, editsDuringSavePreserved: true,
      staleSaveRejected: true, otherAccountDenied: true, browser: run.version, browserChecks: run.checks };
    const host = await chromeChecks(origin + '/nexacro/index.html', '/nexacro/index.html', [`(${exerciseHostSession})()`]);
    assert.ok(host.pass, `Shared session browser workflow stopped at ${host.stage}`);
    sharedSession = { host: 'HTML test fixture', browser: host.version, browserChecks: host.checks };
    const workload = await chromeChecks(origin, '/', [`(${exerciseAssignments})()`]);
    assert.ok(workload.pass, `Assignments browser workflow stopped at ${workload.stage}`);
    const scale = await chromeChecks(origin, '/', [`(${exerciseAssignmentScale})()`]);
    assert.ok(scale.pass, `Database grid workflow stopped at ${scale.stage}`);
    const grid = await chromeChecks(origin + '/board-list', '/board-list', [`(${exerciseAssignmentsGrid})()`]);
    assert.ok(grid.pass, `Large grid browser workflow stopped at ${grid.stage}`);
    const files = await chromeChecks(origin, '/', ['(' + exerciseAssignmentFiles + ')()']);
    assert.ok(files.pass, 'Assignment workbook browser workflow stopped at ' + files.stage);
    assignments = { browser: workload.version, browserChecks: workload.checks, databaseGridChecks: scale.checks,
      syntheticGridChecks: grid.checks, workbookChecks: files.checks };
  }
  const report = {
    authentication,
    articleEditing,
    sharedSession,
    assignments,
    readOnlyBoardDocument: editor ? 'pass' : 'not run',
    sourceCommit: pin.commit, backendVersion: pin.version, node: process.version,
    datasetMode, initialRowCount: count, publicList: 'pass',
    titleSearch: datasetMode === 'seeded' ? 'pass' : 'not applicable to empty database',
    emptySearch: 'pass', secondPage: 'pass',
    backendInputRejection: 'pass', browser,
    notCovered: [...(editor ? [] : ['protected business writes']), 'production auth', 'real IME', 'Nexacro', 'KRDS conformance', 'production security'],
  };
  await writeFile(resolve('egovframe-live-report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
} finally {
  client.dispose();
  await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
}
