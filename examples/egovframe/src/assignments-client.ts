// SPDX-License-Identifier: Apache-2.0
import { Dataset, defineSchema } from '../../../packages/data/dist/index.js';
import type { BoardFetch } from './board-client.js';
import { readBoardJson } from './board-contract.js';
import { readSessionRejection } from './auth-client.js';
import type { EditorSession } from './editor-client.js';

export interface AssignmentRow {
  readonly id: number;
  readonly taskName: string;
  readonly estimatedHours: number | null;
  readonly version: string;
}

export type AssignmentPatch = Partial<Pick<AssignmentRow, 'taskName' | 'estimatedHours'>>;
export interface AssignmentEdit { readonly id: number; readonly patch: AssignmentPatch; }
export type AssignmentsOutcome = 'idle' | 'ready' | 'saved' | 'dirty' | 'busy' | 'invalid' | 'unauthorized' |
  'forbidden' | 'not_found' | 'conflict' | 'uncertain' | 'refresh_required' | 'reconcile' | 'disposed';

export const maxAssignmentRows = 1000;
const maxVersion = 9223372036854775807n;
const assignmentsSchema = defineSchema({
  id: { type: 'number', integer: true, min: 1 },
  taskName: { type: 'string', maxLength: 80 },
  estimatedHours: { type: 'number', nullable: true, integer: true, min: 0, max: 999 },
  version: { type: 'string', maxLength: 19 },
});

function validDraftName(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 80 && !/[\uD800-\uDFFF]/u.test(value);
}

function validHours(value: unknown): value is number | null {
  return value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 999);
}

/** Parse the small fixed assignment wire DTO at the browser and development gateway boundaries. */
export function parseAssignmentRows(input: unknown): readonly AssignmentRow[] | undefined {
  if (!Array.isArray(input) || input.length > maxAssignmentRows) return undefined;
  const rows: AssignmentRow[] = [];
  const ids = new Set<number>();
  for (const entry of input) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.keys(entry).length !== 4) return undefined;
    const { id, taskName, estimatedHours, version } = entry as Record<string, unknown>;
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 || ids.has(id) ||
        !validDraftName(taskName) || !taskName.trim() || !validHours(estimatedHours) ||
        typeof version !== 'string' || !/^(?:0|[1-9][0-9]{0,18})$/.test(version) || BigInt(version) > maxVersion) return undefined;
    ids.add(id);
    rows.push(Object.freeze({ id, taskName, estimatedHours, version }));
  }
  return Object.freeze(rows);
}

function sameFields(left: AssignmentRow, right: AssignmentRow): boolean {
  return left.taskName === right.taskName && left.estimatedHours === right.estimatedHours;
}

function confirms(saved: AssignmentRow | undefined, sent: AssignmentRow): boolean {
  return saved !== undefined && sameFields(saved, sent) && BigInt(saved.version) === BigInt(sent.version) + 1n;
}

function byId(rows: readonly AssignmentRow[]): Map<number, AssignmentRow> {
  return new Map(rows.map(row => [row.id, row]));
}

function validPatch(patch: AssignmentPatch): boolean {
  const keys = Object.keys(patch);
  return keys.length > 0 && keys.every(key => key === 'taskName' ? validDraftName(patch.taskName)
    : key === 'estimatedHours' && validHours(patch.estimatedHours));
}

type RequestAction = 'refresh' | 'save';

export class AssignmentsClient {
  readonly #dataset = new Dataset<AssignmentRow>([], { schema: assignmentsSchema });
  #owner: string | undefined;
  #active: { action: RequestAction; controller: AbortController } | undefined;
  #needsRefresh = false;
  #disposed = false;
  #previousSave: { status: 'uncertain' | 'conflict'; rows: readonly AssignmentRow[] } | undefined;
  #remote: readonly AssignmentRow[] | undefined;

  constructor(readonly session: () => EditorSession | undefined,
    readonly fetcher: BoardFetch = (url, init) => fetch(url, init), readonly timeoutMs = 12000) {
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) throw new RangeError('Invalid assignment timeout');
  }

  get rows(): readonly AssignmentRow[] { return Object.freeze(this.visible ? this.#values() : []); }
  get baselineRows(): readonly AssignmentRow[] { return Object.freeze(this.visible ? this.#baseline() : []); }
  get remote(): readonly AssignmentRow[] | undefined { return this.visible ? this.#remote : undefined; }
  get dirty(): boolean { return this.#dataset.dirty || this.#previousSave !== undefined; }
  get busy(): boolean { return this.#active !== undefined; }
  get saving(): boolean { return this.#active?.action === 'save'; }
  get canOpen(): boolean { return !this.#disposed && this.session() !== undefined; }
  get visible(): boolean { return !this.#disposed && this.#owner !== undefined && this.session()?.userId === this.#owner; }
  get canEdit(): boolean { return this.visible && this.#active?.action !== 'refresh'; }
  get canSubmit(): boolean { return this.visible && !this.busy && !this.#needsRefresh; }
  get canSave(): boolean { return this.canSubmit && this.dirty; }
  get canRefresh(): boolean { return this.canOpen && !this.busy; }
  get canDiscard(): boolean {
    return this.#owner !== undefined && !this.busy && (!this.visible || this.dirty || this.#remote !== undefined);
  }

  edit(id: number, patch: AssignmentPatch): boolean { return this.editMany([{ id, patch }]); }

  editMany(edits: readonly AssignmentEdit[]): boolean {
    if (!this.canEdit) return false;
    const datasetIds = new Map(this.#dataset.rows.map(row => [row.values.id, row.id]));
    const patches = new Map<string, AssignmentPatch>();
    for (const { id, patch } of edits) {
      const datasetId = datasetIds.get(id);
      if (!datasetId || !validPatch(patch)) return false;
      patches.set(datasetId, { ...patches.get(datasetId), ...patch });
    }
    // No observer can see a partial paste. The private Dataset receives only prevalidated patches.
    for (const [id, patch] of patches) this.#dataset.update(id, patch);
    return true;
  }

  async refresh(): Promise<AssignmentsOutcome> {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const session = this.session();
    if (!session) return 'unauthorized';
    if (this.dirty && this.#owner !== session.userId) return 'dirty';

    this.#remote = undefined;
    return this.#request('refresh', session, remote => {
      if (this.#owner !== session.userId) {
        this.#owner = session.userId;
        this.#setBaseline(remote);
        return 'ready';
      }
      const previous = this.#previousSave;
      const pending = byId(previous?.rows ?? []);
      const next = byId(remote);
      const current = byId(this.#values());
      const baseline = byId(this.#baseline());
      for (const id of this.#draftIds()) {
        const fresh = next.get(id);
        const accepted = baseline.get(id)!;
        const submitted = pending.get(id);
        if (fresh) {
          const matchesDraft = submitted && previous?.status === 'uncertain'
            ? confirms(fresh, submitted) : sameFields(fresh, current.get(id)!);
          if ((fresh.version === accepted.version && sameFields(fresh, accepted)) || matchesDraft) continue;
        }
        this.#remote = remote;
        this.#needsRefresh = true;
        return 'reconcile';
      }
      this.#rebase(remote, previous?.rows);
      return 'ready';
    });
  }

  async save(): Promise<AssignmentsOutcome> {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const session = this.session();
    if (!session || !this.visible) return 'unauthorized';
    if (!this.canSubmit) return 'refresh_required';
    const sent = this.#dataset.getChanges().updated.map(row => row.values);
    if (!sent.length) return 'ready';
    if (sent.some(row => !row.taskName.trim())) return 'invalid';

    return this.#request('save', session, confirmed => {
      const byConfirmedId = byId(confirmed);
      if (confirmed.length !== sent.length || sent.some(row => !confirms(byConfirmedId.get(row.id), row))) {
        return this.#fail('uncertain', sent);
      }
      const baseline = this.#baseline().map(row => byConfirmedId.get(row.id) ?? row);
      this.#rebase(baseline, sent);
      return 'saved';
    }, sent);
  }

  reconcile(): AssignmentsOutcome {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    const remote = this.remote;
    if (!remote) return 'refresh_required';
    const available = byId(remote);
    if ([...this.#draftIds()].some(id => !available.has(id))) return 'forbidden';
    this.#rebase(remote, this.#previousSave?.rows);
    return 'ready';
  }

  discard(): AssignmentsOutcome {
    if (this.#disposed) return 'disposed';
    if (this.busy) return 'busy';
    if (!this.visible) {
      this.#owner = undefined;
      this.#setBaseline([]);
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
    this.#owner = undefined;
    this.#setBaseline([]);
  }

  #values(): AssignmentRow[] { return this.#dataset.rows.map(row => row.values); }

  #baseline(): AssignmentRow[] {
    const originals = byId(this.#dataset.getChanges().updated.map(row => row.original));
    return this.#values().map(row => originals.get(row.id) ?? row);
  }

  #draftIds(): Set<number> {
    return new Set([
      ...this.#dataset.getChanges().updated.map(row => row.values.id),
      ...(this.#previousSave?.rows ?? []).map(row => row.id),
    ]);
  }

  #setBaseline(values: readonly AssignmentRow[]): void {
    this.#dataset.replace(values, { discardChanges: true });
    this.#remote = this.#previousSave = undefined;
    this.#needsRefresh = false;
  }

  #rebase(remote: readonly AssignmentRow[], submitted?: readonly AssignmentRow[]): void {
    const local = byId(this.#values());
    const baseline = byId(this.#baseline());
    const sent = byId(submitted ?? []);
    this.#setBaseline(remote);
    for (const { id, values: accepted } of this.#dataset.rows) {
      const current = local.get(accepted.id);
      const original = baseline.get(accepted.id);
      if (!current || !original) continue;
      const request = sent.get(accepted.id);
      // Retain local changes and deliberate reversals of a change already submitted.
      const taskName = current.taskName !== original.taskName || (request && current.taskName !== request.taskName)
        ? current.taskName : accepted.taskName;
      const estimatedHours = current.estimatedHours !== original.estimatedHours ||
          (request && current.estimatedHours !== request.estimatedHours)
        ? current.estimatedHours : accepted.estimatedHours;
      this.#dataset.update(id, { taskName, estimatedHours });
    }
  }

  async #request(action: RequestAction, session: EditorSession, onSuccess: (rows: readonly AssignmentRow[]) => AssignmentsOutcome,
    sent?: readonly AssignmentRow[]): Promise<AssignmentsOutcome> {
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
      if (sent) headers['Content-Type'] = 'application/json';
      const response = await this.fetcher('/api/egov/auth/assignments', {
        method: sent ? 'PATCH' : 'GET', headers, ...(sent ? { body: JSON.stringify({ changes: sent }) } : {}),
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
      const payload = await readBoardJson(response);
      const rows = payload && typeof payload === 'object' && Object.keys(payload).length === 1 && 'rows' in payload
        ? parseAssignmentRows(payload.rows) : undefined;
      if (this.#disposed) return 'disposed';
      if (controller.signal.aborted || !rows) return this.#fail('uncertain', sent);
      if (!sameSession()) return this.#fail(sent ? 'uncertain' : 'unauthorized', sent);
      return onSuccess(rows);
    } catch {
      return this.#disposed ? 'disposed' : this.#fail('uncertain', sent);
    } finally {
      clearTimeout(timer);
      this.#active = undefined;
    }
  }

  #fail(outcome: AssignmentsOutcome, sent?: readonly AssignmentRow[]): AssignmentsOutcome {
    if (this.#owner !== undefined) this.#needsRefresh = true;
    if (sent && (outcome === 'uncertain' || outcome === 'conflict')) {
      // An open native editor may commit a reversal of the submitted change after this response.
      this.#previousSave = { status: outcome, rows: sent };
    }
    return outcome;
  }
}
