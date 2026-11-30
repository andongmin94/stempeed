// SPDX-License-Identifier: Apache-2.0
// Development verification only. Uses Chrome installed by the CI runner, not a product dependency.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const exec = promisify(execFile);

export async function chromeDump(url) {
  const target = new URL(url);
  if (target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port || target.username || target.password) {
    throw new TypeError('Browser checks only visit explicit loopback test servers');
  }
  const executable = process.env.CHROME_BIN ?? 'google-chrome';
  const { stdout: version } = await exec(executable, ['--version'], { timeout: 10000 });
  const profile = await mkdtemp(join(tmpdir(), 'stempeed-chrome-'));
  try {
    const { stdout } = await exec(executable, [
      '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-background-networking', `--user-data-dir=${profile}`,
      '--dump-dom', '--virtual-time-budget=10000', target.href,
    ], { timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
    return { html: stdout, version: version.trim() };
  } finally { await rm(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); }
}
