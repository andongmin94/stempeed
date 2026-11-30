// SPDX-License-Identifier: Apache-2.0
// Example-local adapter for the pinned official backend; NOT a generic Transaction API.
import { Dataset, DatasetNotificationError, defineSchema } from '../../../packages/data/dist/index.js';
import type { InferSchema } from '../../../packages/data/dist/index.js';

const schema = defineSchema({
  bbsId: { type: 'string', minLength: 1, maxLength: 64 },
  nttId: { type: 'number', integer: true, min: 1 },
  title: { type: 'string' },
  views: { type: 'number', integer: true, min: 0 },
  author: { type: 'string', nullable: true },
  created: { type: 'string', nullable: true },
});
export type Article = InferSchema<typeof schema>;
export interface BoardQuery { readonly bbsId: string; readonly pageIndex: number; readonly keyword: string; }
export interface BoardPage { readonly rows: readonly Readonly<Article>[]; readonly total: number; readonly pageIndex: number; readonly pageSize: number; }
export type QueryState =
  | { readonly phase: 'idle' | 'loading' | 'ready' }
  | { readonly phase: 'error'; readonly message: string; readonly committed: boolean };

export class EgovReadError extends Error {
  constructor(readonly kind: 'http' | 'application' | 'protocol', readonly status?: number) {
    super(kind === 'protocol' ? '서버 응답이 고정된 연동 규격과 다릅니다.' :
      status === 401 ? '인증이 필요합니다. 기존 데이터는 유지됩니다.' :
      status === 403 ? '서버에서 접근을 거부했습니다. 기존 데이터는 유지됩니다.' :
      '조회에 실패했습니다. 서버 상태를 확인하세요.');
    this.name = 'EgovReadError';
  }
}
function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new EgovReadError('protocol');
  return value as Record<string, unknown>;
}
function integer(value: unknown, minimum: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum) throw new EgovReadError('protocol');
  return value;
}
export function boardSearch(query: BoardQuery): string {
  if (!/^[A-Za-z0-9_]{1,64}$/.test(query.bbsId) || !Number.isSafeInteger(query.pageIndex) ||
      query.pageIndex < 1 || query.pageIndex > 1000000 || typeof query.keyword !== 'string' || query.keyword.length > 100) {
    throw new RangeError('게시판 ID·페이지·검색어를 확인하세요.');
  }
  return new URLSearchParams({ bbsId: query.bbsId, pageIndex: String(query.pageIndex), searchCnd: '0', searchWrd: query.keyword }).toString();
}

/** Validate the transport envelope, then explicitly map only the fields we use. */
export function parseBoardPage(input: unknown, query: BoardQuery): BoardPage {
  const envelope = record(input);
  const code = integer(envelope['resultCode'], 0);
  if (code !== 200) throw new EgovReadError('application', code);
  const result = record(envelope['result']);
  const source = result['resultList'];
  const pagination = record(result['paginationInfo']);
  const total = integer(result['resultCnt'], 0);
  const pageIndex = integer(pagination['currentPageNo'], 1);
  const pageSize = integer(pagination['recordCountPerPage'], 1);
  if (!Array.isArray(source) || pageSize > 500 || source.length > pageSize || total < source.length ||
      pageIndex !== query.pageIndex || pagination['totalRecordCount'] !== total) throw new EgovReadError('protocol');
  const seen = new Set<number>();
  const rows = source.map(item => {
    const row = record(item);
    if (row['bbsId'] !== query.bbsId) throw new EgovReadError('protocol');
    const id = integer(row['nttId'], 1);
    if (seen.has(id)) throw new EgovReadError('protocol');
    seen.add(id);
    // Unknown upstream DTO fields are intentionally NOT stored or displayed.
    try {
      return schema.parse({ bbsId: row['bbsId'], nttId: id, title: row['nttSj'], views: row['inqireCo'],
        author: row['frstRegisterNm'], created: row['frstRegisterPnttm'] });
    } catch { throw new EgovReadError('protocol'); }
  });
  return Object.freeze({ rows: Object.freeze(rows), total, pageIndex, pageSize });
}

/** One Dataset owns the values; request/page metadata is separate, not another row store. */
export class BoardReader {
  readonly dataset = new Dataset<Article>([], { schema });
  #state: QueryState = Object.freeze({ phase: 'idle' });
  #page: Readonly<{ total: number; pageIndex: number; pageSize: number }> | undefined;
  #sequence = 0;
  #active: AbortController | undefined;
  #disposed = false;
  constructor(private readonly fetcher: typeof fetch = globalThis.fetch.bind(globalThis), private readonly timeoutMs = 8000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60000) throw new RangeError('Invalid request timeout');
  }
  get state(): QueryState { return this.#state; }
  get page(): Readonly<{ total: number; pageIndex: number; pageSize: number }> | undefined { return this.#page; }

  async load(query: BoardQuery): Promise<boolean> {
    if (this.#disposed) throw new Error('BoardReader is disposed');
    const search = boardSearch(query);
    if (this.dataset.dirty) {
      this.#state = Object.freeze({ phase: 'error', message: '미확정 변경이 있어 조회를 중단했습니다.', committed: false });
      return false;
    }
    this.#active?.abort();
    const controller = new AbortController();
    this.#active = controller;
    const sequence = ++this.#sequence;
    const revision = this.dataset.revision;
    const request = Object.freeze({ ...query });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, this.timeoutMs);
    this.#state = Object.freeze({ phase: 'loading' });
    try {
      const response = await this.fetcher(`/egov/api/board?${search}`, {
        method: 'GET', credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { Accept: 'application/json' }, signal: controller.signal,
      });
      if (!response.ok) throw new EgovReadError('http', response.status);
      if (!/^application\/json\b/i.test(response.headers.get('content-type') ?? '')) throw new EgovReadError('protocol');
      const input: unknown = await response.json();
      if (this.#disposed || sequence !== this.#sequence) return false;
      if (controller.signal.aborted) throw new Error('Request aborted');
      const page = parseBoardPage(input, request);
      if (revision !== this.dataset.revision || this.dataset.dirty) {
        this.#state = Object.freeze({ phase: 'error', message: '조회 중 데이터가 바뀌어 응답을 적용하지 않았습니다.', committed: false });
        return false;
      }
      const metadata = Object.freeze({ total: page.total, pageIndex: page.pageIndex, pageSize: page.pageSize });
      try { this.dataset.replace(page.rows); } catch (error) {
        if (error instanceof DatasetNotificationError) this.#page = metadata;
        throw error;
      }
      this.#page = metadata;
      this.#state = Object.freeze({ phase: 'ready' });
      return true;
    } catch (error) {
      if (this.#disposed || sequence !== this.#sequence) return false;
      this.#state = Object.freeze({ phase: 'error', committed: error instanceof DatasetNotificationError,
        message: error instanceof DatasetNotificationError ? '데이터는 갱신됐지만 알림 처리에 실패했습니다. 재시도하지 마세요.' :
          timedOut ? '조회 시간이 초과됐습니다. 기존 데이터는 유지됩니다.' :
          error instanceof EgovReadError ? error.message : '서버 연결 또는 응답 처리에 실패했습니다. 기존 데이터는 유지됩니다.' });
      return false;
    } finally {
      clearTimeout(timer);
      if (sequence === this.#sequence) this.#active = undefined;
    }
  }
  cancel(): void {
    ++this.#sequence;
    this.#active?.abort();
    this.#active = undefined;
    this.#state = Object.freeze({ phase: 'idle' });
  }
  dispose(): void { this.cancel(); this.#disposed = true; }
}
