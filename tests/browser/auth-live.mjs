// SPDX-License-Identifier: Apache-2.0
// Only served by the isolated live test runner (authTests=true), never by the normal CLI.
import { mountAuth } from '/examples/egovframe/dist/auth-view.js';
const root = document.querySelector('#authentication');
const mounted = mountAuth(root);
const form = root.querySelector('form');
const id = root.querySelector('[name="id"]');
const password = root.querySelector('[name="password"]');
let checks = 0;
let stage = 'initial';
function check(condition) { if (!condition) throw new Error('auth_browser_check_failed'); checks++; }
async function settled(status) {
  for (let i = 0; i < 100; i++) {
    if (root.getAttribute('aria-busy') === 'false' && root.dataset.authState === status) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('auth_browser_state_timeout');
}
globalThis.stempeedAuthTest = (async () => {
try {
  await settled('anonymous'); check(!root.querySelector('[data-login]').disabled);
  stage = 'id_constraints';
  for (const input of [id, document.querySelector('#board-id')]) {
    const initial = input.value;
    input.value = 'test-id';
    check(input.checkValidity());
    input.value = 'test id';
    check(input.validity.patternMismatch);
    input.value = initial;
  }
  stage = 'rejected_login';
  id.value = 'admin'; password.value = 'INTENTIONALLY-WRONG'; form.requestSubmit();
  check(password.value === ''); await settled('unknown'); check(root.querySelector('[data-login]').disabled);
  stage = 'refresh_after_rejection';
  root.querySelector('[data-refresh]').click(); await settled('anonymous');
  // Public demo credentials documented by the pinned official example; never an institution's account.
  stage = 'admin_login';
  password.value = 'Admin@1234'; form.requestSubmit(); check(password.value === '');
  await settled('authenticated'); check(root.querySelector('[data-auth-message]').textContent.includes('(admin)'));
  check(!root.querySelector('[data-logout]').disabled);
  check(!document.cookie.includes('ACCESS_TOKEN') && !document.cookie.includes('stempeed_dev_session'));
  check(localStorage.length === 0 && sessionStorage.length === 0);
  stage = 'authenticated_refresh';
  root.querySelector('[data-refresh]').click(); await settled('authenticated'); checks++;
  stage = 'logout';
  root.querySelector('[data-logout]').click(); await settled('anonymous'); check(root.querySelector('[data-logout]').disabled);
  stage = 'anonymous_refresh';
  root.querySelector('[data-refresh]').click(); await settled('anonymous'); checks++;
  stage = 'dispose';
  mounted.dispose(); check(root.dataset.authState === 'disposed' && password.value === '');
  document.documentElement.dataset.authTest = 'pass';
  document.title = `Stempeed authentication checks: ${checks}`;
  return { pass: true, checks, stage: 'complete' };
} catch {
  document.documentElement.dataset.authTest = 'fail';
  document.title = 'Stempeed authentication checks failed';
  return { pass: false, checks, stage };
} finally { mounted.dispose(); }
})();
