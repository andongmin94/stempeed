// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDevServer } from './serve.mjs';

// Uses a provisioned browser as a development tool. No browser package in the runtime.
const executable = process.env.CHROME_BIN;
if (!executable) throw new Error('Set CHROME_BIN to the installed Chrome/Chromium executable');
const live = process.argv.includes('--live-egov');
if (live && !process.env.EGOV_BACKEND_URL) throw new Error('EGOV_BACKEND_URL is required for live checks');
const server = createDevServer({ egovBackend: process.env.EGOV_BACKEND_URL });
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const base = `http://127.0.0.1:${server.address().port}`;
try {
  for (const path of ['/tests/workbench.html', '/tests/egovframe.html', ...(live ? ['/tests/egovframe-live.html'] : [])]) {
    const profile = await mkdtemp(join(tmpdir(), 'stempeed-browser-'));
    try {
      const html = await new Promise((resolve, reject) => {
        const args = ['--headless', '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
          `--user-data-dir=${profile}`, '--dump-dom', '--virtual-time-budget=15000', '--timeout=25000', base + path];
        // No policy override, web-security disable or sandbox disabling flags.
        const grouped = process.platform !== 'win32';
        const child = spawn(executable, args, { stdio: ['ignore', 'pipe', 'pipe'], detached: grouped });
        let output = ''; let errors = ''; let settled = false;
        const timer = setTimeout(() => finish(Error('Browser check timed out')), 45_000);
        const finish = (error) => {
          if (settled) return; settled = true; clearTimeout(timer);
          if (error) {
            if (child.pid) {
              try { if (grouped) process.kill(-child.pid, 'SIGKILL'); else child.kill('SIGKILL'); }
              catch (cleanupError) { if (cleanupError.code !== 'ESRCH') error = new AggregateError([error, cleanupError], 'Browser and cleanup failed'); }
            }
            reject(error);
          } else resolve(output);
        };
        child.stdout.on('data', chunk => { output += chunk; if (output.length > 4_000_000) { finish(Error('Browser output too large')); } });
        child.stderr.on('data', chunk => { errors = (errors + chunk).slice(-6000); });
        child.on('error', error => finish(error));
        child.on('close', code => finish(code === 0 ? undefined : Error(`Browser exit ${code}: ${errors}`)));
      });
      if (!/<html\b[^>]*\bdata-test-result="pass"/.test(html)) {
        // Only test results, not the live dataset or full page, enter the CI log.
        const results = /<pre id="results">([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? 'No completion marker';
        throw new Error(`${path}: ${results}`);
      }
      console.log(`PASS real URL browser check: ${path}`);
    } finally { await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
  }
} finally { await new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }); }
