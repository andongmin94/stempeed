// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import type { ArticleEditor, ArticleRef, EditorOutcome } from './editor-client.js';

const messages: Record<Exclude<EditorOutcome, 'disposed'>, string> = {
  idle: '게시물 목록에서 편집할 글을 선택하세요.',
  ready: '서버 기준을 확인했습니다.',
  saved: '서버에서 저장을 확인했습니다.',
  dirty: '미저장 초안이 있습니다. 저장하거나 초안을 버린 뒤 다른 게시물을 선택하세요.',
  busy: '이전 요청이 끝나면 다시 시도하세요.',
  invalid: '제목과 본문에 공백 이외의 문자를 입력하고 길이 제한을 확인하세요.',
  unauthorized: '로그인이 필요하거나 세션이 만료되었습니다. 로그인한 뒤 서버 버전을 확인하세요.',
  forbidden: '이 게시물에 대한 작업 권한이 없습니다. 수정 중인 초안은 유지했습니다.',
  not_found: '게시물을 찾지 못했습니다. 수정 중인 초안은 유지했습니다.',
  conflict: '서버의 버전이 바뀌었습니다. 서버 버전을 확인한 뒤 초안을 검토하세요.',
  uncertain: '요청 결과를 확인하지 못했습니다. 다시 저장하기 전에 서버 버전을 확인하세요.',
  refresh_required: '저장하기 전에 서버 버전을 확인하세요.',
  reconcile: '서버 게시물과 현재 초안을 비교하세요. 확인하면 수정한 부분은 초안으로 유지됩니다.',
};

function textareaValue(value: string | undefined): string {
  return value?.replace(/\r\n?/g, '\n') ?? '';
}

/** DOM and composition state for the opt-in single-article example. */
export function mountEditor(root: HTMLElement, client: ArticleEditor, onUnauthorized?: () => void): {
  readonly open: (ref: ArticleRef) => Promise<void>;
  readonly render: () => void;
  readonly finishComposition: () => void;
  readonly dispose: () => void;
} {
  const scope = new Scope();
  scope.add(() => client.dispose());
  function get<T extends HTMLElement>(selector: string): T {
    const target = root.querySelector<T>(selector);
    if (!target) throw new Error(`Missing article editor element: ${selector}`);
    return target;
  }
  function listen(target: EventTarget, type: string, handler: EventListener): void {
    target.addEventListener(type, handler);
    scope.add(() => target.removeEventListener(type, handler));
  }
  const form = get<HTMLFormElement>('#article-form');
  const title = get<HTMLInputElement>('#article-title');
  const body = get<HTMLTextAreaElement>('#article-body');
  const save = get<HTMLButtonElement>('#article-save');
  const refresh = get<HTMLButtonElement>('#article-refresh');
  const discard = get<HTMLButtonElement>('#article-discard');
  const reconcile = get<HTMLButtonElement>('#article-reconcile');
  const status = get('#article-status');
  const draft = get('#article-draft');
  const reference = get('#article-reference');
  const comparison = get('#article-comparison');
  const remoteTitle = get('#article-server-title');
  const remoteBody = get('#article-server-body');
  const remoteVersion = get('#article-server-version');
  const composing = new Set<EventTarget>();
  const confirmLeave = (event: BeforeUnloadEvent): void => event.preventDefault();
  scope.add(() => window.removeEventListener('beforeunload', confirmLeave));

  function render(): void {
    const article = client.visible ? client.article : undefined;
    const bodyValue = textareaValue(article?.body);
    const remote = client.remote;
    root.setAttribute('aria-busy', String(client.busy));
    form.hidden = !article;
    reference.textContent = article ? `${article.boardId} · 게시물 ${article.articleId} · 버전 ${article.version}` : '';
    const summary = client.dirty ? '미저장 초안이 있습니다.' : client.canOpen ? '' : '로그인 후 편집할 수 있습니다.';
    if (draft.textContent !== summary) draft.textContent = summary;
    if (!article) composing.clear();
    const compositionChanged = (composing.has(title) && title.value !== article?.title) ||
      (composing.has(body) && body.value !== bodyValue);
    const unsaved = client.dirty || client.saving || compositionChanged;
    root.dataset['unsaved'] = String(unsaved);
    if (unsaved) window.addEventListener('beforeunload', confirmLeave);
    else window.removeEventListener('beforeunload', confirmLeave);
    if (!composing.has(title) && title.value !== (article?.title ?? '')) title.value = article?.title ?? '';
    if (!composing.has(body) && body.value !== bodyValue) body.value = bodyValue;
    title.disabled = body.disabled = !client.canEdit;
    save.disabled = !client.canSave || composing.size > 0;
    refresh.disabled = !client.canRefresh || composing.size > 0;
    discard.disabled = !client.canDiscard || composing.size > 0;
    comparison.hidden = !remote;
    reconcile.disabled = !remote || client.busy || composing.size > 0;
    remoteTitle.textContent = remote?.title ?? '';
    remoteBody.textContent = remote?.body ?? '';
    remoteVersion.textContent = remote?.version ?? '';
  }
  function report(outcome: Exclude<EditorOutcome, 'disposed'>): void {
    root.dataset['editorState'] = outcome;
    status.textContent = messages[outcome];
    if (outcome === 'unauthorized') onUnauthorized?.();
    render();
  }
  async function run(state: 'opening' | 'refreshing' | 'saving', message: string,
    action: () => Promise<EditorOutcome>): Promise<EditorOutcome> {
    if (client.busy) return 'busy';
    root.dataset['editorState'] = state;
    status.textContent = message;
    const pending = action();
    render();
    const outcome = await pending;
    if (!scope.disposed && outcome !== 'disposed') report(outcome);
    return outcome;
  }
  function edit(key: 'title' | 'body', value: string): void {
    if (key === 'body') {
      // The textarea exposes LF. Undoing to the displayed baseline restores the server's exact body.
      const baseline = client.baseline?.body;
      if (baseline !== undefined && value === textareaValue(baseline)) value = baseline;
      else if (value === textareaValue(client.article?.body)) return;
    }
    client.edit(key, value);
  }
  for (const [key, field] of [['title', title], ['body', body]] as const) {
    listen(field, 'compositionstart', () => { composing.add(field); render(); });
    listen(field, 'compositionend', () => {
      composing.delete(field);
      edit(key, field.value);
      render();
    });
    listen(field, 'input', event => {
      if (event instanceof InputEvent && event.isComposing) composing.add(field);
      if (!composing.has(field)) edit(key, field.value);
      render();
    });
  }
  listen(form, 'submit', event => {
    event.preventDefault();
    if (client.canSave && !composing.size) void run('saving', '게시물을 저장하고 있습니다. 계속 편집할 수 있습니다.', () => client.save());
  });
  listen(refresh, 'click', () => {
    if (client.canRefresh && !composing.size) void run('refreshing', '서버 게시물을 확인하고 있습니다.', () => client.refresh());
  });
  listen(reconcile, 'click', () => {
    if (!client.remote || client.busy || composing.size) return;
    const outcome = client.reconcile();
    if (outcome !== 'disposed') report(outcome);
  });
  listen(discard, 'click', () => {
    if (!client.canDiscard || composing.size) return;
    const outcome = client.discard();
    if (outcome !== 'disposed') report(outcome);
  });
  root.hidden = false;
  report('idle');
  return {
    async open(ref) {
      if (composing.size) { report('dirty'); return; }
      const outcome = await run('opening', '편집할 게시물을 불러오고 있습니다.', () => client.open(ref));
      if (!scope.disposed && outcome === 'ready' && !title.disabled) title.focus();
    },
    render,
    finishComposition() {
      if (composing.has(title)) edit('title', title.value);
      if (composing.has(body)) edit('body', body.value);
      composing.clear();
    },
    dispose: () => scope.dispose(),
  };
}
