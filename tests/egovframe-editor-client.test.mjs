// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AuthClient } from '../examples/egovframe/dist/auth-client.js';
import { ArticleEditor } from '../examples/egovframe/dist/editor-client.js';
import { AssignmentsClient } from '../examples/egovframe/dist/assignments-client.js';
import { deferred } from './fixtures/egovframe.mjs';

const ref = { boardId: 'BBSMSTR_AAAAAAAAAAAA', articleId: 1 };
const original = { ...ref, title: 'Original', body: 'Original body', version: '9007199254740992' };
const nextVersion = '9007199254740993';
const session = { userId: 'editor', csrf: 'a'.repeat(64) };
const response = (article = original) => Response.json(article);

test('refresh compares the peer version when composition begins before GET completes', async () => {
  const pending = deferred();
  const remote = { ...original, body: 'Peer body', version: nextVersion };
  let requests = 0;
  const editor = new ArticleEditor(() => session, async () => ++requests === 1 ? response() : pending.promise);
  await editor.open(ref);
  let composing = false;
  const refresh = editor.refresh(() => composing);
  composing = true;
  pending.resolve(response(remote));
  assert.equal(await refresh, 'reconcile');
  editor.edit('body', original.body + ' 한');
  assert.deepEqual(editor.baseline, original);
  assert.deepEqual(editor.remote, remote);
  assert.equal(await editor.save(), 'refresh_required');
  assert.equal(requests, 2);
  editor.discard();
  assert.deepEqual(editor.article, remote);
});

test('article and assignment saves distinguish a stale session from a resource denial', async () => {
  const row = { id: 1, taskName: 'Review', estimatedHours: 1, version: '0' };
  for (const [error, outcome] of [['csrf_rejected', 'unauthorized'], ['article_rejected', 'forbidden']]) {
    const fetcher = async (url, init) => init.method === 'PATCH' ? Response.json({ error }, { status: 403 }) :
      response(url.endsWith('/assignments') ? { rows: [row] } : original);
    const editor = new ArticleEditor(() => session, fetcher);
    await editor.open(ref);
    editor.edit('body', 'draft');
    assert.equal(await editor.save(), outcome);
    assert.equal(editor.article.body, 'draft');
    const assignments = new AssignmentsClient(() => session, fetcher);
    await assignments.refresh();
    assert.ok(assignments.editMany([{ id: 1, patch: { estimatedHours: 7 } }]));
    assert.equal(await assignments.save(), outcome);
    assert.equal(assignments.rows[0].estimatedHours, 7);
  }
});

test('editor uses the AuthClient session, an exact article id, and same-origin request headers', async () => {
  const auth = new AuthClient(async () => Response.json({ authenticated: true, csrf: session.csrf,
    user: { id: session.userId, name: 'Example', roles: [] } }));
  const calls = [];
  const editor = new ArticleEditor(() => auth.editorSession, async (url, init) => {
    calls.push({ url, init });
    return response();
  });
  assert.equal(await editor.open(ref), 'unauthorized');
  assert.equal(calls.length, 0);
  await auth.refresh();
  assert.equal(await editor.open({ ...ref, articleId: 1.5 }), 'invalid');
  assert.equal(await editor.open({ ...ref, boardId: '../other' }), 'invalid');
  assert.equal(await editor.open(ref), 'ready');
  const { url, init } = calls[0];
  assert.equal(url, `/api/egov/auth/articles/${ref.boardId}/1`);
  assert.equal(init.method, 'GET');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.redirect, 'error');
  assert.deepEqual(init.headers, { Accept: 'application/json', 'X-Stempeed-Request': '1', 'X-Stempeed-CSRF': session.csrf });
  assert.deepEqual(editor.article, original);
  assert.deepEqual(editor.baseline, original);
});

test('acknowledgment accepts exactly the sent snapshot, preserving edits made in flight', async () => {
  const reply = deferred();
  let request;
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    if (init.method === 'GET') return response();
    request = init;
    return reply.promise;
  });
  await editor.open(ref);
  editor.edit('title', 'Sent draft');
  const pending = editor.save();
  assert.equal(editor.busy, true);
  assert.equal(editor.canEdit, true);
  assert.equal(await editor.save(), 'busy');
  assert.equal(await editor.open({ ...ref, articleId: 2 }), 'busy');
  editor.edit('title', original.title);
  editor.edit('body', 'Newer draft');
  assert.equal(request.headers['If-Match'], `"${original.version}"`);
  assert.equal(request.headers['X-Stempeed-CSRF'], session.csrf);
  assert.equal(request.headers['X-Stempeed-Request'], '1');
  assert.deepEqual(JSON.parse(request.body), { title: 'Sent draft', body: original.body });
  reply.resolve(response({ ...original, title: 'Sent draft', version: nextVersion }));
  assert.equal(await pending, 'saved');
  assert.deepEqual(editor.article, { ...original, body: 'Newer draft', version: nextVersion });
  assert.deepEqual(editor.baseline, { ...original, title: 'Sent draft', version: nextVersion });
  assert.equal(editor.dirty, true);
});

test('412 blocks resubmission until explicit refresh and conflict reconciliation', async () => {
  const remote = { ...original, title: 'Someone else', body: 'Server copy', version: nextVersion };
  const calls = [];
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    calls.push(init);
    if (calls.length === 1) return response();
    if (calls.length === 2) return new Response(null, { status: 412 });
    if (calls.length === 3) return response(remote);
    return response({ ...remote, ...JSON.parse(init.body), version: '9007199254740994' });
  });
  await editor.open(ref);
  editor.edit('title', 'My draft');
  assert.equal(await editor.save(), 'conflict');
  assert.equal(await editor.save(), 'refresh_required');
  assert.equal(calls.length, 2);
  assert.equal(editor.article.title, 'My draft');
  assert.deepEqual(editor.baseline, original);
  assert.equal(await editor.refresh(), 'reconcile');
  assert.deepEqual(editor.remote, remote);
  assert.equal(editor.article.body, original.body);
  assert.equal(editor.canSave, false);
  assert.equal(editor.reconcile(), 'ready');
  assert.deepEqual(editor.baseline, remote);
  assert.deepEqual(editor.article, { ...remote, title: 'My draft' });
  assert.equal(calls.length, 3);
  assert.equal(await editor.save(), 'saved');
  assert.equal(calls[3].headers['If-Match'], `"${nextVersion}"`);
  assert.equal(editor.dirty, false);
});

for (const [status, outcome] of [[401, 'unauthorized'], [403, 'forbidden'], [503, 'uncertain']]) {
  test(`${status} preserves local values, leaves the old baseline, and avoids automatic retry`, async () => {
    const methods = [];
    const editor = new ArticleEditor(() => session, async (_url, init) => {
      methods.push(init.method);
      if (init.method === 'GET') return response();
      return new Response(null, { status });
    });
    await editor.open(ref);
    editor.edit('body', 'Unsaved');
    assert.equal(await editor.save(), outcome);
    assert.equal(editor.article.body, 'Unsaved');
    assert.deepEqual(editor.baseline, original);
    assert.equal(await editor.save(), 'refresh_required');
    assert.deepEqual(methods, ['GET', 'PATCH']);
    assert.equal(await editor.refresh(), 'ready');
    assert.equal(editor.article.body, 'Unsaved');
    assert.equal(editor.canSave, true);
    assert.deepEqual(methods, ['GET', 'PATCH', 'GET']);
  });
}

test('lost acknowledgement retains a newer edit matching the old baseline through refresh', async () => {
  const failed = deferred();
  const server = { ...original, title: 'Already applied', version: nextVersion };
  let calls = 0;
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    calls++;
    if (init.method === 'PATCH') return failed.promise;
    return response(calls === 1 ? original : server);
  });
  await editor.open(ref);
  editor.edit('title', server.title);
  const pending = editor.save();
  editor.edit('title', original.title);
  failed.reject(new TypeError('disconnected'));
  assert.equal(await pending, 'uncertain');
  assert.equal(editor.dirty, true);
  assert.equal(await editor.open({ ...ref, articleId: 2 }), 'dirty');
  assert.equal(await editor.refresh(), 'ready');
  assert.deepEqual(editor.baseline, server);
  assert.deepEqual(editor.article, { ...server, title: original.title });
  assert.equal(editor.dirty, true);
  assert.equal(calls, 3);
});

test('a 412 preserves the title retyped after submit even if the peer saved the rejected title', async () => {
  const late = deferred();
  const remote = { ...original, title: 'Same submitted title', version: nextVersion };
  let opened = false;
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    if (init.method === 'PATCH') return late.promise;
    return response(opened ? remote : original);
  });
  await editor.open(ref);
  opened = true;
  editor.edit('title', remote.title);
  const pending = editor.save();
  editor.edit('title', original.title);
  late.resolve(new Response(null, { status: 412 }));
  assert.equal(await pending, 'conflict');
  assert.equal(editor.dirty, true);
  assert.equal(await editor.refresh(), 'reconcile');
  assert.deepEqual(editor.baseline, original);
  assert.equal(editor.reconcile(), 'ready');
  assert.deepEqual(editor.baseline, remote);
  assert.equal(editor.article.title, original.title);
});

test('legacy GET content opens for repair; local and HTTP validation rejections are editable', async () => {
  const legacy = { ...original, title: 'x'.repeat(140), body: '' };
  let requests = 0;
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    requests++;
    if (init.method === 'GET') return response(legacy);
    return new Response(null, { status: 422 });
  });
  assert.equal(await editor.open(ref), 'ready');
  assert.deepEqual(editor.article, legacy);
  editor.edit('body', 'Repair body');
  assert.equal(await editor.save(), 'invalid');
  editor.edit('title', '😀'.repeat(51));
  assert.equal(await editor.save(), 'invalid');
  editor.edit('title', ' ');
  assert.equal(await editor.save(), 'invalid');
  assert.equal(requests, 1);
  editor.edit('title', '😀'.repeat(50));
  assert.equal(await editor.save(), 'invalid');
  assert.equal(requests, 2);
  assert.equal(editor.canSave, true);
  assert.equal(editor.article.body, 'Repair body');
  assert.deepEqual(editor.baseline, legacy);
});

test('unrecognized response objects and mismatched save acknowledgments cannot advance the baseline', async () => {
  for (const value of [ { ...original, hidden: true }, { ...original, articleId: 2 }, { ...original, version: '01' } ]) {
    const editor = new ArticleEditor(() => session, async () => response(value));
    assert.equal(await editor.open(ref), 'uncertain');
    assert.equal(editor.article, undefined);
  }
  for (const value of [ original, { ...original, version: nextVersion }, { ...original, title: 'Draft' } ]) {
    const editor = new ArticleEditor(() => session, async (_url, init) => response(init.method === 'GET' ? original : value));
    await editor.open(ref);
    editor.edit('title', 'Draft');
    assert.equal(await editor.save(), 'uncertain');
    assert.equal(editor.article.title, 'Draft');
    assert.deepEqual(editor.baseline, original);
    assert.equal(editor.canSave, false);
  }
});

test('dirty article and account switches require explicit discard; another account cannot edit a retained draft', async () => {
  let active = session;
  let calls = 0;
  const editor = new ArticleEditor(() => active, async url => {
    calls++;
    return response({ ...original, articleId: Number(url.split('/').at(-1)) });
  });
  await editor.open(ref);
  editor.edit('title', 'Keep this');
  assert.equal(await editor.open({ ...ref, articleId: 2 }), 'dirty');
  assert.equal(calls, 1);
  active = { ...session, userId: 'another-editor' };
  assert.equal(editor.visible, false);
  assert.equal(editor.canEdit, false);
  assert.equal(await editor.open(ref), 'dirty');
  editor.edit('title', 'ignored');
  assert.equal(editor.article.title, 'Keep this');
  assert.equal(editor.discard(), 'idle');
  assert.equal(await editor.open({ ...ref, articleId: 2 }), 'ready');
  assert.deepEqual(editor.article, { ...original, articleId: 2 });
});

test('delayed ack from a previous session of the same user requires an explicit refresh', async () => {
  let active = session;
  let stored = original;
  let writes = 0;
  const late = deferred();
  const editor = new ArticleEditor(() => active, async (_url, init) => {
    if (init.method === 'GET') return response(stored);
    writes++;
    return late.promise;
  });
  await editor.open(ref);
  editor.edit('title', 'Submitted in the previous session');
  const pending = editor.save();
  stored = { ...editor.article, version: nextVersion };
  editor.edit('title', original.title);
  active = { ...session, csrf: 'b'.repeat(64) };
  late.resolve(response(stored));
  assert.equal(await pending, 'uncertain');
  assert.deepEqual(editor.article, original);
  assert.deepEqual(editor.baseline, original);
  assert.equal(editor.dirty, true);
  assert.equal(await editor.save(), 'refresh_required');
  assert.equal(await editor.refresh(), 'ready');
  assert.deepEqual(editor.baseline, stored);
  assert.equal(editor.article.title, original.title);
  assert.equal(editor.canSave, true);
  assert.equal(writes, 1);
});

test('dispose aborts the request and late acknowledgments cannot restore a cleared draft', async () => {
  const late = deferred();
  let signal;
  const editor = new ArticleEditor(() => session, async (_url, init) => {
    if (init.method === 'GET') return response();
    signal = init.signal;
    return late.promise;
  });
  await editor.open(ref);
  editor.edit('title', 'Draft');
  const pending = editor.save();
  editor.dispose();
  assert.equal(signal.aborted, true);
  late.resolve(response({ ...original, title: 'Draft', version: nextVersion }));
  assert.equal(await pending, 'disposed');
  assert.equal(editor.article, undefined);
});
