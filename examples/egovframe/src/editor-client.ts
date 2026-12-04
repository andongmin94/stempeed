// SPDX-License-Identifier: Apache-2.0
import { Dataset } from '../../../packages/data/dist/index.js';
import type { BoardFetch } from './board-client.js';
import { readBoardJson } from './board-contract.js';
import { readSessionRejection } from './auth-client.js';

export interface ArticleRef { readonly boardId: string; readonly articleId: number; }
type ArticleFields = { readonly title: string; readonly body: string };
export type EditableArticle = ArticleRef & ArticleFields & { readonly version: string };
export interface EditorSession { readonly userId: string; readonly csrf: string; }
type Action = 'open' | 'refresh' | 'save';
export type EditorOutcome = 'idle' | 'ready' | 'saved' | 'dirty' | 'busy' | 'invalid' | 'unauthorized' |
  'forbidden' | 'not_found' | 'conflict' | 'uncertain' | 'refresh_required' | 'reconcile' | 'disposed';

function sameRef(a: ArticleRef, b: ArticleRef): boolean {
  return a.boardId === b.boardId && a.articleId === b.articleId;
}
function sameFields(a: ArticleFields, b: ArticleFields): boolean {
  return a.title === b.title && a.body === b.body;
}
function validFields(title: unknown, body: unknown): boolean {
  return typeof title === 'string' && title.trim().length > 0 && title.length <= 100 &&
    typeof body === 'string' && body.trim().length > 0 && body.length <= 4000;
}
function parseArticle(input: unknown, ref: ArticleRef): EditableArticle | undefined {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const data = input as Record<string, unknown>;
  const keys = ['boardId', 'articleId', 'title', 'body', 'version'];
  if (Object.keys(data).length !== keys.length || !keys.every(key => Object.hasOwn(data, key))) return undefined;
  const { boardId, articleId, title, body, version } = data;
  if (boardId !== ref.boardId || articleId !== ref.articleId || typeof title !== 'string' || typeof body !== 'string' ||
      typeof version !== 'string' || !/^(?:0|[1-9]\d*)$/.test(version)) return undefined;
  return Object.freeze({ boardId, articleId, title, body, version });
}
function retainEdits(base: ArticleFields, local: ArticleFields, remote: ArticleFields, sent = base): ArticleFields {
  return { title: local.title === base.title && local.title === sent.title ? remote.title : local.title,
    body: local.body === base.body && local.body === sent.body ? remote.body : local.body };
}

/** The current article and its accepted baseline live in one Dataset row. */
export class ArticleEditor {
  readonly #dataset = new Dataset<EditableArticle>();
  #owner: string | undefined;
  #active: { readonly action: Action; readonly controller: AbortController } | undefined;
  #needsRefresh = false;
  // A field changed after submission may now equal its original value.
  #previousSave: { article: EditableArticle; status: 'conflict' | 'uncertain' } | undefined;
  // A single explicit GET response used by the compare action before changing the baseline.
  #remote: EditableArticle | undefined;
  #disposed = false;

  constructor(readonly session: () => EditorSession | undefined,
    readonly fetcher: BoardFetch = (url, init) => fetch(url, init), readonly timeoutMs = 12000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid editor timeout');
  }
  get article(): EditableArticle | undefined { return this.#dataset.rows[0]?.values; }
  get baseline(): EditableArticle | undefined { return this.#dataset.getChanges().updated[0]?.original ?? this.article; }
  get dirty(): boolean { return this.#dataset.dirty || this.#previousSave !== undefined; }
  get busy(): boolean { return this.#active !== undefined; }
  get saving(): boolean { return this.#active?.action === 'save'; }
  get canOpen(): boolean { return !this.#disposed && this.session() !== undefined; }
  get visible(): boolean { return this.#owner !== undefined && this.session()?.userId === this.#owner; }
  get canEdit(): boolean { return this.visible && this.#active?.action !== 'open'; }
  get canSave(): boolean { return this.visible && !this.busy && this.dirty && !this.#needsRefresh; }
  get canRefresh(): boolean { return this.visible && !this.busy; }
  get canDiscard(): boolean {
    return this.article !== undefined && !this.busy && (this.dirty || this.#remote !== undefined || !this.visible);
  }
  get remote(): EditableArticle | undefined { return this.visible ? this.#remote : undefined; }

  async open(ref: ArticleRef): Promise<EditorOutcome> {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const session = this.session();
    if (!session) return 'unauthorized';
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(ref.boardId) || !Number.isSafeInteger(ref.articleId) || ref.articleId < 1) return 'invalid';
    const current = this.article;
    if (current && this.visible && sameRef(current, ref)) return this.#needsRefresh ? 'refresh_required' : 'ready';
    if (this.dirty) return 'dirty';
    return this.#request('open', ref, session, remote => {
      this.#owner = session.userId;
      this.#setBaseline(remote);
      return 'ready';
    });
  }

  edit(key: keyof ArticleFields, value: string): void {
    const row = this.#dataset.rows[0];
    if (this.canEdit && row) this.#dataset.update(row.id, { [key]: value });
  }

  async save(): Promise<EditorOutcome> {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const sent = this.article;
    const session = this.session();
    if (!session || !this.visible) return 'unauthorized';
    if (this.#needsRefresh) return 'refresh_required';
    if (!sent || !this.dirty) return 'ready';
    if (!validFields(sent.title, sent.body)) return 'invalid';
    return this.#request('save', sent, session, confirmed => {
      if (!sameFields(confirmed, sent) || BigInt(confirmed.version) <= BigInt(sent.version)) return this.#fail('uncertain', sent);
      this.#setBaseline(confirmed, retainEdits(sent, this.article!, confirmed));
      return 'saved';
    }, sent);
  }

  async refresh(isComposing: () => boolean = () => false): Promise<EditorOutcome> {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const current = this.article;
    const session = this.session();
    if (!session || !this.visible || !current) return 'unauthorized';
    this.#remote = undefined;
    return this.#request('refresh', current, session, remote => {
      const local = this.article!;
      const submitted = this.#previousSave?.article;
      // The native field can start a composition after GET, before it has a Dataset draft.
      const composing = isComposing();
      if (!composing && (!this.dirty || sameFields(local, remote))) this.#setBaseline(remote);
      else if (!composing && this.#previousSave?.status === 'uncertain' && submitted &&
          sameFields(submitted, remote) && BigInt(remote.version) > BigInt(submitted.version)) {
        this.#setBaseline(remote, retainEdits(submitted, local, remote));
      }
      else {
        const baseline = this.baseline!;
        if (baseline.version === remote.version && sameFields(baseline, remote)) {
          this.#needsRefresh = false;
          this.#previousSave = undefined;
        }
        else {
          this.#remote = remote;
          this.#needsRefresh = true;
          return 'reconcile';
        }
      }
      return 'ready';
    });
  }

  reconcile(): EditorOutcome {
    if (this.busy) return 'busy';
    const remote = this.remote;
    const current = this.article;
    if (!remote || !current) return 'refresh_required';
    this.#setBaseline(remote, retainEdits(this.baseline!, current, remote, this.#previousSave?.article));
    return 'ready';
  }

  discard(): EditorOutcome {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    if (!this.visible) {
      this.#dataset.replace([], { discardChanges: true });
      this.#owner = this.#remote = this.#previousSave = undefined;
      this.#needsRefresh = false;
      return 'idle';
    }
    if (this.#remote) this.#setBaseline(this.#remote);
    else this.#dataset.rejectChanges();
    this.#previousSave = undefined;
    return this.#needsRefresh ? 'refresh_required' : 'ready';
  }

  dispose(): void {
    this.#disposed = true;
    this.#active?.controller.abort();
    this.#dataset.replace([], { discardChanges: true });
    this.#owner = this.#remote = this.#previousSave = undefined;
  }

  #setBaseline(remote: EditableArticle, draft: ArticleFields = remote): void {
    this.#dataset.replace([remote], { discardChanges: true });
    if (!sameFields(remote, draft)) this.#dataset.update(this.#dataset.rows[0]!.id, { title: draft.title, body: draft.body });
    this.#needsRefresh = false;
    this.#remote = undefined;
    this.#previousSave = undefined;
  }

  async #request(action: Action, ref: ArticleRef, session: EditorSession,
    onSuccess: (article: EditableArticle) => EditorOutcome, sent?: EditableArticle): Promise<EditorOutcome> {
    const controller = new AbortController();
    this.#active = { action, controller };
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const sameSession = (): boolean => {
      const active = this.session();
      return active?.userId === session.userId && active.csrf === session.csrf;
    };
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json', 'X-Stempeed-Request': '1', 'X-Stempeed-CSRF': session.csrf,
      };
      let body: string | undefined;
      if (sent) {
        headers['Content-Type'] = 'application/json';
        headers['If-Match'] = `"${sent.version}"`;
        body = JSON.stringify({ title: sent.title, body: sent.body });
      }
      const response = await this.fetcher(`/api/egov/auth/articles/${ref.boardId}/${ref.articleId}`, {
        method: sent ? 'PATCH' : 'GET', headers, ...(body === undefined ? {} : { body }),
        signal: controller.signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      });
      if (this.#disposed || controller.signal.aborted || !sameSession() || !response.ok) {
        const sessionRejected = await readSessionRejection(response);
        if (this.#disposed) return 'disposed';
        if (controller.signal.aborted) return this.#fail('uncertain', sent);
        if (!sameSession() || response.ok) return this.#fail(sent ? 'uncertain' : 'unauthorized', sent);
        if (response.status === 400 || response.status === 422) return 'invalid';
        if (sessionRejected) return this.#fail('unauthorized', sent);
        if (response.status === 403) return this.#fail('forbidden', sent);
        if (response.status === 404) return this.#fail('not_found', sent);
        if (response.status === 412) return this.#fail('conflict', sent);
        return this.#fail('uncertain', sent);
      }
      const remote = parseArticle(await readBoardJson(response), ref);
      if (this.#disposed) return 'disposed';
      if (controller.signal.aborted || !remote) return this.#fail('uncertain', sent);
      if (!sameSession()) return this.#fail(sent ? 'uncertain' : 'unauthorized', sent);
      return onSuccess(remote);
    } catch {
      return this.#disposed ? 'disposed' : this.#fail('uncertain', sent);
    } finally {
      clearTimeout(timer);
      this.#active = undefined;
    }
  }

  #fail(outcome: EditorOutcome, sent?: EditableArticle): EditorOutcome {
    if (sent) {
      this.#needsRefresh = true;
      if (outcome === 'uncertain' || outcome === 'conflict') this.#previousSave = { article: sent, status: outcome };
    }
    return outcome;
  }
}
