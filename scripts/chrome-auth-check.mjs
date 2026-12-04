// SPDX-License-Identifier: Apache-2.0
// Test-only CDP waiter. Real wall-clock I/O, not a virtual-time DOM snapshot.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export async function chromeAuthCheck(url) {
  return chromeChecks(url, '/tests/auth-live.html', ['globalThis.stempeedAuthTest']);
}

// Only callers that start their own loopback example server supply these test expressions.
export async function chromeChecks(url, pathname, expressions, { userGesture = false } = {}) {
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port || target.username || target.password ||
      !['/', '/board-list', '/tests/auth-live.html', '/nexacro/index.html', '/preview/'].includes(pathname) || target.pathname !== pathname || target.search || target.hash) {
    throw new TypeError('Only the isolated loopback example is allowed');
  }
  const profile = await mkdtemp(join(tmpdir(), 'stempeed-auth-chrome-'));
  const browser = spawn(process.env.CHROME_BIN ?? 'google-chrome', [
    '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
    '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  let socket; let stopped = false; let launchFailed = false; let timer;
  let closingNormally = false;
  let serial = 0;
  const pending = new Map(); const events = new Map();
  browser.once('error', () => { launchFailed = true; });
  const exited = new Promise(resolve => browser.once('close', resolve));
  function failPending() {
    for (const item of pending.values()) item.reject(new Error('Browser connection closed during ' + item.method));
    for (const [event, item] of events) item.reject(new Error('Browser connection closed before ' + event));
    pending.clear(); events.clear();
  }
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      if (socket.readyState !== WebSocket.OPEN) { reject(new Error('Browser connection unavailable')); return; }
      const id = ++serial; pending.set(id, { resolve, reject, method });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  const work = async () => {
    let port;
    for (let attempt = 0; attempt < 200 && !stopped; attempt++) {
      if (launchFailed || browser.exitCode !== null) throw new Error('Chrome did not start with its normal sandbox');
      try {
        const value = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
        if (!/^\d+$/.test(value) || Number(value) < 1024 || Number(value) > 65535) throw new Error('Invalid browser endpoint');
        port = value; break;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    }
    if (!port || stopped) throw new Error('Chrome startup deadline exceeded');
    const origin = `http://127.0.0.1:${port}`;
    const response = await fetch(`${origin}/json/list`, { signal: AbortSignal.timeout(3000), redirect: 'error' });
    if (!response.ok) throw new Error('Browser target list unavailable');
    const targets = await response.json();
    const page = targets.find(item => item.type === 'page' && item.url === 'about:blank');
    const endpoint = new URL(page?.webSocketDebuggerUrl ?? 'invalid:');
    if (endpoint.protocol !== 'ws:' || endpoint.hostname !== '127.0.0.1' || endpoint.port !== port) throw new Error('Browser target outside loopback');
    socket = new WebSocket(endpoint);
    socket.addEventListener('message', event => {
      let message;
      try { message = JSON.parse(String(event.data)); }
      catch { failPending(); socket.close(); return; }
      if (message.id) {
        const item = pending.get(message.id); if (!item) return;
        pending.delete(message.id);
        if (message.error) item.reject(new Error(`Browser command failed: ${item.method}`)); else item.resolve(message.result);
      } else if (events.has(message.method)) {
        const item = events.get(message.method); events.delete(message.method); item.resolve();
      }
    });
    socket.addEventListener('close', failPending);
    socket.addEventListener('error', failPending);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error('Browser connection failed')), { once: true });
    });
    await command('Page.enable');
    let checks = 0;
    let stage;
    let pass = false;
    for (const [index, expression] of expressions.entries()) {
      const loaded = new Promise((resolve, reject) => events.set('Page.loadEventFired', { resolve, reject }));
      const navigation = index === 0 ? command('Page.navigate', { url: target.href }) : command('Page.reload');
      const [result] = await Promise.all([navigation, loaded]);
      if (result.errorText) throw new Error('Browser navigation failed');
      // Navigating a headless Linux tab can leave the document visible without keyboard focus.
      await command('Page.bringToFront');
      const evaluated = await command('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, allowUnsafeEvalBlockedByCSP: false, userGesture,
      });
      if (evaluated.exceptionDetails) throw new Error('Browser test promise failed');
      const value = evaluated.result?.value;
      if (!value || typeof value.pass !== 'boolean' || !Number.isSafeInteger(value.checks) ||
          typeof value.stage !== 'string' || !/^[a-z_]{1,40}$/.test(value.stage)) throw new Error('Browser returned no test result');
      checks += value.checks;
      stage = value.stage;
      pass = value.pass;
      if (!pass) break;
    }
    const version = await command('Browser.getVersion');
    // Chrome can close its socket before acknowledging Browser.close. Its exit status is authoritative.
    socket.send(JSON.stringify({ id: ++serial, method: 'Browser.close' }));
    if (await exited !== 0) throw new Error('Browser exited abnormally after the checks');
    closingNormally = true;
    // Return only test-owned labels/counts, never DOM, credentials or identity data.
    return { pass, checks, stage, version: version.product };
  };
  try {
    return await Promise.race([
      work(), new Promise((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Browser authentication deadline exceeded')), 45000); }),
    ]);
  } finally {
    stopped = true; clearTimeout(timer); socket?.close(); failPending();
    if (!closingNormally) browser.kill('SIGTERM');
    let killTimer;
    await Promise.race([exited, new Promise(resolve => { killTimer = setTimeout(() => { browser.kill('SIGKILL'); resolve(); }, 1000); })]);
    clearTimeout(killTimer);
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
