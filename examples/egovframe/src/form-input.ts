// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '../../../packages/core/dist/index.js';

type TextField = HTMLInputElement | HTMLTextAreaElement;

export function listen(owner: Scope, target: EventTarget, type: string, handler: EventListener): void {
  target.addEventListener(type, handler);
  owner.add(() => target.removeEventListener(type, handler));
}

export function element<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const target = root.querySelector<T>(selector);
  if (!target) throw new Error(`Missing form element: ${selector}`);
  return target;
}

/** Local input state. Keep the native undo stack and do not write through an active IME. */
export function trackTextInput(owner: Scope, field: TextField, changed: (complete: boolean) => void) {
  let composing = false;
  listen(owner, field, 'compositionstart', () => { composing = true; changed(false); });
  listen(owner, field, 'compositionend', () => { composing = false; changed(true); });
  listen(owner, field, 'input', event => {
    if (event instanceof InputEvent && event.isComposing) composing = true;
    changed(!composing);
  });
  return {
    get composing(): boolean { return composing; },
    endComposition(): boolean {
      const active = composing;
      composing = false;
      return active;
    },
    sync(value: string): void {
      if (!composing && field.value !== value) field.value = value;
    },
  };
}

export function isCompositionKey(event: KeyboardEvent, composing: boolean): boolean {
  return composing || event.isComposing || event.keyCode === 229;
}

export function textareaValue(value: string | undefined): string {
  return value?.replace(/\r\n?/g, '\n') ?? '';
}

export function textError(value: string, label: string, maximum: number): string {
  if (!value.trim()) return `${label}에 공백 외 문자를 입력하세요.`;
  return value.length > maximum ? `${label}을 ${maximum}자 이내로 입력하세요.` : '';
}

export function parseIntegerInput(value: string, minimum: number, maximum: number, nullable = false): number | null | undefined {
  const text = value.trim();
  if (!text) return nullable ? null : undefined;
  if (!/^\d+$/.test(text)) return undefined;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? number : undefined;
}

export function showInputError(field: TextField, message: HTMLElement, error: string): void {
  if (error) {
    field.setAttribute('aria-invalid', 'true');
    field.setAttribute('aria-errormessage', message.id);
  } else {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-errormessage');
  }
  if (message.textContent !== error) message.textContent = error;
  message.hidden = !error;
}
