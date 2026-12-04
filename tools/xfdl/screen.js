// SPDX-License-Identifier: Apache-2.0
import { BoardClient } from '/examples/egovframe/dist/board-client.js';

const form = document.querySelector('form[data-action="public-board-count"]');
if (form) {
  const input = document.getElementById(form.dataset.input);
  const button = document.getElementById(form.dataset.button);
  const output = document.getElementById(form.dataset.output);
  const client = new BoardClient();
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (client.loading) return;
    button.disabled = true;
    try {
      const result = await client.load({ bbsId: form.dataset.boardId, pageIndex: 1, searchWrd: input.value });
      output.textContent = result.status === 'ok' ? '조회 결과 ' + client.page.total + '건' : '조회하지 못했습니다.';
    } catch (error) {
      output.textContent = '조회하지 못했습니다.';
      console.error(error);
    } finally { button.disabled = false; }
  });
  window.addEventListener('pagehide', () => client.dispose(), { once: true });
}

const navigation = performance.getEntriesByType('navigation')[0];
const loadedRevision = navigation?.serverTiming?.find(metric => metric.name === 'screen')?.description;
let revision = loadedRevision && '"' + loadedRevision + '"';
let timer;
let disconnected = false;
async function checkFile() {
  try {
    const response = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' });
    disconnected = false;
    const next = response.headers.get('etag');
    if (response.ok && next) {
      if (revision && revision !== next) { location.reload(); return; }
      revision = next;
    }
  } catch {
    if (!disconnected) console.warn('미리보기 서버에 다시 연결할 때까지 기다립니다.');
    disconnected = true;
  }
  timer = setTimeout(checkFile, 750);
}
void checkFile();
window.addEventListener('pagehide', () => clearTimeout(timer), { once: true });
