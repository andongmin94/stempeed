// SPDX-License-Identifier: Apache-2.0
import { Scope } from '../../../packages/core/dist/index.js';
import type { ArticleEditor, ArticleRef, EditorOutcome } from './editor-client.js';
import { element, listen, showInputError, textError, textareaValue, trackTextInput } from './form-input.js';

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

/** DOM and composition state for the opt-in single-article example. */
export function mountEditor(root: HTMLElement, client: ArticleEditor, onUnauthorized?: () => void): {
  readonly open: (ref: ArticleRef) => Promise<void>;
  readonly render: () => void;
  readonly finishComposition: () => void;
  readonly dispose: () => void;
} {
  const scope = new Scope();
  scope.add(() => client.dispose());
  const get = <T extends HTMLElement>(selector: string): T => element(root, selector);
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
  const titleError = get('#article-title-error');
  const bodyError = get('#article-body-error');
  const titleInput = trackTextInput(scope, title, complete => { if (complete) edit('title', title.value); render(); });
  const bodyInput = trackTextInput(scope, body, complete => { if (complete) edit('body', body.value); render(); });
  const composing = (): boolean => titleInput.composing || bodyInput.composing;
  let validationAttempted = false;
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
    if (!article) {
      titleInput.endComposition();
      bodyInput.endComposition();
      validationAttempted = false;
    }
    const compositionChanged = (titleInput.composing && title.value !== article?.title) ||
      (bodyInput.composing && body.value !== bodyValue);
    const unsaved = client.dirty || client.saving || compositionChanged;
    root.dataset['unsaved'] = String(unsaved);
    if (unsaved) window.addEventListener('beforeunload', confirmLeave);
    else window.removeEventListener('beforeunload', confirmLeave);
    titleInput.sync(article?.title ?? '');
    bodyInput.sync(bodyValue);
    title.disabled = body.disabled = !client.canEdit;
    save.disabled = !client.canSave || composing();
    refresh.disabled = !client.canRefresh || composing();
    discard.disabled = !client.canDiscard || composing();
    comparison.hidden = !remote;
    reconcile.disabled = !remote || client.busy || composing();
    remoteTitle.textContent = remote?.title ?? '';
    remoteBody.textContent = remote?.body ?? '';
    remoteVersion.textContent = remote?.version ?? '';
    if (validationAttempted) validate();
    else {
      showInputError(title, titleError, '');
      showInputError(body, bodyError, '');
    }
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
    const document = root.ownerDocument;
    const submittedFromButton = state === 'saving' && document.activeElement === save;
    root.dataset['editorState'] = state;
    status.textContent = message;
    const pending = action();
    render();
    const outcome = await pending;
    if (!scope.disposed && outcome !== 'disposed') {
      report(outcome);
      // Disabling the focused submit button can leave keyboard focus on the document body.
      if (submittedFromButton && outcome === 'saved' && document.hasFocus() && !document.hidden && !status.closest('[hidden]') &&
          !composing() && (document.activeElement === document.body || document.activeElement === save)) status.focus();
    }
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
  function validate(focusInvalid = false): boolean {
    const titleIssue = titleInput.composing ? '' : textError(title.value, '제목', title.maxLength);
    const bodyIssue = bodyInput.composing ? '' : textError(body.value, '본문', body.maxLength);
    showInputError(title, titleError, titleIssue);
    showInputError(body, bodyError, bodyIssue);
    if (focusInvalid) {
      if (titleIssue) title.focus();
      else if (bodyIssue) body.focus();
    }
    return !titleIssue && !bodyIssue;
  }
  for (const field of [title, body]) listen(scope, field, 'invalid', () => { validationAttempted = true; validate(); });
  listen(scope, form, 'submit', event => {
    event.preventDefault();
    if (!client.canSave || composing()) return;
    validationAttempted = true;
    if (!validate(true)) { report('invalid'); return; }
    void run('saving', '게시물을 저장하고 있습니다. 계속 편집할 수 있습니다.', () => client.save());
  });
  listen(scope, refresh, 'click', () => {
    if (client.canRefresh && !composing()) void run('refreshing', '서버 게시물을 확인하고 있습니다.', () => client.refresh(composing));
  });
  listen(scope, reconcile, 'click', () => {
    if (!client.remote || client.busy || composing()) return;
    const outcome = client.reconcile();
    if (outcome !== 'disposed') report(outcome);
  });
  listen(scope, discard, 'click', () => {
    if (!client.canDiscard || composing()) return;
    const outcome = client.discard();
    if (outcome !== 'disposed') report(outcome);
  });
  root.hidden = false;
  report('idle');
  return {
    async open(ref) {
      if (composing()) { report('dirty'); return; }
      const doc = root.ownerDocument;
      const opener = doc.activeElement;
      const outcome = await run('opening', '편집할 게시물을 불러오고 있습니다.', () => client.open(ref));
      if (!scope.disposed && outcome === 'ready' && !title.disabled && doc.hasFocus() && !doc.hidden &&
        !root.closest('[hidden]') && doc.activeElement === opener) title.focus();
    },
    render,
    finishComposition() {
      if (titleInput.endComposition()) edit('title', title.value);
      if (bodyInput.endComposition()) edit('body', body.value);
    },
    dispose: () => scope.dispose(),
  };
}
