// SPDX-License-Identifier: Apache-2.0
import { DatasetNotificationError } from '../../../packages/data/dist/index.js';

type CommitResult = 'unchanged' | 'applied' | 'invalid' | 'composing';

/** Example-local input state. Confirmed business values are read from Dataset, never copied here. */
export class TextDraft {
  #draft: string | undefined;
  #error: string | undefined;
  #composing = false;
  readonly #read: () => string;
  readonly #write: (value: string) => void;
  readonly #validate: (value: string) => string | undefined;

  constructor(read: () => string, write: (value: string) => void, validate: (value: string) => string | undefined) {
    this.#read = read;
    this.#write = write;
    this.#validate = validate;
  }

  get value(): string { return this.#draft ?? this.#read(); }
  get pending(): boolean { return this.#draft !== undefined; }
  get error(): string | undefined { return this.#error; }
  get composing(): boolean { return this.#composing; }

  edit(value: string): void {
    this.#draft = !this.#composing && value === this.#read() ? undefined : value;
    if (this.#composing) this.#error = undefined;
    else if (this.#error !== undefined) this.#error = this.#validate(value);
  }

  beginComposition(): void { this.#composing = true; this.#error = undefined; }
  endComposition(value: string): void {
    if (!this.#composing) return;
    this.#composing = false;
    this.edit(value);
  }

  /** Validate without changing Dataset; a toolbar can check every draft before applying any. */
  check(): boolean {
    if (this.#composing) return false;
    this.#error = this.#validate(this.value);
    return this.#error === undefined;
  }

  commit(): CommitResult {
    if (this.#composing) return 'composing';
    if (!this.check()) return 'invalid';
    if (this.#draft === undefined || this.#draft === this.#read()) {
      this.reset();
      return 'unchanged';
    }
    try { this.#write(this.#draft); }
    catch (error) {
      // Subscribers may fail after the value changed. Never leave a retryable draft in that case.
      if (error instanceof DatasetNotificationError) this.reset();
      throw error;
    }
    this.reset();
    return 'applied';
  }

  /** Discard only this input draft, not other changes already held in Dataset. */
  reset(): void { this.#draft = undefined; this.#error = undefined; this.#composing = false; }
}
