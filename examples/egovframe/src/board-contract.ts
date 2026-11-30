// SPDX-License-Identifier: Apache-2.0
// Integration example only. Upstream contract/provenance: integrations/egovframe/.
import { defineSchema, DatasetValidationError } from '../../../packages/data/dist/index.js';
import type { InferSchema } from '../../../packages/data/dist/index.js';

export const boardSchema = defineSchema({
  boardId: { type: 'string', minLength: 1 },
  articleId: { type: 'number', integer: true, min: 1 },
  title: { type: 'string' },
  views: { type: 'number', integer: true, min: 0 },
  author: { type: 'string', nullable: true },
  createdAt: { type: 'string', nullable: true },
});
export type BoardRow = InferSchema<typeof boardSchema>;
export interface BoardSearch {
  readonly bbsId: string;
  readonly pageIndex: number;
  readonly searchWrd?: string;
}
export interface BoardPage {
  readonly rows: readonly Readonly<BoardRow>[];
  readonly total: number;
  readonly pageSize: number;
  readonly search: Readonly<Required<BoardSearch>>;
}
export type BoardFailure = 'invalid_response' | 'business' | 'http' | 'network' | 'timeout';
export class BoardError extends Error {
  constructor(readonly kind: BoardFailure, readonly code?: number) {
    // Never reflect upstream messages, query text, response bodies or credentials.
    super(`Board request failed: ${kind}`);
    this.name = 'BoardError';
  }
}

export function normalizeSearch(search: BoardSearch): Readonly<Required<BoardSearch>> {
  if (typeof search.bbsId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(search.bbsId)) {
    throw new TypeError('Board id must contain 1..64 ASCII letters, digits, underscores or hyphens');
  }
  if (!Number.isSafeInteger(search.pageIndex) || search.pageIndex < 1 || search.pageIndex > 2147483647) {
    throw new RangeError('Page index must be a positive Java int');
  }
  const searchWrd = search.searchWrd ?? '';
  if (typeof searchWrd !== 'string' || searchWrd.length > 200) throw new TypeError('Search text must be at most 200 UTF-16 units');
  return Object.freeze({ bbsId: search.bbsId, pageIndex: search.pageIndex, searchWrd });
}
export function boardQuery(search: BoardSearch): string {
  const input = normalizeSearch(search);
  return new URLSearchParams({ bbsId: input.bbsId, pageIndex: String(input.pageIndex), searchCnd: '0', searchWrd: input.searchWrd }).toString();
}
function field(input: unknown, key: string): unknown {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new BoardError('invalid_response');
  const prototype: unknown = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) throw new BoardError('invalid_response');
  const property = Object.getOwnPropertyDescriptor(input, key);
  if (!property || !Object.hasOwn(property, 'value') || !property.enumerable) throw new BoardError('invalid_response');
  return property.value;
}
function integer(input: unknown, min: number, max = 2147483647): number {
  if (typeof input !== 'number' || !Number.isSafeInteger(input) || input < min || input > max) throw new BoardError('invalid_response');
  return input;
}

/** Projects the pinned backend DTO into local scalar rows; no blind `as T`. */
export function parseBoardPage(input: unknown, requested: BoardSearch): BoardPage {
  const search = normalizeSearch(requested);
  const code = integer(field(input, 'resultCode'), 0);
  if (code !== 200) throw new BoardError('business', code);
  const result = field(input, 'result');
  const total = integer(field(result, 'resultCnt'), 0);
  const pagination = field(result, 'paginationInfo');
  if (integer(field(pagination, 'totalRecordCount'), 0) !== total) throw new BoardError('invalid_response');
  if (integer(field(pagination, 'currentPageNo'), 1) !== search.pageIndex) throw new BoardError('invalid_response');
  // A bounded example, not a promise to support arbitrary server page sizes.
  const pageSize = integer(field(pagination, 'recordCountPerPage'), 1, 1000);
  const list = field(result, 'resultList');
  if (!Array.isArray(list) || list.length > pageSize || list.length > total) throw new BoardError('invalid_response');
  const rows: Readonly<BoardRow>[] = [];
  const ids = new Set<number>();
  for (let index = 0; index < list.length; index++) {
    const item = arrayItem(list, index);
    try {
      const row = boardSchema.parse({
        boardId: field(item, 'bbsId'), articleId: field(item, 'nttId'), title: field(item, 'nttSj'),
        views: field(item, 'inqireCo'), author: field(item, 'frstRegisterNm'), createdAt: field(item, 'frstRegisterPnttm'),
      });
      if (row.boardId !== search.bbsId || ids.has(row.articleId)) throw new BoardError('invalid_response');
      ids.add(row.articleId);
      rows.push(row);
    } catch (error) {
      if (error instanceof DatasetValidationError) throw new BoardError('invalid_response');
      throw error;
    }
  }
  return Object.freeze({ rows: Object.freeze(rows), total, pageSize, search });
}
function arrayItem(list: readonly unknown[], index: number): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(list, String(index));
  if (!descriptor || !Object.hasOwn(descriptor, 'value') || !descriptor.enumerable) throw new BoardError('invalid_response');
  return descriptor.value;
}

export const maxResponseBytes = 1024 * 1024;
/** Bound the body before JSON parsing, including chunked responses without Content-Length. */
export async function readBoardJson(response: Response): Promise<unknown> {
  if (!/^application\/(?:[\w.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel();
    throw new BoardError('invalid_response');
  }
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxResponseBytes)) {
    await response.body?.cancel();
    throw new BoardError('invalid_response');
  }
  const reader = response.body?.getReader();
  if (!reader) throw new BoardError('invalid_response');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const decode = (chunk?: Uint8Array, stream = false): string => {
    try { return decoder.decode(chunk, { stream }); }
    catch { throw new BoardError('invalid_response'); }
  };
  let size = 0;
  let text = '';
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxResponseBytes) throw new BoardError('invalid_response');
      text += decode(chunk.value, true);
    }
    text += decode();
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally { reader.releaseLock(); }
  try { return JSON.parse(text) as unknown; }
  catch { throw new BoardError('invalid_response'); }
}
