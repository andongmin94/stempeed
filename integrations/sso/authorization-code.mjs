// SPDX-License-Identifier: Apache-2.0
import { createHash, randomBytes } from 'node:crypto';

export function ssoGateway({ issuer, authorize, token, clientId }) {
  const endpoints = [issuer, authorize, token].map(value => new URL(value));
  if (endpoints.some(url => (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port)) ||
      url.origin !== endpoints[0].origin || url.username || url.password || url.search || url.hash) ||
      typeof clientId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(clientId)) throw new TypeError('Invalid SSO gateway configuration');
  function callback(origin) { return origin + '/sso/return'; }
  return {
    start(session, origin) {
      const verifier = randomBytes(32).toString('base64url');
      const state = randomBytes(32).toString('hex');
      session.sso = { verifier, state, until: Math.min(Date.now() + 180000, session.expires) };
      const url = new URL(authorize);
      url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: callback(origin),
        state, code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') }).toString();
      return url.href;
    },
    async exchange(session, origin, input, signal, readJson) {
      const flow = session.sso;
      if (!flow || flow.until <= Date.now() || !input || input.state !== flow.state || input.iss !== issuer ||
          typeof input.code !== 'string' || !/^[\x21-\x7e]{1,2048}$/.test(input.code)) throw new Error('invalid_sso');
      session.sso = undefined;
      const result = await fetch(token, { method: 'POST', redirect: 'error', signal, headers: { Accept: 'application/json' },
        body: new URLSearchParams({ grant_type: 'authorization_code', client_id: clientId, code: input.code,
          code_verifier: flow.verifier, redirect_uri: callback(origin) }) });
      if (!result.ok) { await result.body?.cancel(); throw new Error('not_authenticated'); }
      const data = await readJson(result);
      if (typeof data.access_token !== 'string' || data.access_token.length > 8192 ||
          !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(data.access_token) ||
          typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer') throw new Error('not_authenticated');
      return data.access_token;
    },
  };
}
