// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { backendOrigin } from '../../scripts/serve-egovframe.mjs';
import { pairingCode } from './approval.mjs';

const origin = backendOrigin(process.env.STEMPEED_ASSISTANT_ORIGIN);
if (!origin) throw new Error('Set STEMPEED_ASSISTANT_ORIGIN to the configured local server');
const schema = { type: 'object', properties: {}, additionalProperties: false };
const tools = [
  { name: 'request_assignment_summary', description: 'Start a request. Show the local approval page and pairing code to the signed-in user.', inputSchema: schema },
  { name: 'read_approved_summary', description: 'Read the approved assignment count and total estimated hours once.', inputSchema: schema },
];
let secret;
let initialized = false;
const content = (text, isError = false) => ({ content: [{ type: 'text', text }], isError });
async function handle(message) {
  const { id, method, params } = message ?? {};
  const error = (code, text) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message: text } });
  if (message?.jsonrpc !== '2.0' || typeof method !== 'string') return error(-32600, 'Invalid Request');
  if (id === undefined) return;
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return error(-32600, 'Invalid request id');
  let result;
  if (method === 'initialize') {
    initialized = true;
    result = { protocolVersion: '2025-11-25', capabilities: { tools: {} }, serverInfo: { name: 'stempeed-assignments', version: '0.0.0' } };
  } else if (method === 'ping') result = {};
  else if (!initialized) return error(-32600, 'Initialize first');
  else if (method === 'tools/list') result = { tools };
  else if (method !== 'tools/call') return error(-32601, 'Method not found');
  else if (!params || !tools.some(tool => tool.name === params.name) || (params.arguments !== undefined &&
    (!params.arguments || typeof params.arguments !== 'object' || Array.isArray(params.arguments) || Object.keys(params.arguments).length))) {
    return error(-32602, 'Unknown tool or invalid arguments');
  } else if (params.name === 'request_assignment_summary') {
    secret ??= randomBytes(32).toString('hex');
    result = content(`사용자에게 ${origin}/assistant/ 에서 코드 ${pairingCode(secret)} 로 1회 조회를 승인하도록 안내하세요.`);
  } else if (!secret) result = content('먼저 승인을 요청하세요.', true);
  else {
    try {
      const response = await fetch(origin + '/api/assistant/redeem', {
        method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + secret }, signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) { await response.body?.cancel(); result = content('사용 가능한 승인이 없습니다.', true); }
      else {
        const summary = await response.json();
        if (!Number.isSafeInteger(summary.assignments) || !Number.isSafeInteger(summary.estimatedHours)) throw new Error('Invalid summary');
        secret = undefined;
        result = content(JSON.stringify({ assignments: summary.assignments, estimatedHours: summary.estimatedHours }));
      }
    } catch { result = content('집계를 조회하지 못했습니다.', true); }
  }
  return { jsonrpc: '2.0', id, result };
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  let message;
  try { message = JSON.parse(line); }
  catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) + '\n'); continue; }
  const response = await handle(message);
  if (response) process.stdout.write(JSON.stringify(response) + '\n');
}
