// SPDX-License-Identifier: Apache-2.0
import { access } from 'node:fs/promises';
import { createEgovDevServer } from '../../scripts/serve-egovframe.mjs';

const screen = process.argv[2];
if (!screen || process.argv.length !== 3) throw new Error('Usage: node tools/xfdl/preview.mjs <screen.html>');
await access(screen);
const port = Number(process.env.PORT ?? 4190);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new RangeError('PORT must be 1024..65535');
const server = createEgovDevServer({ backend: process.env.STEMPEED_EGOV_BACKEND, previewScreen: screen });
server.listen(port, '127.0.0.1', () => console.log(`Stempeed screen preview http://127.0.0.1:${port}/preview/`));
