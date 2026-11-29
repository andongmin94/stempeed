// SPDX-License-Identifier: Apache-2.0
import { Schema } from './schema.js';
import type { CellValue } from './schema.js';
export { defineSchema, DatasetValidationError } from './schema.js';
export type { CellValue, ColumnDefinition, ColumnDefinitions, InferSchema, Schema, ValidationCode, ValidationIssue } from './schema.js';
export interface DatasetOptions<T extends { [K in keyof T]: CellValue }> {
  readonly schema?: Schema<T>;
}
export type RowState = 'clean' | 'inserted' | 'updated';
export interface Row<T> {
  readonly id: string;
  readonly values: Readonly<T>;
  readonly state: RowState;
}
export interface Changes<T> {
  readonly inserted: readonly Row<T>[];
  readonly updated: readonly (Row<T> & { readonly original: Readonly<T> })[];
  readonly deleted: readonly { readonly id: string; readonly original: Readonly<T> }[];
}

/** A listener failed AFTER a mutation committed. Do not retry that mutation. */
export class DatasetNotificationError extends AggregateError {
  readonly committed = true;
  constructor(errors: unknown[]) {
    super(errors, 'Dataset changed, but one or more subscribers failed');
    this.name = 'DatasetNotificationError';
  }
}

function copy<T extends object>(input: T): Readonly<T> {
  if (input === null || typeof input !== 'object') throw new TypeError('Row must be a plain record');
  const prototype: unknown = Object.getPrototypeOf(input);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('Row must be a plain record');
  for (const key of Reflect.ownKeys(input)) {
    if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)) {
      throw new TypeError('Unsupported column name');
    }
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor || !('value' in descriptor) || !descriptor.enumerable) {
      throw new TypeError('Columns must be enumerable data properties');
    }
    const value: unknown = descriptor.value;
    if (value !== null && typeof value !== 'string' && typeof value !== 'boolean' &&
        !(typeof value === 'number' && Number.isFinite(value))) {
      throw new TypeError(`Column ${key} must contain a finite scalar or null`);
    }
  }
  return Object.freeze({ ...input });
}

function equal<T extends object>(a: Readonly<T>, b: Readonly<T>): boolean {
  const keys = Object.keys(a) as (keyof T)[];
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && Object.is(a[key], b[key]));
}

/** Flat, immutable row values; explicit mutations; local baseline tracking. */
export class Dataset<T extends { [K in keyof T]: CellValue }> {
  #rows = new Map<string, Readonly<T>>();
  #baseline = new Map<string, Readonly<T>>();
  #listeners = new Set<() => void>();
  #notifying = false;
  #nextId = 0;
  #revision = 0;
  readonly #schema: Schema<T> | undefined;

  constructor(rows: readonly T[] = [], options: DatasetOptions<T> = {}) {
    this.#schema = options.schema;
    if (this.#schema !== undefined && !(this.#schema instanceof Schema)) throw new TypeError('Use defineSchema to create a schema');
    this.#load(rows);
  }

  get size(): number { return this.#rows.size; }
  get revision(): number { return this.#revision; }
  get dirty(): boolean {
    if (this.#rows.size !== this.#baseline.size) return true;
    for (const [id, values] of this.#rows) {
      const original = this.#baseline.get(id);
      if (!original || !equal(values, original)) return true;
    }
    return false;
  }
  get rows(): readonly Row<T>[] {
    return Object.freeze([...this.#rows.keys()].map(id => this.get(id)));
  }

  get(id: string): Row<T> {
    const values = this.#require(id);
    const original = this.#baseline.get(id);
    const state: RowState = !original ? 'inserted' : equal(values, original) ? 'clean' : 'updated';
    return Object.freeze({ id, values, state });
  }

  insert(values: T): string {
    this.#assertWritable();
    const snapshot = this.#schema ? this.#schema.parse(values) : copy(values);
    const id = `r${++this.#nextId}`;
    this.#rows.set(id, snapshot);
    this.#notify();
    return id;
  }

  update(id: string, patch: Partial<T>): void {
    this.#assertWritable();
    const previous = this.#require(id);
    const validated = this.#schema ? this.#schema.parsePatch(patch) : copy(patch);
    for (const key of Object.keys(validated)) {
      if (!Object.hasOwn(previous, key)) throw new TypeError(`Unknown column: ${key}`);
    }
    const next = copy({ ...previous, ...validated });
    if (equal(previous, next)) return;
    this.#rows.set(id, next);
    this.#notify();
  }

  remove(id: string): void {
    this.#assertWritable();
    this.#require(id);
    this.#rows.delete(id);
    this.#notify();
  }

  getChanges(): Changes<T> {
    const inserted: Row<T>[] = [];
    const updated: (Row<T> & { readonly original: Readonly<T> })[] = [];
    const deleted: { readonly id: string; readonly original: Readonly<T> }[] = [];
    for (const row of this.rows) {
      if (row.state === 'inserted') inserted.push(row);
      if (row.state === 'updated') {
        const original = this.#baseline.get(row.id);
        if (original) updated.push(Object.freeze({ ...row, original }));
      }
    }
    for (const [id, original] of this.#baseline) {
      if (!this.#rows.has(id)) deleted.push(Object.freeze({ id, original }));
    }
    return Object.freeze({ inserted: Object.freeze(inserted), updated: Object.freeze(updated), deleted: Object.freeze(deleted) });
  }

  /** Local baseline only. This does NOT persist to a server. */
  acceptChanges(): void {
    this.#assertWritable();
    if (!this.dirty) return;
    this.#baseline = new Map(this.#rows);
    this.#notify();
  }

  rejectChanges(): void {
    this.#assertWritable();
    if (!this.dirty) return;
    this.#rows = new Map(this.#baseline);
    this.#notify();
  }

  /** Replaces all data atomically; unsaved changes require explicit consent. */
  replace(rows: readonly T[], options: { discardChanges?: boolean } = {}): void {
    this.#assertWritable();
    if (this.dirty && options.discardChanges !== true) throw new Error('Unsaved changes');
    this.#load(rows);
    this.#notify();
  }

  /** Synchronous, no initial emission. Unsubscribe is idempotent. */
  subscribe(listener: () => void): () => void {
    const subscription = (): void => listener();
    this.#listeners.add(subscription);
    return () => { this.#listeners.delete(subscription); };
  }

  #require(id: string): Readonly<T> {
    const row = this.#rows.get(id);
    if (!row) throw new RangeError(`Unknown row: ${id}`);
    return row;
  }
  #assertWritable(): void {
    if (this.#notifying) throw new Error('Dataset mutations during notification are not allowed');
  }
  #load(rows: readonly T[]): void {
    if (!Array.isArray(rows)) throw new TypeError('Rows must be an array');
    const validated = this.#schema ? this.#schema.parseRows(rows) : Array.from(rows, row => copy(row));
    const next = new Map<string, Readonly<T>>();
    for (const row of validated) next.set(`r${++this.#nextId}`, row);
    this.#rows = next;
    this.#baseline = new Map(next);
  }
  #notify(): void {
    this.#revision++;
    this.#notifying = true;
    const errors: unknown[] = [];
    try {
      for (const listener of [...this.#listeners]) {
        if (!this.#listeners.has(listener)) continue;
        try { listener(); } catch (error) { errors.push(error); }
      }
    } finally { this.#notifying = false; }
    if (errors.length) throw new DatasetNotificationError(errors);
  }
}
