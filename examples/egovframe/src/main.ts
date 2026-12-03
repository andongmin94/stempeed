// SPDX-License-Identifier: Apache-2.0
import { mountAuth } from './auth-view.js';
import { AuthClient } from './auth-client.js';
import { Scope } from '../../../packages/core/dist/index.js';
import { BoardClient } from './board-client.js';
import type { BoardSearch } from './board-contract.js';
import { ArticleEditor } from './editor-client.js';
import { mountEditor } from './editor-view.js';

const scope = new Scope();
const client = new BoardClient();
scope.add(() => client.dispose());
function element<T extends HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing example element: ${selector}`);
  return found;
}
function listen(target: EventTarget, name: string, listener: EventListener): void {
  target.addEventListener(name, listener);
  scope.add(() => target.removeEventListener(name, listener));
}
const root = element('main');
const authRoot = root.querySelector<HTMLElement>('#authentication');
const hostStatus = root.dataset['hostSession'] === 'true' ? element('#host-session-status') : undefined;
const auth = authRoot || hostStatus ? new AuthClient() : undefined;
const editorClient = auth && root.dataset['articleEditor'] === 'enabled' ? new ArticleEditor(() => auth.editorSession) : undefined;
const editor = editorClient ? mountEditor(element('#article-editor'), editorClient, hostStatus ? rejectHostSession : undefined) : undefined;
if (editor) {
  scope.add(editor.dispose);
  element('#article-action-column').hidden = false;
}
const form = element<HTMLFormElement>('#search-form');
const board = element<HTMLInputElement>('#board-id');
const keyword = element<HTMLInputElement>('#keyword');
const status = element('#status');
const results = element('#board-results');
const summary = element('#result-summary');
const rows = element<HTMLTableSectionElement>('#rows');
const cancel = element<HTMLButtonElement>('#cancel');
const previous = element<HTMLButtonElement>('#previous');
const next = element<HTMLButtonElement>('#next');
const pageForm = element<HTMLFormElement>('#page-form');
const pageIndex = element<HTMLInputElement>('#page-index');
const pageJump = element<HTMLButtonElement>('#page-jump');
const composing = new Set<EventTarget>();
let generation = 0;
let hostSessionGeneration = 0;

function render(): void {
  results.setAttribute('aria-busy', String(client.loading));
  const fragment = document.createDocumentFragment();
  for (const row of client.dataset.rows) {
    const tr = document.createElement('tr');
    for (const value of [row.values.articleId, row.values.title, row.values.author, row.values.createdAt, row.values.views]) {
      const td = document.createElement('td');
      td.textContent = value === null ? '—' : String(value);
      tr.append(td);
    }
    if (editorClient) {
      const action = document.createElement('td');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '편집';
      button.setAttribute('aria-label', `게시물 ${row.values.articleId} 편집`);
      button.dataset['articleOpen'] = String(row.values.articleId);
      button.dataset['articleBoard'] = row.values.boardId;
      button.disabled = !editorClient.canOpen;
      action.append(button);
      tr.append(action);
    }
    fragment.append(tr);
  }
  rows.replaceChildren(fragment);
  const page = client.page;
  summary.textContent = page
    ? `마지막 성공 조회: ${page.search.pageIndex}페이지 · 전체 ${page.total}건 · 현재 ${client.dataset.size}건 · 검색어: ${page.search.searchWrd || '(없음)'}`
    : '아직 성공한 조회가 없습니다. 백엔드를 연결해야 실제 목록이 표시됩니다.';
  cancel.disabled = !client.loading;
  previous.disabled = client.loading || !page || page.search.pageIndex <= 1;
  next.disabled = client.loading || !page || page.search.pageIndex * page.pageSize >= page.total;
  const lastPage = page ? Math.max(1, Math.ceil(page.total / page.pageSize)) : 1;
  pageIndex.max = String(lastPage);
  if (!client.loading) pageIndex.value = String(page?.search.pageIndex ?? 1);
  pageIndex.disabled = pageJump.disabled = client.loading || lastPage === 1;
}
async function load(search: BoardSearch): Promise<void> {
  const ownGeneration = ++generation;
  status.textContent = '조회 중입니다. 이전에 성공한 결과는 유지합니다.';
  root.dataset['state'] = 'loading';
  try {
    const pending = client.load(search);
    render();
    const outcome = await pending;
    if (scope.disposed || ownGeneration !== generation) return;
    if (outcome.status === 'ok') {
      status.textContent = '공식 예제 백엔드 응답을 검증하여 목록에 반영했습니다.';
      root.dataset['state'] = 'ready';
    } else if (outcome.status === 'error') {
      const messages = {
        http: outcome.error.code === 401 || outcome.error.code === 403
          ? '접근이 거부되었습니다. 기존 결과는 유지합니다.'
          : '백엔드 연결 또는 HTTP 오류입니다. 개발 서버 설정을 확인하세요.',
        business: '백엔드가 조회를 거부했습니다. 기존 결과는 유지합니다.',
        invalid_response: '지원 규격과 다른 응답입니다. 기존 결과는 유지합니다.',
        network: '연결이 끊겼습니다. 기존 결과는 유지합니다.',
        timeout: '조회 시간이 초과되었습니다. 기존 결과는 유지합니다.',
      };
      status.textContent = messages[outcome.error.kind];
      root.dataset['state'] = 'error';
    } else if (outcome.status === 'notification_error') {
      status.textContent = '목록은 반영됐으나 알림 처리에 실패했습니다. 같은 변경을 자동 재시도하지 않습니다.';
      root.dataset['state'] = 'error';
    } else if (outcome.status === 'conflict') {
      status.textContent = '조회 중 데이터가 변경되어 응답을 적용하지 않았습니다.';
      root.dataset['state'] = 'error';
    } else {
      status.textContent = '조회를 취소했습니다. 기존 결과는 유지합니다.';
      root.dataset['state'] = 'cancelled';
    }
  } catch {
    if (scope.disposed || ownGeneration !== generation) return;
    status.textContent = '게시판 ID 또는 검색 조건을 확인하세요.';
    root.dataset['state'] = 'error';
  } finally { if (!scope.disposed && ownGeneration === generation) render(); }
}
listen(form, 'compositionstart', event => { if (event.target) composing.add(event.target); });
listen(form, 'compositionend', event => { if (event.target) composing.delete(event.target); });
listen(form, 'submit', event => {
  event.preventDefault();
  if (!composing.size) void load({ bbsId: board.value, pageIndex: 1, searchWrd: keyword.value });
});
listen(cancel, 'click', () => {
  generation++;
  client.cancel();
  root.dataset['state'] = 'cancelled';
  status.textContent = '조회를 취소했습니다. 이전 결과는 유지합니다.';
  render();
});
listen(previous, 'click', () => { const page = client.page; if (page) void load({ ...page.search, pageIndex: page.search.pageIndex - 1 }); });
listen(next, 'click', () => { const page = client.page; if (page) void load({ ...page.search, pageIndex: page.search.pageIndex + 1 }); });
listen(pageForm, 'submit', event => {
  event.preventDefault();
  const page = client.page;
  if (page && !pageIndex.disabled) void load({ ...page.search, pageIndex: pageIndex.valueAsNumber });
});
if (editor && editorClient) {
  listen(rows, 'click', event => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button[data-article-open]') : null;
    const boardId = button?.dataset['articleBoard'];
    if (button && !button.disabled && boardId) void editor.open({ boardId, articleId: Number(button.dataset['articleOpen']) });
  });
}
function renderEditorAccess(): void {
  if (!editor || !editorClient) return;
  editor.render();
  for (const button of rows.querySelectorAll<HTMLButtonElement>('[data-article-open]')) button.disabled = !editorClient.canOpen;
}
function lockHostEditor(message: string): void {
  if (!auth || !hostStatus) return;
  hostSessionGeneration++;
  editor?.finishComposition();
  auth.invalidate();
  renderEditorAccess();
  hostStatus.textContent = message;
}
function rejectHostSession(): void {
  lockHostEditor('세션이 종료되었습니다. 넥사크로에서 다시 로그인하세요.');
  if (window.parent !== window) window.parent.dispatchEvent(new Event('stempeed-session-expired'));
}
if (authRoot && auth) scope.add(mountAuth(authRoot, auth, renderEditorAccess).dispose);
if (hostStatus && auth) {
  scope.add(() => auth.dispose());
  hostStatus.hidden = false;
  const refreshSession = async (): Promise<void> => {
    lockHostEditor('넥사크로 로그인 상태를 확인하고 있습니다.');
    const requested = hostSessionGeneration;
    try {
      await auth.refresh();
      if (scope.disposed || requested !== hostSessionGeneration) return;
      hostStatus.textContent = auth.state.user
        ? `${auth.state.user.id} 계정으로 편집할 수 있습니다.`
        : '게시글을 편집하려면 넥사크로에서 로그인하세요.';
    } catch {
      if (scope.disposed || requested !== hostSessionGeneration) return;
      hostStatus.textContent = '로그인 상태를 확인할 수 없습니다. 넥사크로에서 상태를 다시 확인하세요.';
    }
    renderEditorAccess();
  };
  listen(window.parent, 'stempeed-session-change', () => { void refreshSession(); });
  listen(window.parent, 'stempeed-session-unavailable', () => {
    lockHostEditor('편집이 중단되었습니다. 넥사크로에서 로그인 상태를 확인하세요.');
  });
  void refreshSession();
}
listen(window, 'pagehide', event => { if (!(event instanceof PageTransitionEvent) || !event.persisted) scope.dispose(); });
render();
void load({ bbsId: board.value, pageIndex: 1, searchWrd: '' });
