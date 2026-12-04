// SPDX-License-Identifier: Apache-2.0
export type CellValue = string | number | boolean | null;
type Nullability<T> =
  | { readonly nullable?: false; readonly default?: T }
  | { readonly nullable: true; readonly default?: T | null };

export type ColumnDefinition =
  | ({ readonly type: 'string'; readonly minLength?: number; readonly maxLength?: number } & Nullability<string>)
  | ({ readonly type: 'number'; readonly integer?: boolean; readonly min?: number; readonly max?: number } & Nullability<number>)
  | ({ readonly type: 'boolean' } & Nullability<boolean>);
export type ColumnDefinitions = Readonly<Record<string, ColumnDefinition>>;
type ColumnValue<C extends ColumnDefinition> =
  (C extends { type: 'string' } ? string : C extends { type: 'number' } ? number : boolean) |
  (C extends { nullable?: infer N } ? true extends N ? null : never : never);
type SchemaValues<C extends ColumnDefinitions> = { -readonly [K in keyof C]: ColumnValue<C[K]> };
export type InferSchema<S> = S extends Schema<infer T> ? T : never;
export type ValidationCode = 'expected_array' | 'invalid_record' | 'invalid_property' |
  'unknown_column' | 'missing_column' | 'null_not_allowed' | 'invalid_type' |
  'not_finite' | 'not_safe_integer' | 'out_of_range' | 'invalid_length';
export interface ValidationIssue {
  readonly code: ValidationCode;
  readonly column?: string;
  /** Zero-based index, present only when parsing a row array. */
  readonly rowIndex?: number;
}

/** Invalid input, before mutation. Issues contain locations/codes, not cell values. */
export class DatasetValidationError extends TypeError {
  readonly committed = false;
  readonly issues: readonly ValidationIssue[];
  constructor(issues: readonly ValidationIssue[]) {
    super(`Dataset validation failed (${issues.length} issues)`);
    this.name = 'DatasetValidationError';
    this.issues = Object.freeze(issues.map(issue => Object.freeze({ ...issue })));
  }
}

const reserved = new Set(['__proto__', 'constructor', 'prototype']);
/** The intrinsic Object prototype belongs to the realm that created the row. */
export function isPlainRecord(input: unknown): input is object {
  if (input === null || typeof input !== 'object') return false;
  const prototype: object | null = Object.getPrototypeOf(input);
  if (prototype === null || prototype === Object.prototype) return true;
  if (Object.getPrototypeOf(prototype) !== null) return false;
  const constructor: unknown = Object.getOwnPropertyDescriptor(prototype, 'constructor')?.value;
  return typeof constructor === 'function' && constructor.prototype === prototype &&
    Function.prototype.toString.call(constructor) === Function.prototype.toString.call(Object);
}
function properties(input: unknown): Map<PropertyKey, PropertyDescriptor> | undefined {
  if (!isPlainRecord(input)) return undefined;
  const result = new Map<PropertyKey, PropertyDescriptor>();
  for (const key of Reflect.ownKeys(input)) {
    const descriptor = Object.getOwnPropertyDescriptor(input, key);
    if (!descriptor) return undefined;
    result.set(key, descriptor);
  }
  return result;
}
function dataProperty(descriptor: PropertyDescriptor): boolean {
  return descriptor.enumerable === true && Object.hasOwn(descriptor, 'value');
}
function definition(input: unknown): Record<string, unknown> {
  const entries = properties(input);
  if (!entries) throw new TypeError('Schema definitions must be plain records');
  const result: Record<string, unknown> = {};
  for (const [key, descriptor] of entries) {
    if (typeof key !== 'string' || !key.length || reserved.has(key) || !dataProperty(descriptor)) {
      throw new TypeError('Schema definitions require named, enumerable data properties');
    }
    result[key] = descriptor.value;
  }
  return result;
}
function valueIssue(value: unknown, column: ColumnDefinition): ValidationCode | undefined {
  if (value === null) return column.nullable === true ? undefined : 'null_not_allowed';
  if (typeof value !== column.type) return 'invalid_type';
  if (column.type === 'number' && typeof value === 'number') {
    if (!Number.isFinite(value)) return 'not_finite';
    if (column.integer === true && !Number.isSafeInteger(value)) return 'not_safe_integer';
    if ((column.min !== undefined && value < column.min) ||
        (column.max !== undefined && value > column.max)) return 'out_of_range';
  }
  if (column.type === 'string' && typeof value === 'string') {
    if ((column.minLength !== undefined && value.length < column.minLength) ||
        (column.maxLength !== undefined && value.length > column.maxLength)) return 'invalid_length';
  }
  return undefined;
}
function compile(input: unknown): ReadonlyMap<string, ColumnDefinition> {
  const columns = new Map<string, ColumnDefinition>();
  for (const [name, value] of Object.entries(definition(input))) {
    const config = definition(value);
    const type = config['type'];
    if (type !== 'string' && type !== 'number' && type !== 'boolean') throw new TypeError('Unknown column type');
    const allowed = ['type', 'nullable', 'default', ...(type === 'string' ? ['minLength', 'maxLength'] :
      type === 'number' ? ['integer', 'min', 'max'] : [])];
    if (Object.keys(config).some(key => !allowed.includes(key))) throw new TypeError('Unknown column option');
    for (const flag of ['nullable', 'integer']) {
      if (Object.hasOwn(config, flag) && typeof config[flag] !== 'boolean') throw new TypeError('Column flags must be boolean');
    }
    const [lower, upper] = type === 'string' ? ['minLength', 'maxLength'] as const : ['min', 'max'] as const;
    for (const bound of [lower, upper]) {
      if (!Object.hasOwn(config, bound)) continue;
      const limit = config[bound];
      if (typeof limit !== 'number' || !Number.isFinite(limit) ||
          (type === 'string' && (!Number.isSafeInteger(limit) || limit < 0))) throw new TypeError('Invalid column bound');
    }
    const low = config[lower]; const high = config[upper];
    if (typeof low === 'number' && typeof high === 'number' && low > high) throw new TypeError('Reversed column bounds');
    // The type tag, option names and option types have been checked above.
    const column = Object.freeze(config) as ColumnDefinition;
    if (Object.hasOwn(column, 'default') && valueIssue(column.default, column)) throw new TypeError('Invalid column default');
    columns.set(name, column);
  }
  return columns;
}
function fail(issues: readonly ValidationIssue[]): void {
  if (issues.length) throw new DatasetValidationError(issues);
}

/** Created by defineSchema; exported as a type only from the public entry point. */
export class Schema<T extends { [K in keyof T]: CellValue }> {
  readonly #columns: ReadonlyMap<string, ColumnDefinition>;
  constructor(columns: ColumnDefinitions) {
    this.#columns = compile(columns);
    Object.freeze(this);
  }

  parse(input: unknown): Readonly<T> {
    const issues: ValidationIssue[] = [];
    const result = this.#parse(input, false, issues);
    fail(issues);
    return result as Readonly<T>;
  }

  /** Missing patch columns stay missing: defaults are never applied to a patch. */
  parsePatch(input: unknown): Readonly<Partial<T>> {
    const issues: ValidationIssue[] = [];
    const result = this.#parse(input, true, issues);
    fail(issues);
    return result as Readonly<Partial<T>>;
  }

  parseRows(input: unknown): readonly Readonly<T>[] {
    if (!Array.isArray(input)) throw new DatasetValidationError([{ code: 'expected_array' }]);
    const issues: ValidationIssue[] = [];
    const rows: Readonly<T>[] = [];
    // Inspect own slots instead of invoking a custom iterator or an index getter.
    for (let rowIndex = 0; rowIndex < input.length; rowIndex++) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(rowIndex));
      if (!descriptor || !dataProperty(descriptor)) {
        issues.push({ code: 'invalid_property', rowIndex });
        continue;
      }
      rows.push(this.#parse(descriptor.value, false, issues, rowIndex) as Readonly<T>);
    }
    fail(issues);
    return Object.freeze(rows);
  }

  #parse(input: unknown, partial: boolean, issues: ValidationIssue[], rowIndex?: number): Readonly<Record<string, CellValue>> {
    const add = (code: ValidationCode, column?: string): void => {
      issues.push({ code, ...(column === undefined ? {} : { column }), ...(rowIndex === undefined ? {} : { rowIndex }) });
    };
    const entries = properties(input);
    if (!entries) { add('invalid_record'); return Object.freeze({}); }
    const result: Record<string, CellValue> = {};
    for (const [key, descriptor] of entries) {
      if (typeof key !== 'string' || reserved.has(key) || !dataProperty(descriptor)) {
        add('invalid_property', typeof key === 'string' ? key : undefined);
      } else if (!this.#columns.has(key)) add('unknown_column', key);
    }
    for (const [name, column] of this.#columns) {
      const descriptor = entries.get(name);
      let value: unknown;
      if (!descriptor) {
        if (partial) continue;
        if (!Object.hasOwn(column, 'default')) { add('missing_column', name); continue; }
        value = column.default;
      } else {
        if (!dataProperty(descriptor)) continue;
        value = descriptor.value;
      }
      const code = valueIssue(value, column);
      if (code) { add(code, name); continue; }
      // valueIssue guarantees a finite scalar/null compatible with this column.
      result[name] = value as CellValue;
    }
    return Object.freeze(result);
  }
}

/** Compile once, copy the definition, and infer row types from its column tags. */
export function defineSchema<const C extends ColumnDefinitions>(columns: C): Schema<SchemaValues<C>> {
  return new Schema<SchemaValues<C>>(columns);
}
