// SPDX-License-Identifier: Apache-2.0
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sourceViolations, checkPolicy } from '../scripts/check-policy.mjs';
import { fileURLToPath } from 'node:url';
test('policy allows explicit TypeScript and local modules', () => {
  assert.deepEqual(sourceViolations("import { foo } from './foo.js'; export type A = string;"), []);
});
for (const [name, source] of Object.entries({
  external: "import React from 'react';", reexport: "export * from 'effect';", dynamic: "import('react');",
  computed: 'import(name);', type: "type T = import('effect').Effect;", any: 'let value: any;',
  ignore: '// @ts-ignore\nlet n = 1;', require: "require('react');", evaluate: "eval('x')", construct: "new Function('x')",
})) test(`policy rejects ${name}`, () => assert.ok(sourceViolations(source).length));
test('repository conforms to its dependency policy', async () => {
  assert.deepEqual(await checkPolicy(fileURLToPath(new URL('../', import.meta.url))), []);
});
