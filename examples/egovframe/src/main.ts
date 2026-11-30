// SPDX-License-Identifier: Apache-2.0
import { mountBoard } from './page.js';
const root = document.querySelector<HTMLElement>('#egov-board');
if (!root) throw new Error('Missing board root');
const app = mountBoard(root);
window.addEventListener('pagehide', event => { if (!event.persisted) app.dispose(); });
