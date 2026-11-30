// SPDX-License-Identifier: Apache-2.0
import { BoardReader } from './board.js';
import type { BoardQuery } from './board.js';

function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing element: ${selector}`);
  return found;
}
const reader = new BoardReader();
const form = element<HTMLFormElement>('#query');
const boardId = element<HTMLInputElement>('#board-id');
const keyword = element<HTMLInputElement>('#keyword');
const feedback = element('#feedback');
const region = element('#result-region');
const body = element('#board-rows');
const page = element('#page');
const cancel = element<HTMLButtonElement>('#cancel');
const previous = element<HTMLButtonElement>('#previous');
const next = element<HTMLButtonElement>('#next');
let displayed: BoardQuery | undefined;
let active = 0;
const events = new AbortController();

function render(): void {
  const loading = reader.state.phase === 'loading';
  region.setAttribute('aria-busy', String(loading));
  cancel.disabled = !loading;
  const metadata = reader.page;
  previous.disabled = loading || !displayed || !metadata || metadata.pageIndex <= 1;
  next.disabled = loading || !displayed || !metadata || metadata.pageIndex * metadata.pageSize >= metadata.total;
  // Server strings only become text nodes, never HTML, executable code or links.
  const fragment = document.createDocumentFragment();
  for (const row of reader.dataset.rows) {
    const tr = document.createElement('tr');
    const values = row.values;
    for (const value of [values.nttId, values.title, values.author, values.created, values.views]) {
      const td = document.createElement('td'); td.textContent = value === null ? '—' : String(value); tr.append(td);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
  page.textContent = metadata ? `${metadata.pageIndex}페이지 · 전체 ${metadata.total}건 · 현재 ${reader.dataset.size}건` : '조회 결과 없음';
}
async function load(query: BoardQuery): Promise<void> {
  const sequence = ++active;
  feedback.textContent = '조회 중입니다. 기존 결과는 새 응답 검증이 끝날 때까지 유지합니다.';
  try {
    const pending = reader.load(query);
    render();
    const applied = await pending;
    if (sequence !== active) return;
    if (applied) { displayed = query; feedback.textContent = `서버 조회 완료 · ${reader.dataset.size}건`; }
    else if (reader.state.phase === 'error') feedback.textContent = reader.state.message;
  } catch {
    if (sequence === active) feedback.textContent = '게시판 ID·페이지·검색어를 확인하세요.';
  } finally { if (sequence === active) render(); }
}
form.addEventListener('submit', event => {
  event.preventDefault();
  void load({ bbsId: boardId.value, keyword: keyword.value, pageIndex: 1 });
}, { signal: events.signal });
cancel.addEventListener('click', () => {
  ++active; reader.cancel(); feedback.textContent = '조회를 취소했습니다. 기존 결과는 유지됩니다.'; render();
}, { signal: events.signal });
previous.addEventListener('click', () => {
  if (displayed && reader.page) void load({ ...displayed, pageIndex: reader.page.pageIndex - 1 });
}, { signal: events.signal });
next.addEventListener('click', () => {
  if (displayed && reader.page) void load({ ...displayed, pageIndex: reader.page.pageIndex + 1 });
}, { signal: events.signal });
window.addEventListener('pagehide', event => {
  ++active;
  if (event.persisted) { reader.cancel(); render(); }
  else { reader.dispose(); events.abort(); }
}, { signal: events.signal });
render();
