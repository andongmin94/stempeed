// SPDX-License-Identifier: Apache-2.0
// The caller already verifies an isolated loopback backend and exact source revision.
import assert from 'node:assert/strict';
import { AuthClient } from '../examples/egovframe/dist/auth-client.js';
import { chromeDump } from './chrome-check.mjs';

export async function authSmoke(origin, browserCheck) {
  let cookie; let rotations = 0;
  const client = new AuthClient(async (path, init) => {
    const response = await fetch(new URL(path, origin), { ...init,
      headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}), ...(init.method === 'POST' ? { Origin: origin } : {}) },
    });
    const set = response.headers.get('set-cookie');
    if (set) {
      const next = set.split(';')[0];
      if (cookie && cookie !== next) rotations++;
      cookie = /Max-Age=0(?:;|$)/.test(set) ? undefined : next;
    }
    return response;
  });
  try {
    await client.refresh(); assert.equal(client.state.status, 'anonymous');
    await assert.rejects(() => client.login('admin', 'INTENTIONALLY-WRONG'), error => error.status === 401);
    await client.refresh();
    // Public test credentials of the pinned upstream sample only. Never logged or persisted.
    await client.login('admin', 'Admin@1234');
    assert.equal(client.state.status, 'authenticated'); assert.ok(client.state.user.roles.includes('ROLE_ADMIN'));
    assert.ok(rotations >= 1, 'Session must rotate on authentication');
    await client.refresh(); assert.equal(client.state.status, 'authenticated');
    await client.logout(); assert.equal(client.state.status, 'anonymous'); assert.equal(cookie, undefined);
    await client.refresh(); assert.equal(client.state.status, 'anonymous');
    await client.login('user', 'User@1234');
    assert.ok(client.state.user.roles.includes('ROLE_USER')); assert.ok(!client.state.user.roles.includes('ROLE_ADMIN'));
    await client.logout();
    let browser = 'not run'; let browserChecks = 0;
    if (browserCheck) {
      const result = await chromeDump(`${origin}/tests/auth-live.html`);
      // Do not log browser DOM on failure: it may contain identity information.
      assert.ok(/<html[^>]*data-auth-test="pass"/.test(result.html), 'Real browser authentication test failed');
      const count = result.html.match(/<title>Stempeed authentication checks: (\d+)<\/title>/);
      assert.ok(count && Number(count[1]) >= 12, 'All authentication browser steps must execute');
      browser = result.version; browserChecks = Number(count[1]);
    }
    return { login: 'pass', rejectedLogin: 'pass', sessionRefresh: 'pass', roleProjection: 'pass', logout: 'pass',
      cookieRotation: 'pass', browser, browserChecks, writes: 'not implemented' };
  } finally { client.dispose(); cookie = undefined; }
}
