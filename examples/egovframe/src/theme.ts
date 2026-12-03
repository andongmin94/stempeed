// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '../../../packages/core/dist/index.js';
import { element, listen } from './form-input.js';

export function mountTheme(root: HTMLElement, scope: Scope): void {
  const picker = element<HTMLSelectElement>(root, '#screen-theme');
  const apply = (): void => {
    document.documentElement.dataset['theme'] = picker.value === 'office' ? 'office' : 'public';
  };
  listen(scope, picker, 'change', apply);
  apply();
}
