// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createDevServer } from './serve.mjs';

// Development tooling only. Use the installed browser and Node's native WebSocket.
// CDP observes real HTTP completion; virtual time can outrun real backend I/O.
async function connect(url) {
  const socket = new WebSocket(url);
  const pending = new Map();
  let nextId = 0;
  function rejectPending(error) {
    for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    pending.clear();
  }
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(String(event.data)); }
    catch { rejectPending(new Error('Invalid browser protocol message')); socket.close(); return; }
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id); clearTimeout(entry.timer);
    if (message.error) entry.reject(new Error(`Browser protocol: ${message.error.message}`));
    else entry.resolve(message.result);
  });
  socket.addEventListener('close', () => rejectPending(new Error('Browser protocol disconnected')));
  socket.addEventListener('error', () => rejectPending(new Error('Browser protocol connection failed')));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { socket.close(); reject(new Error('Browser connection timed out')); }, 5_000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Browser connection failed')); }, { once: true });
    socket.addEventListener('close', () => { clearTimeout(timer); reject(new Error('Browser closed before connection')); }, { once: true });
  });
  return {
    call(method, params = {}) {
      return new Promise((resolve, reject) => {
        if (socket.readyState !== WebSocket.OPEN) { reject(new Error('Browser protocol is not connected')); return; }
        const id = ++nextId;
        const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Browser command timed out: ${method}`)); }, 5_000);
        pending.set(id, { resolve, reject, timer });
        try { socket.send(JSON.stringify({ id, method, params })); }
        catch (error) { pending.delete(id); clearTimeout(timer); reject(error); }
      });
    },
    close() { rejectPending(new Error('Browser protocol closed')); socket.close(); },
  };
}

const executable = process.env.CHROME_BIN;
if (!executable) throw new Error('Set CHROME_BIN to the installed Chrome/Chromium executable');
const live = process.argv.includes('--live-egov');
if (live && !process.env.EGOV_BACKEND_URL) throw new Error('EGOV_BACKEND_URL is required for live checks');
const server = createDevServer({ egovBackend: process.env.EGOV_BACKEND_URL });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
const profile = await mkdtemp(join(tmpdir(), 'stempeed-browser-'));
const grouped = process.platform !== 'win32';
const child = spawn(executable, [
  '--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
  '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'], detached: grouped });
// No sandbox, origin, CSP or administrator-policy overrides.
let stopped = false;
let spawnError;
let diagnostics = '';
child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-4000); });
const exited = new Promise(resolve => {
  child.once('error', error => { spawnError = error; stopped = true; resolve(); });
  child.once('close', () => { stopped = true; resolve(); });
});
function signal(name) {
  if (!child.pid) return;
  try { if (grouped) process.kill(-child.pid, name); else child.kill(name); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
}
try {
  let port;
  const startupDeadline = Date.now() + 15_000;
  while (Date.now() < startupDeadline) {
    if (stopped) throw spawnError ?? new Error(`Browser exited before startup: ${diagnostics}`);
    try {
      const firstLine = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0];
      const value = Number(firstLine);
      if (Number.isInteger(value) && value > 0 && value <= 65535) { port = value; break; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    await sleep(100);
  }
  if (!port) throw new Error(`Browser startup timed out: ${diagnostics}`);
  const debuggerBase = `http://127.0.0.1:${port}`;
  for (const path of ['/tests/workbench.html', '/tests/egovframe.html', ...(live ? ['/tests/egovframe-live.html'] : [])]) {
    const created = await fetch(`${debuggerBase}/json/new?about:blank`, { method: 'PUT', signal: AbortSignal.timeout(5_000) });
    if (!created.ok) throw new Error('Could not open an isolated browser test tab');
    const target = await created.json();
    const client = await connect(target.webSocketDebuggerUrl);
    try {
      await client.call('Page.enable');
      // Headless tabs need a focused page for native focus/blur regression tests.
      await client.call('Page.bringToFront');
      await client.call('Emulation.setFocusEmulationEnabled', { enabled: true });
      const navigation = await client.call('Page.navigate', { url: base + path });
      if (navigation.errorText) throw new Error(`${path}: navigation failed (${navigation.errorText})`);
      let state;
      const deadline = Date.now() + 25_000;
      while (Date.now() < deadline) {
        if (stopped) throw new Error('Browser exited during a test');
        const evaluation = await client.call('Runtime.evaluate', {
          expression: `({ state: document.documentElement?.dataset.testResult ?? '', report: document.querySelector('#results')?.textContent ?? '' })`,
          returnByValue: true,
        });
        if (evaluation.exceptionDetails) throw new Error(`${path}: test result inspection failed`);
        state = evaluation.result?.value;
        if (state?.state === 'pass' || state?.state === 'fail') break;
        // This timer is in Node: it cannot race forward through a pending network request.
        await sleep(100);
      }
      if (state?.state !== 'pass') {
        // Test summaries only: never dump live row data, tokens or the full DOM.
        throw new Error(`${path}: ${String(state?.report || 'No completion marker before deadline').slice(0, 12000)}`);
      }
      console.log(`PASS real URL browser check: ${path}`);
    } finally {
      client.close();
      const closed = await fetch(`${debuggerBase}/json/close/${target.id}`, { signal: AbortSignal.timeout(5_000) });
      if (!closed.ok) throw new Error('Could not close the browser test tab');
    }
  }
} finally {
  try {
    if (!stopped) {
      signal('SIGTERM');
      await Promise.race([exited, sleep(2_000)]);
      if (!stopped) { signal('SIGKILL'); await Promise.race([exited, sleep(2_000)]); }
    }
  } finally {
    await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); });
    await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  }
}
