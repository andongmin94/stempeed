// SPDX-License-Identifier: Apache-2.0
import { Dataset, DatasetNotificationError, defineSchema } from '../../../packages/data/dist/index.js';
import type { InferSchema } from '../../../packages/data/dist/index.js';

/** Pinned sample-backend adapter. Not a general eGovFrame or Transaction API. */
export const backendRevision = '8194e04822d439e204f0a21f2d2840c7ec0ec807';
export const articleSchema = defineSchema({
  boardId: { type: 'string', minLength: 1 },
  articleId: { type: 'string', minLength: 1 },
  title: { type: 'string' },
  views: { type: 'number', integer: true, min: 0 },
  author: { type: 'string', nullable: true },
  createdAt: { type: 'string', nullable: true },
});
export type Article = InferSchema<typeof articleSchema>;
export interface BoardSearch { readonly boardId: string; readonly page: number; readonly keyword: string; }
export interface BoardPage {
  readonly rows: readonly Readonly<Article>[];
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
}
export type FailureKind = 'http' | 'application' | 'protocol' | 'network' | 'conflict';
export class BoardError extends Error {
  constructor(readonly kind: FailureKind, readonly code?: number) {
    super(`Board query failed: ${kind}${code === undefined ? '' : ` (${code})`}`);
    this.name = 'BoardError';
  }
}
const protocol = (): never => { throw new BoardError('protocol'); };
function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return protocol();
  return value as Record<string, unknown>;
}
function integer(value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min) return protocol();
  return value;
}
function string(value: unknown): string {
  if (typeof value !== 'string') return protocol();
  return value;
}
function nullableString(value: unknown): string | null { return value === null ? null : string(value); }

export function boardSearch(input: BoardSearch): Readonly<BoardSearch> {
  if (typeof input.boardId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.boardId) ||
      !Number.isSafeInteger(input.page) || input.page < 1 || input.page > 1_000_000 ||
      typeof input.keyword !== 'string' || input.keyword.length > 200) throw new TypeError('Invalid board search');
  return Object.freeze({ boardId: input.boardId, page: input.page, keyword: input.keyword });
}
export function boardPath(input: BoardSearch): string {
  const query = boardSearch(input);
  const params = new URLSearchParams({ bbsId: query.boardId, pageIndex: String(query.page), searchCnd: '0', searchWrd: query.keyword });
  return `/api/egov/board?${params.toString()}`;
}

/** Explicit projection: retain only listing fields, never user/session/attachment metadata. */
export function parseBoardPage(input: unknown, request: BoardSearch): BoardPage {
  const envelope = record(input);
  const code = integer(envelope['resultCode'], 0);
  if (code !== 200) throw new BoardError('application', code);
  const result = record(envelope['result']);
  const pagination = record(result['paginationInfo']);
  const total = integer(result['resultCnt'], 0);
  const page = integer(pagination['currentPageNo'], 1);
  const pageSize = integer(pagination['recordCountPerPage'], 1);
  if (page !== request.page || pageSize > 1000 || integer(pagination['totalRecordCount'], 0) !== total) return protocol();
  const list = result['resultList'];
  if (!Array.isArray(list) || list.length > pageSize || list.length > total) return protocol();
  const ids = new Set<string>();
  const rows: Readonly<Article>[] = [];
  for (const item of list) {
    const value = record(item);
    const boardId = string(value['bbsId']);
    // Java long may exceed safe JS integer range. Refuse rather than silently rounding IDs.
    const articleId = String(integer(value['nttId'], 1));
    if (boardId !== request.boardId || ids.has(articleId)) return protocol();
    ids.add(articleId);
    rows.push(articleSchema.parse({
      boardId, articleId, title: string(value['nttSj']), views: integer(value['inqireCo'], 0),
      author: nullableString(value['frstRegisterNm']), createdAt: nullableString(value['frstRegisterPnttm']),
    }));
  }
  return Object.freeze({ rows: Object.freeze(rows), total, page, pageSize });
}
export type BoardFetch = (path: string, init: RequestInit) => Promise<Response>;
export type LoadResult =
  | { readonly kind: 'loaded' | 'notification-error'; readonly page: BoardPage }
  | { readonly kind: 'superseded' | 'cancelled' | 'timeout' }
  | { readonly kind: 'failed'; readonly error: BoardError };

/** Owns requests, not a second business store. Only Dataset owns accepted rows. */
export class BoardQuery {
  readonly dataset = new Dataset<Article>([], { schema: articleSchema });
  #generation = 0;
  #controller: AbortController | undefined;
  #disposed = false;
  constructor(private readonly fetcher: BoardFetch = (path, init) => fetch(path, init), private readonly timeoutMs = 10_000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new RangeError('Invalid timeout');
  }
  cancel(): void { this.#controller?.abort(); }
  dispose(): void { this.#disposed = true; this.#generation++; this.cancel(); }

  async load(input: BoardSearch): Promise<LoadResult> {
    if (this.#disposed) throw new Error('BoardQuery is disposed');
    const generation = ++this.#generation;
    this.#controller?.abort();
    const query = boardSearch(input);
    if (this.dataset.dirty) return { kind: 'failed', error: new BoardError('conflict') };
    const revision = this.dataset.revision;
    const controller = new AbortController(); this.#controller = controller;
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
    const interrupted = (): LoadResult | undefined => {
      if (this.#disposed || generation !== this.#generation) return { kind: 'superseded' };
      if (controller.signal.aborted) return { kind: timedOut ? 'timeout' : 'cancelled' };
      return undefined;
    };
    try {
      const response = await this.fetcher(boardPath(query), {
        method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit',
        cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      const early = interrupted(); if (early) return early;
      if (!response.ok) throw new BoardError('http', response.status);
      if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) return protocol();
      const content = await response.text();
      const afterBody = interrupted(); if (afterBody) return afterBody;
      if (content.length > 2_000_000) return protocol();
      let json: unknown;
      try { json = JSON.parse(content); } catch { return protocol(); }
      const page = parseBoardPage(json, query);
      if (this.dataset.revision !== revision || this.dataset.dirty) throw new BoardError('conflict');
      try { this.dataset.replace(page.rows); }
      catch (error) {
        if (error instanceof DatasetNotificationError) return { kind: 'notification-error', page };
        throw error;
      }
      return { kind: 'loaded', page };
    } catch (error) {
      const cancelled = interrupted(); if (cancelled) return cancelled;
      return { kind: 'failed', error: error instanceof BoardError ? error : new BoardError('network') };
    } finally {
      clearTimeout(timer);
      if (this.#controller === controller) this.#controller = undefined;
    }
  }
}
