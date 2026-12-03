// SPDX-License-Identifier: Apache-2.0
import { existsSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The offline release's "current" link can appear in argv while Node resolves the module URL.
export function isMain(meta) {
  if (typeof meta.main === 'boolean') return meta.main;
  const entry = process.argv[1];
  return !!entry && existsSync(entry) && realpathSync.native(entry) === realpathSync.native(fileURLToPath(meta.url));
}
