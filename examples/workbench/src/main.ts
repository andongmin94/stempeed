// SPDX-License-Identifier: Apache-2.0
import { mountWorkbench } from './workbench.js';

const root = document.querySelector<HTMLElement>('#workbench');
if (!root) throw new Error('Missing workbench root');
const workbench = mountWorkbench(root);
function onPageHide(event: PageTransitionEvent): void {
  // A page in the back-forward cache may resume with the same DOM and listeners.
  if (event.persisted) return;
  window.removeEventListener('pagehide', onPageHide);
  workbench.dispose();
}
window.addEventListener('pagehide', onPageHide);
