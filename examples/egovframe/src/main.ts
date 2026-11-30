// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { Dataset } from '../../../packages/data/dist/index.js';
import { BoardQuery, EgovBoardClient, EgovReadError, boardSchema } from '../../../integrations/egovframe-simple/dist/board.js';
import type { BoardItem } from '../../../integrations/egovframe-simple/dist/board.js';

const scope = new Scope();
const dataset = new Dataset<BoardItem>([], { schema: boardSchema });
const query = new BoardQuery(new EgovBoardClient(new URL('/api/egov/', location.origin).href), dataset);
let sequence = 0;
function element<T extends HTMLElement>(selector: string): T {
  const value = document.querySelector<T>(selector);
  if (!value) throw new Error(`Missing element ${selector}`);
  return value;
}
const status = element('#status');
const error = element('#error');
const body = element<HTMLTableSectionElement>('#board-rows');
function listen(target: EventTarget, type: string, handler: EventListener): void {
  target.addEventListener(type, handler);
  scope.add(() => target.removeEventListener(type, handler));
}
function render(): void {
  const fragment = document.createDocumentFragment();
  for (const row of dataset.rows) {
    const tr = document.createElement('tr');
    const value = row.values;
    for (const text of [value.nttId, value.nttSj, value.frstRegisterNm, value.frstRegisterPnttm, value.inqireCo]) {
      const td = document.createElement('td');
      td.textContent = text === null ? '—' : String(text);
      tr.append(td);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
}
async function load(): Promise<void> {
  const current = ++sequence;
  query.cancel();
  error.textContent = '';
  status.textContent = '조회 중입니다. 기존 결과는 새 응답이 검증될 때까지 유지합니다.';
  try {
    const page = await query.load({
      bbsId: element<HTMLInputElement>('#board-id').value,
      pageIndex: Number(element<HTMLInputElement>('#page').value),
      searchWrd: element<HTMLInputElement>('#keyword').value,
    });
    if (current !== sequence || !page) return;
    status.textContent = `${page.pageIndex}페이지 · 전체 ${page.total}건 · 현재 ${dataset.size}건`;
  } catch (cause) {
    if (current !== sequence) return;
    status.textContent = '조회에 실패했습니다. 기존 결과를 유지합니다.';
    error.textContent = cause instanceof EgovReadError
      ? `연동 오류: ${cause.kind}${cause.status === undefined ? '' : ` (${cause.status})`}. 백엔드 설정과 API 계약을 확인하세요.`
      : '조회 조건 또는 화면 처리에 오류가 있습니다. 입력값을 확인하세요.';
  }
}
listen(element('#search'), 'submit', event => { event.preventDefault(); void load(); });
listen(element('#cancel'), 'click', () => {
  sequence++; query.cancel(); error.textContent = '';
  status.textContent = '조회를 취소했습니다. 기존 결과를 유지합니다.';
});
scope.add(dataset.subscribe(render));
scope.add(() => { sequence++; query.dispose(); });
listen(window, 'pagehide', event => {
  if (event instanceof PageTransitionEvent && event.persisted) return;
  scope.dispose();
});
render();
