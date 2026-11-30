// SPDX-License-Identifier: Apache-2.0
import { Dataset, DatasetNotificationError } from '../../../packages/data/dist/index.js';
import { boardSchema, boardQuery, normalizeSearch, parseBoardPage, readBoardJson, BoardError } from './board-contract.js';
import type { BoardSearch, BoardPage, BoardRow } from './board-contract.js';

export type BoardFetch = (url: string, init: RequestInit) => Promise<Response>;
type Stop = 'cancelled' | 'superseded' | 'disposed' | 'timeout';
interface RequestTask { readonly controller: AbortController; stop?: Stop; }
export type BoardOutcome =
  | { readonly status: 'ok' | 'notification_error'; readonly page: BoardPage }
  | { readonly status: 'cancelled' | 'superseded' | 'disposed' | 'conflict' }
  | { readonly status: 'error'; readonly error: BoardError };

/** Read-only integration example; not the framework's future Transaction API. */
export class BoardClient {
  readonly dataset = new Dataset<BoardRow>([], { schema: boardSchema });
  #request: RequestTask | undefined;
  #page: Omit<BoardPage, 'rows'> | undefined;
  #disposed = false;
  constructor(readonly fetcher: BoardFetch = (url, init) => fetch(url, init), readonly timeoutMs = 10000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid request timeout');
  }
  get loading(): boolean { return this.#request !== undefined; }
  get page(): Omit<BoardPage, 'rows'> | undefined { return this.#page; }
  cancel(): void { this.#stop('cancelled'); }
  dispose(): void { this.#disposed = true; this.#stop('disposed'); }

  async load(input: BoardSearch): Promise<BoardOutcome> {
    if (this.#disposed) return { status: 'disposed' };
    const search = normalizeSearch(input);
    if (this.dataset.dirty) { this.cancel(); return { status: 'conflict' }; }
    this.#stop('superseded');
    const task: RequestTask = { controller: new AbortController() };
    this.#request = task;
    const revision = this.dataset.revision;
    const timer = setTimeout(() => {
      if (!task.stop) { task.stop = 'timeout'; task.controller.abort(); }
    }, this.timeoutMs);
    const stopped = (): BoardOutcome | undefined => {
      if (task.stop === 'timeout') return { status: 'error', error: new BoardError('timeout') };
      if (task.stop) return { status: task.stop };
      if (this.#request !== task) return { status: 'superseded' };
      return undefined;
    };
    try {
      const response = await this.fetcher(`/api/egov/board?${boardQuery(search)}`, {
        method: 'GET', headers: { Accept: 'application/json' }, signal: task.controller.signal,
        credentials: 'omit', cache: 'no-store', redirect: 'error',
      });
      const earlyStop = stopped();
      if (earlyStop) { await response.body?.cancel(); return earlyStop; }
      if (!response.ok) { await response.body?.cancel(); throw new BoardError('http', response.status); }
      const body = await readBoardJson(response);
      const stoppedResult = stopped();
      if (stoppedResult) return stoppedResult;
      const page = parseBoardPage(body, search);
      // Even a clean accept/reject during the request is a conflicting revision.
      if (this.dataset.revision !== revision || this.dataset.dirty) return { status: 'conflict' };
      const metadata = Object.freeze({ total: page.total, pageSize: page.pageSize, search: page.search });
      try { this.dataset.replace(page.rows); }
      catch (error) {
        if (!(error instanceof DatasetNotificationError)) throw error;
        this.#page = metadata;
        return { status: 'notification_error', page };
      }
      this.#page = metadata;
      return { status: 'ok', page };
    } catch (error) {
      return stopped() ?? { status: 'error', error: error instanceof BoardError ? error : new BoardError('network') };
    } finally {
      clearTimeout(timer);
      if (this.#request === task) this.#request = undefined;
    }
  }
  #stop(reason: Exclude<Stop, 'timeout'>): void {
    const task = this.#request;
    if (!task) return;
    task.stop = reason;
    this.#request = undefined;
    task.controller.abort();
  }
}
