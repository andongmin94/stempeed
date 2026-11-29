// SPDX-License-Identifier: Apache-2.0
export type Cleanup = () => void;

/** Owns resources. Cleanup is reverse-order, once-only, and error-isolated. */
export class Scope {
  #closed = false;
  #resources = new Set<Cleanup>();

  get disposed(): boolean { return this.#closed; }

  /** Returns a disposer that also unregisters this resource. */
  add(cleanup: Cleanup): Cleanup {
    let active = true;
    const release = (): void => {
      if (!active) return;
      active = false;
      this.#resources.delete(release);
      cleanup();
    };
    if (this.#closed) release();
    else this.#resources.add(release);
    return release;
  }

  dispose(): void {
    if (this.#closed) return;
    this.#closed = true;
    const errors: unknown[] = [];
    for (const release of [...this.#resources].reverse()) {
      try { release(); } catch (error) { errors.push(error); }
    }
    this.#resources.clear();
    if (errors.length) throw new AggregateError(errors, 'Scope cleanup failed');
  }
}
