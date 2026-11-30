// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import { backendRevision, BoardQuery } from './board.js';
import type { BoardSearch, BoardPage, LoadResult } from './board.js';

/** Read-only integration probe; intentionally no pretend login or save button. */
export function mountBoard(root: HTMLElement, query = new BoardQuery()): { readonly query: BoardQuery; readonly dispose: () => void } {
  const owner = new Scope();
  const document = root.ownerDocument;
  const node = <T extends HTMLElement>(selector: string): T => {
    const found = root.querySelector<T>(selector);
    if (!found) throw new Error(`Missing board element: ${selector}`);
    return found;
  };
  const form = node<HTMLFormElement>('#board-search');
  const boardId = node<HTMLInputElement>('#board-id');
  const keyword = node<HTMLInputElement>('#keyword');
  const body = node<HTMLTableSectionElement>('#articles');
  const status = node('#board-status');
  const count = node('#board-count');
  const cancel = node<HTMLButtonElement>('#cancel-query');
  const previous = node<HTMLButtonElement>('#previous-page');
  const next = node<HTMLButtonElement>('#next-page');
  node('#backend-revision').textContent = backendRevision;
  let serial = 0;
  let applied: Readonly<BoardSearch> | undefined;
  let pagination: Pick<BoardPage, 'page' | 'pageSize' | 'total'> | undefined;
  function listen(target: EventTarget, name: string, handler: EventListener): void {
    target.addEventListener(name, handler);
    owner.add(() => target.removeEventListener(name, handler));
  }
  function controls(busy: boolean): void {
    root.setAttribute('aria-busy', String(busy)); cancel.disabled = !busy;
    previous.disabled = busy || !pagination || pagination.page <= 1;
    next.disabled = busy || !pagination || pagination.page * pagination.pageSize >= pagination.total;
  }
  function renderRows(): void {
    body.replaceChildren();
    for (const row of query.dataset.rows) {
      const tr = document.createElement('tr');
      for (const value of [row.values.articleId, row.values.title, row.values.author ?? '—', row.values.createdAt ?? '—', String(row.values.views)]) {
        const td = document.createElement('td'); td.textContent = value; tr.append(td);
      }
      body.append(tr);
    }
  }
  function failure(result: LoadResult): string {
    if (result.kind === 'cancelled') return '조회를 취소했습니다. 이전 결과를 유지합니다.';
    if (result.kind === 'timeout') return '응답 시간이 초과되었습니다. 이전 결과를 유지합니다.';
    if (result.kind !== 'failed') return '조회 결과 알림에 오류가 있습니다. 자동 재시도하지 않습니다.';
    const error = result.error;
    if (error.kind === 'http' && error.code === 503) return '백엔드가 연결되지 않았습니다. EGOV_BACKEND_URL 설정과 서버 실행 상태를 확인하세요.';
    if (error.kind === 'conflict') return '조회 중 데이터가 변경되어 응답을 적용하지 않았습니다.';
    if (error.kind === 'http') return `서버 HTTP 오류 (${error.code ?? '알 수 없음'}). 이전 결과를 유지합니다.`;
    if (error.kind === 'application') return `백엔드 업무 오류 (${error.code ?? '알 수 없음'}). 이전 결과를 유지합니다.`;
    if (error.kind === 'protocol') return '응답 규격이 고정한 백엔드와 다릅니다. 이전 결과를 유지합니다.';
    return '서버 연결에 실패했습니다. 이전 결과를 유지합니다.';
  }
  async function load(search: BoardSearch): Promise<void> {
    const operation = ++serial;
    controls(true); root.dataset['queryState'] = 'loading';
    status.textContent = '실제 백엔드에 조회 중입니다. 기존 결과는 응답 확인 전까지 유지됩니다.';
    try {
      const result = await query.load(search);
      if (owner.disposed || operation !== serial || result.kind === 'superseded') return;
      if (result.kind === 'loaded' || result.kind === 'notification-error') {
        applied = Object.freeze({ ...search });
        pagination = { total: result.page.total, page: result.page.page, pageSize: result.page.pageSize };
        renderRows();
        count.textContent = `${search.boardId} · 전체 ${pagination.total}건 · ${pagination.page}페이지 · 현재 ${query.dataset.size}건`;
        root.dataset['queryState'] = result.kind === 'loaded' ? 'loaded' : 'notification-error';
        status.textContent = result.kind === 'loaded'
          ? (query.dataset.size ? '백엔드 응답을 검증하고 Dataset에 반영했습니다.' : '조회에 성공했습니다. 해당 페이지의 게시물이 없습니다.')
          : failure(result);
      } else { root.dataset['queryState'] = result.kind; status.textContent = failure(result); }
    } catch (error) {
      if (!owner.disposed && operation === serial) {
        root.dataset['queryState'] = 'invalid';
        status.textContent = '게시판 ID(영문·숫자·밑줄·하이픈, 1~64자)와 검색어(200자 이내)를 확인하세요.';
        if (!(error instanceof TypeError)) console.error('Board example failed', error);
      }
    } finally { if (!owner.disposed && operation === serial) controls(false); }
  }
  listen(form, 'submit', event => {
    event.preventDefault();
    void load({ boardId: boardId.value, page: 1, keyword: keyword.value });
  });
  listen(cancel, 'click', () => query.cancel());
  listen(previous, 'click', () => { if (applied && pagination) void load({ ...applied, page: pagination.page - 1 }); });
  listen(next, 'click', () => { if (applied && pagination) void load({ ...applied, page: pagination.page + 1 }); });
  owner.add(() => query.dispose());
  controls(false); root.dataset['queryState'] = 'idle';
  return { query, dispose: () => owner.dispose() };
}
