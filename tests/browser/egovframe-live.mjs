// SPDX-License-Identifier: Apache-2.0
import { mountBoard } from '../../examples/egovframe/dist/page.js';
// The markup lives on the test page. The default fetch path uses the real same-origin proxy.
const app = mountBoard(document.querySelector('#live-board'));
const root = document.querySelector('#live-board');
const result = document.querySelector('#results');
root.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
let complete = false;
for (let attempt = 0; attempt < 200; attempt++) {
  if (root.dataset.queryState !== 'loading') { complete = true; break; }
  await new Promise(resolve => setTimeout(resolve, 50));
}
const passed = complete && root.dataset.queryState === 'loaded' && app.query.dataset.size > 0 && root.querySelectorAll('#articles tr').length === app.query.dataset.size;
result.textContent = passed ? `PASS actual backend → HTTP proxy → Dataset → DOM (${app.query.dataset.size} rows)` : `FAIL ${root.dataset.queryState}: ${root.querySelector('#board-status').textContent}`;
document.documentElement.dataset.testResult = passed ? 'pass' : 'fail';
app.dispose();
if (!passed) throw new Error('Live seeded-backend browser check failed');
