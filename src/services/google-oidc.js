const { createHash, createPublicKey, verify } = require('node:crypto');

const issuer = 'https://accounts.google.com';
const authorizationEndpoint = `${issuer}/o/oauth2/v2/auth`;
const tokenEndpoint = 'https://oauth2.googleapis.com/token';
const keysEndpoint = 'https://www.googleapis.com/oauth2/v3/certs';

function createGoogleProvider({ clientId, clientSecret, redirectUri, fetchJson = fetch, now = Date.now }) {
  if (!clientId || !clientSecret || !redirectUri) return null;

  async function getJson(url, options) {
    const response = await fetchJson(url, {
      ...options,
      signal: AbortSignal.timeout(5000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Google request failed.');
    return response.json();
  }

  return {
    authorizationUrl({ state, nonce, verifier, mode }) {
      const url = new URL(authorizationEndpoint);
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email',
        state,
        nonce,
        prompt: 'select_account',
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      });
      if (mode === 'password') {
        url.searchParams.set('claims', JSON.stringify({ id_token: { auth_time: { essential: true } } }));
      }
      return url.href;
    },
    async exchange({ code, nonce, verifier, mode }) {
      const tokens = await getJson(tokenEndpoint, {
        method: 'POST',
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
          code_verifier: verifier,
        }),
      });
      const parts = typeof tokens.id_token === 'string' ? tokens.id_token.split('.') : [];
      if (parts.length !== 3) throw new Error('Invalid Google identity token.');
      const [encodedHeader, encodedClaims, signature] = parts;
      const header = JSON.parse(Buffer.from(encodedHeader, 'base64url'));
      if (header.alg !== 'RS256' || typeof header.kid !== 'string') {
        throw new Error('Invalid Google identity token.');
      }
      const { keys } = await getJson(keysEndpoint);
      const jwk = keys.find((key) => key.kid === header.kid && key.kty === 'RSA');
      if (
        !jwk ||
        !verify(
          'RSA-SHA256',
          Buffer.from(`${encodedHeader}.${encodedClaims}`),
          createPublicKey({ key: jwk, format: 'jwk' }),
          Buffer.from(signature, 'base64url'),
        )
      ) {
        throw new Error('Invalid Google identity token signature.');
      }
      const claims = JSON.parse(Buffer.from(encodedClaims, 'base64url'));
      const seconds = Math.floor(now() / 1000);
      if (
        ![issuer, 'accounts.google.com'].includes(claims.iss) ||
        claims.aud !== clientId ||
        (claims.azp !== undefined && claims.azp !== clientId) ||
        !Number.isInteger(claims.exp) ||
        claims.exp <= seconds ||
        !Number.isInteger(claims.iat) ||
        claims.iat > seconds + 60 ||
        claims.nonce !== nonce ||
        claims.email_verified !== true
      ) {
        throw new Error('Invalid Google identity token claims.');
      }
      if (
        mode === 'password' &&
        (!Number.isInteger(claims.auth_time) ||
          claims.auth_time < seconds - 300 ||
          claims.auth_time > seconds + 60)
      ) {
        throw new Error('Google authentication is not recent.');
      }
      return { subject: claims.sub, email: claims.email, emailVerified: claims.email_verified };
    },
  };
}

module.exports = { createGoogleProvider };
