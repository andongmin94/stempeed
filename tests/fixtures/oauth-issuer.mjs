// SPDX-License-Identifier: Apache-2.0
// Disposable authorization server for synthetic integration tests, bound to one callback.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';

export function testIssuer(issueToken) {
  let callback;
  const codes = new Map();
  const server = createServer(async (req, res) => {
    const issuer = 'http://127.0.0.1:' + server.address().port;
    const url = new URL(req.url, issuer);
    const p = url.searchParams;
    if (req.method === 'GET' && url.pathname === '/authorize' && callback && p.get('client_id') === 'pilot' &&
        p.get('response_type') === 'code' && p.get('redirect_uri') === callback && p.get('code_challenge_method') === 'S256') {
      const code = randomBytes(24).toString('hex');
      codes.set(code, p.get('code_challenge'));
      const next = new URL(callback);
      next.search = new URLSearchParams({ code, state: p.get('state'), iss: issuer });
      res.writeHead(302, { Location: next.href }); res.end(); return;
    }
    if (req.method === 'POST' && url.pathname === '/token') {
      const chunks = [];
      for await (const part of req) chunks.push(part);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const challenge = codes.get(form.get('code'));
      if (challenge && form.get('client_id') === 'pilot' && form.get('grant_type') === 'authorization_code' &&
          form.get('redirect_uri') === callback && createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') === challenge) {
        codes.delete(form.get('code'));
        try {
          const token = await issueToken();
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ token_type: 'Bearer', access_token: token })); return;
        } catch { res.writeHead(503); res.end(); return; }
      }
    }
    res.writeHead(400); res.end();
  });
  return { server, register: origin => { callback = origin + '/sso/return'; } };
}
