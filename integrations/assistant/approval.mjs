// SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { parseAssignmentRows } from '../../examples/egovframe/dist/assignments-client.js';

export function pairingCode(secret) {
  return createHash('sha256').update(secret).digest('hex').slice(0, 16);
}

export function assignmentAssistant(auditFile) {
  function audit(event, grant) {
    appendFileSync(auditFile, JSON.stringify({
      time: new Date().toISOString(), event, tool: 'assignment_summary', request: grant.id, actor: grant.actor,
    }) + '\n', { mode: 0o600 });
  }
  return {
    approve(session, sessions, code) {
      if (!session.token || !session.userId) return 401;
      if (typeof code !== 'string' || !/^[a-f0-9]{16}$/.test(code)) return 400;
      for (const other of sessions.values()) {
        if (!other.grant || (other !== session && other.grant.code !== code)) continue;
        if (other.grant.until > Date.now()) return 409;
        audit('expired', other.grant);
        other.grant = undefined;
      }
      const grant = { code, id: randomUUID(), actor: session.userId, until: Math.min(session.expires, Date.now() + 90000) };
      audit('approved', grant);
      session.grant = grant;
      return 200;
    },
    async redeem(secret, sessions, backend, timeoutMs, readJson) {
      if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) return;
      const code = pairingCode(secret);
      const session = [...sessions.values()].find(item => item.grant?.code === code);
      if (!session?.token || !session.editorAccess) return;
      const grant = session.grant;
      session.grant = undefined;
      if (grant.until <= Date.now()) { audit('expired', grant); return; }
      audit('requested', grant);
      const signal = AbortSignal.any([session.editorAccess.signal, AbortSignal.timeout(Math.max(1, Math.min(timeoutMs, grant.until - Date.now())))]);
      let result;
      try {
        const reply = await fetch(backend + '/stempeed/assignments', { signal, redirect: 'error',
          headers: { Accept: 'application/json', Cookie: 'ACCESS_TOKEN=' + session.token } });
        if (reply.ok) {
          const data = await readJson(reply, 1024 * 1024);
          const rows = parseAssignmentRows(data.rows);
          if (rows && !signal.aborted && Date.now() < grant.until) {
            result = { assignments: rows.length, estimatedHours: rows.reduce((sum, row) => sum + (row.estimatedHours ?? 0), 0) };
          }
        } else await reply.body?.cancel();
      } finally { audit(result ? 'released' : 'denied', grant); }
      return result;
    },
  };
}
