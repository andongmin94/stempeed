// SPDX-License-Identifier: Apache-2.0
import { mountBoard } from '../../examples/egovframe/dist/page.js';
import { BoardQuery } from '../../examples/egovframe/dist/board.js';
// Observe only a fixed diagnostic code from the actual response; never fixture or retry.
const diagnosticCodes = new Set(['invalid_host', 'foreign_origin', 'cross_site_request',
  'backend_http_error', 'backend_not_configured', 'backend_unavailable', 'backend_timeout']);
let diagnostic = '';
const query = new BoardQuery(async (path, init) => {
  const response = await fetch(path, init);
  if (!response.ok && response.headers.get('content-type')?.includes('application/json')) {
    const body = await response.clone().json();
    if (diagnosticCodes.has(body?.error)) diagnostic = body.error;
  }
  return response;
});
const app = mountBoard(document.querySelector('#live-board'), query);
const root = document.querySelector('#live-board');
const result = document.querySelector('#results');
root.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
let complete = false;
for (let attempt = 0; attempt < 200; attempt++) {
  if (root.dataset.queryState !== 'loading') { complete = true; break; }
  await new Promise(resolve => setTimeout(resolve, 50));
}
const passed = complete && root.dataset.queryState === 'loaded' && app.query.dataset.size > 0 && root.querySelectorAll('#articles tr').length === app.query.dataset.size;
result.textContent = passed ? `PASS actual backend → HTTP proxy → Dataset → DOM (${app.query.dataset.size} rows)` : `FAIL ${root.dataset.queryState}: ${root.querySelector('#board-status').textContent}${diagnostic ? ` [${diagnostic}]` : ''}`;
document.documentElement.dataset.testResult = passed ? 'pass' : 'fail';
app.dispose();
if (!passed) throw new Error('Live seeded-backend browser check failed');
