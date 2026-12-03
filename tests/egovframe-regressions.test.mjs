// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoardError, parseBoardPage } from '../examples/egovframe/dist/board-contract.js';
import { envelope, search } from './fixtures/egovframe.mjs';
const invalid = fn => assert.throws(fn, e => e instanceof BoardError && e.kind === 'invalid_response');

// Regression: duplicated server pagination totals must agree, including empty pages.
test('eGov pagination total must exist and match resultCnt', () => {
  for (const value of [undefined, '1', 2, -1]) {
    const input = envelope();
    if (value === undefined) delete input.result.paginationInfo.totalRecordCount;
    else input.result.paginationInfo.totalRecordCount = value;
    invalid(() => parseBoardPage(input, search()));
  }
});
test('eGov consistent empty second page retains the requested page number', () => {
  const page = parseBoardPage(envelope([], 2, 0), { ...search(), pageIndex: 2 });
  assert.equal(page.total, 0); assert.equal(page.search.pageIndex, 2); assert.deepEqual(page.rows, []);
});

test('live-test SQL contains only 12 isolated synthetic article insertions', async () => {
  const { readFile } = await import('node:fs/promises');
  const sql = await readFile(new URL('./fixtures/egovframe-seed.sql', import.meta.url), 'utf8');
  const statements = sql.split('\n').filter(line => line && !line.startsWith('--'));
  assert.equal(statements.length, 12);
  for (const [index, statement] of statements.entries()) {
    assert.match(statement, /^INSERT INTO LETTNBBS /);
    assert.ok(statement.includes(`VALUES (${90000001 + index}, 'BBSMSTR_AAAAAAAAAAAA'`));
    assert.ok(statement.includes(`'STEMPEED-CI-게시글-${String(index + 1).padStart(2, '0')}'`));
    assert.ok(statement.endsWith(';'));
  }
});
