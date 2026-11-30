// SPDX-License-Identifier: Apache-2.0
// Experimental adapter for one pinned upstream contract, not a universal eGovFrame API.
import { Dataset, defineSchema } from '../../../packages/data/dist/index.js';
import type { InferSchema } from '../../../packages/data/dist/index.js';

export const boardSchema = defineSchema({
  bbsId: { type: 'string', minLength: 1, maxLength: 64 },
  nttId: { type: 'number', integer: true, min: 1 },
  nttSj: { type: 'string' },
  inqireCo: { type: 'number', integer: true, min: 0 },
  frstRegisterNm: { type: 'string', nullable: true },
  frstRegisterPnttm: { type: 'string', nullable: true },
});
export type BoardItem = InferSchema<typeof boardSchema>;
export interface BoardSearch { readonly bbsId: string; readonly pageIndex?: number; readonly searchWrd?: string; }
export interface PageInfo { readonly pageIndex: number; readonly pageSize: number; readonly total: number; }
export interface BoardPage extends PageInfo { readonly items: readonly Readonly<BoardItem>[]; }
export type Failure = 'http' | 'application' | 'protocol' | 'network' | 'aborted' | 'timeout' | 'local_edits';
/** Never includes the remote body, search text, credentials or upstream message. */
export class EgovReadError extends Error {
  constructor(readonly kind: Failure, readonly status?: number) {
    super(`eGovFrame read failed: ${kind}`);
    this.name = 'EgovReadError';
  }
}
function record(input: unknown): Record<string, unknown> {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new EgovReadError('protocol');
  return input as Record<string, unknown>;
}
function integer(input: unknown, min: number): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min) throw new EgovReadError('protocol');
  return input;
}
/** Whitelist only displayed columns: authentication/user metadata is not kept in Dataset. */
export function parseBoardPage(input: unknown): BoardPage {
  const envelope = record(input);
  const code = integer(envelope['resultCode'], 0);
  if (code !== 200) throw new EgovReadError('application', code);
  const result = record(envelope['result']);
  const pagination = record(result['paginationInfo']);
  const total = integer(result['resultCnt'], 0);
  const pageIndex = integer(pagination['currentPageNo'], 1);
  const pageSize = integer(pagination['recordCountPerPage'], 1);
  const list = result['resultList'];
  if (!Array.isArray(list) || list.length > pageSize || list.length > total ||
      integer(pagination['totalRecordCount'], 0) !== total) throw new EgovReadError('protocol');
  const ids = new Set<string>();
  const items = list.map((value: unknown) => {
    const source = record(value);
    let item: Readonly<BoardItem>;
    try {
      item = boardSchema.parse({
        bbsId: source['bbsId'], nttId: source['nttId'], nttSj: source['nttSj'],
        inqireCo: source['inqireCo'], frstRegisterNm: source['frstRegisterNm'],
        frstRegisterPnttm: source['frstRegisterPnttm'],
      });
    } catch { throw new EgovReadError('protocol'); }
    const key = JSON.stringify([item.bbsId, item.nttId]);
    if (ids.has(key)) throw new EgovReadError('protocol');
    ids.add(key);
    return item;
  });
  return Object.freeze({ items: Object.freeze(items), total, pageIndex, pageSize });
}
export function boardSearchParams(search: BoardSearch): URLSearchParams {
  const pageIndex = search.pageIndex ?? 1;
  const word = search.searchWrd ?? '';
  if (typeof search.bbsId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(search.bbsId) ||
      !Number.isSafeInteger(pageIndex) || pageIndex < 1 || pageIndex > 100000 ||
      typeof word !== 'string' || word.length > 200 || /[\u0000-\u001f\u007f]/.test(word)) {
    throw new TypeError('Invalid board search');
  }
  return new URLSearchParams({ bbsId: search.bbsId, pageIndex: String(pageIndex), searchCnd: '0', searchWrd: word });
}
async function readJson(response: Response): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') || !response.body) {
    throw new EgovReadError('protocol');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let size = 0; let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 2 * 1024 * 1024) { await reader.cancel(); throw new EgovReadError('protocol'); }
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } finally { reader.releaseLock(); }
  try { return JSON.parse(text) as unknown; } catch { throw new EgovReadError('protocol'); }
}
export class EgovBoardClient {
  readonly #base: URL;
  constructor(base: string, readonly request: typeof fetch = globalThis.fetch, readonly timeoutMs = 10000) {
    this.#base = new URL(base);
    if (!['http:', 'https:'].includes(this.#base.protocol) || this.#base.username || this.#base.password ||
        this.#base.search || this.#base.hash || !this.#base.pathname.endsWith('/') ||
        !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new TypeError('Invalid adapter configuration');
  }
  async list(search: BoardSearch, signal?: AbortSignal): Promise<BoardPage> {
    const query = boardSearchParams(search);
    const url = new URL('board', this.#base);
    url.search = query.toString();
    const controller = new AbortController();
    const abort = (): void => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; abort(); }, this.timeoutMs);
    try {
      if (controller.signal.aborted) throw new EgovReadError('aborted');
      const response = await this.request(url, {
        method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit',
        redirect: 'error', cache: 'no-store', signal: controller.signal,
      });
      if (!response.ok) { await response.body?.cancel(); throw new EgovReadError('http', response.status); }
      const page = parseBoardPage(await readJson(response));
      if (controller.signal.aborted) throw new EgovReadError('aborted');
      if (page.pageIndex !== Number(query.get('pageIndex')) || page.items.some(item => item.bbsId !== query.get('bbsId'))) {
        throw new EgovReadError('protocol');
      }
      return page;
    } catch (error) {
      if (timedOut) throw new EgovReadError('timeout');
      if (controller.signal.aborted) throw new EgovReadError('aborted');
      if (error instanceof EgovReadError) throw error;
      throw new EgovReadError('network');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
  }
}

/** Request sequencing only. All accepted business values still live in the supplied Dataset. */
export class BoardQuery {
  #sequence = 0;
  #active: AbortController | undefined;
  #disposed = false;
  constructor(readonly client: EgovBoardClient, readonly dataset: Dataset<BoardItem>) {}
  cancel(): void { this.#sequence++; this.#active?.abort(); this.#active = undefined; }
  dispose(): void { this.#disposed = true; this.cancel(); }
  async load(search: BoardSearch): Promise<PageInfo | undefined> {
    if (this.#disposed) throw new Error('Board query is disposed');
    // Invalid input must not cancel an existing valid request.
    boardSearchParams(search);
    if (this.dataset.dirty) throw new EgovReadError('local_edits');
    this.cancel();
    const sequence = this.#sequence;
    const revision = this.dataset.revision;
    const controller = new AbortController();
    this.#active = controller;
    let applying = false;
    try {
      const page = await this.client.list(search, controller.signal);
      if (sequence !== this.#sequence) return undefined;
      if (this.dataset.revision !== revision || this.dataset.dirty) throw new EgovReadError('local_edits');
      // Notification errors remain committed errors; do not retry or pretend to roll back.
      applying = true;
      this.dataset.replace(page.items);
      return Object.freeze({ total: page.total, pageIndex: page.pageIndex, pageSize: page.pageSize });
    } catch (error) {
      if (!applying && sequence !== this.#sequence) return undefined;
      throw error;
    } finally { if (sequence === this.#sequence) this.#active = undefined; }
  }
}
