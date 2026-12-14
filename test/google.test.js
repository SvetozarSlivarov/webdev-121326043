const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync, sign } = require('node:crypto');
const { openDatabase } = require('../src/data/database');
const { createAccountRepository } = require('../src/data/accounts');
const { createAccountService } = require('../src/services/accounts');
const { createGoogleProvider } = require('../src/services/google-oidc');

const identity = { subject: 'google-subject', email: 'user@example.test', emailVerified: true };
const password = 'example password only';
const fakeGoogle = (subject) => ({
  authorizationUrl: ({ state }) => `https://example.test/?state=${state}`,
  async exchange() {
    return subject;
  },
});

function setup(t, now = Date.now) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const accounts = createAccountService(createAccountRepository(db), now);
  async function begin(mode, token, provider) {
    const step = await accounts.beginGoogle(mode, token, provider, undefined, password);
    return {
      state: new URL(step.url).searchParams.get('state'),
      code: 'test-code',
      browserToken: step.browserToken,
      token,
      provider,
    };
  }
  return { db, accounts, begin };
}

test('AC-3 matching email requires explicit linking; Google sub and password then resolve to one user', async (t) => {
  const { db, accounts, begin } = setup(t);
  const google = fakeGoogle(identity);
  const { token } = await accounts.register(identity.email, password);
  const userId = await accounts.getUserId(token);
  assert.ok((await accounts.finishGoogle(await begin('login', undefined, google))).error);
  assert.equal(db.prepare('SELECT count(*) AS n FROM external_identities').get().n, 0);
  assert.ok((await accounts.beginGoogle('link', undefined, google)).error);
  assert.ok((await accounts.beginGoogle('link', token, google, undefined, 'incorrect')).error);
  const attempt = await begin('link', token, google);
  assert.ok((await accounts.finishGoogle({ ...attempt, browserToken: '0'.repeat(64) })).error);
  assert.equal((await accounts.finishGoogle(attempt)).mode, 'link');
  assert.ok((await accounts.finishGoogle(attempt)).error);
  const changedEmail = fakeGoogle({ ...identity, email: 'new@example.test' });
  const login = await accounts.finishGoogle(await begin('login', undefined, changedEmail));
  assert.equal(await accounts.getUserId(login.token), userId);
  assert.equal(await accounts.getUserId((await accounts.login(identity.email, password)).token), userId);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM external_identities').get().n, 1);
});

test('AC-3 rejects unverified email, links only the current account and requires Google confirmation to set a password', async (t) => {
  const { accounts, begin } = setup(t);
  const google = fakeGoogle(identity);
  const unverified = fakeGoogle({ ...identity, emailVerified: false });
  assert.ok((await accounts.finishGoogle(await begin('login', undefined, unverified))).error);
  const { token } = await accounts.finishGoogle(await begin('login', undefined, google));
  const other = await accounts.register('other@example.test', password);
  assert.ok((await accounts.finishGoogle(await begin('link', other.token, google))).error);
  assert.ok((await accounts.setPassword(token, password)).error);
  assert.equal((await accounts.finishGoogle(await begin('password', token, google))).mode, 'password');
  assert.equal((await accounts.setPassword(token, password)).ok, true);
  assert.equal(
    await accounts.getUserId((await accounts.login(identity.email, password)).token),
    await accounts.getUserId(token),
  );
  assert.ok((await accounts.setPassword(token, password)).error);
});

test('AC-3 a linking callback cannot be completed in a different or expired local session', async (t) => {
  const { db, accounts, begin } = setup(t);
  const google = fakeGoogle(identity);
  const { token } = await accounts.register(identity.email, password);
  const secondSession = await accounts.login(identity.email, password);
  const switched = await begin('link', token, google);
  assert.ok((await accounts.finishGoogle({ ...switched, token: secondSession.token })).error);
  const expired = await begin('link', token, google);
  db.prepare('UPDATE sessions SET expires_at = 0').run();
  assert.ok((await accounts.finishGoogle(expired)).error);
  assert.equal(db.prepare('SELECT count(*) AS n FROM external_identities').get().n, 0);
});

test('AC-3 Google adapter validates the signature, claims and nonce without contacting Google', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const now = 1800000000000;
  const nowSeconds = now / 1000;
  const header = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'test' })).toString('base64url');
  const claims = {
    iss: 'https://accounts.google.com',
    aud: 'test-client',
    sub: identity.subject,
    email: identity.email,
    email_verified: true,
    nonce: 'test-nonce',
    iat: nowSeconds,
    exp: nowSeconds + 60,
  };
  function token(overrides, validSignature = true, tokenHeader = header) {
    const payload = Buffer.from(JSON.stringify({ ...claims, ...overrides })).toString('base64url');
    const unsigned = `${tokenHeader}.${payload}`;
    return `${unsigned}.${validSignature ? sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url') : 'bad'}`;
  }
  let idToken = token({});
  let upstreamStatus = 200;
  const provider = createGoogleProvider({
    clientId: 'test-client',
    clientSecret: 'test-placeholder',
    redirectUri: 'http://localhost:3000/auth/google/callback',
    now: () => now,
    fetchJson: async (url) =>
      new Response(
        JSON.stringify(
          url.endsWith('/token')
            ? { id_token: idToken }
            : { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] },
        ),
        { status: upstreamStatus },
      ),
  });
  const input = { code: 'test-code', nonce: 'test-nonce', verifier: 'test-verifier' };
  assert.equal(createGoogleProvider({}), null);
  const login = new URL(provider.authorizationUrl({ state: 'test-state', ...input, mode: 'login' }));
  assert.equal(login.searchParams.get('state'), 'test-state');
  assert.equal(login.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(login.searchParams.has('claims'), false);
  const reauth = new URL(provider.authorizationUrl({ state: 'test-state', ...input, mode: 'password' }));
  assert.equal(JSON.parse(reauth.searchParams.get('claims')).id_token.auth_time.essential, true);
  assert.deepEqual(await provider.exchange(input), identity);
  await assert.rejects(() => provider.exchange({ ...input, mode: 'password' }), /not recent/);
  idToken = token({ auth_time: nowSeconds });
  assert.deepEqual(await provider.exchange({ ...input, mode: 'password' }), identity);
  for (const invalid of [
    token({}, false),
    token({ aud: 'wrong' }),
    token({ nonce: 'wrong' }),
    token({ exp: nowSeconds }),
    token({ email_verified: false }),
    token({ azp: 'wrong' }),
    undefined,
    'incomplete',
    token({}, true, Buffer.from('{"alg":"none"}').toString('base64url')),
    token({}, true, Buffer.from('{"alg":"RS256","kid":"unknown"}').toString('base64url')),
  ]) {
    idToken = invalid;
    await assert.rejects(() => provider.exchange(input), /Invalid Google identity token/);
  }
  upstreamStatus = 503;
  await assert.rejects(() => provider.exchange(input), /Google request failed/);
});

test('AC-3 rejects invalid callbacks, duplicate links and expired password setup', async (t) => {
  const clock = Date.now();
  let validClockReads = Infinity;
  const { accounts, begin } = setup(t, () => (validClockReads-- > 0 ? clock : clock + 6 * 60 * 1000));
  const local = await accounts.register(identity.email, password);
  const google = fakeGoogle(identity);
  assert.equal(await accounts.settings(), null);
  assert.equal(await accounts.settings('0'.repeat(64)), null);
  assert.ok((await accounts.login(identity.email, '')).error);
  assert.ok((await accounts.login(identity.email)).error);
  assert.ok((await accounts.login(identity.email, 'x'.repeat(129))).error);
  assert.ok((await accounts.setPassword(local.token, 'short')).error);
  assert.ok((await accounts.finishGoogle({})).error);
  const unavailable = {
    ...google,
    async exchange() {
      throw new Error('test provider unavailable');
    },
  };
  assert.ok((await accounts.finishGoogle(await begin('login', undefined, unavailable))).error);
  const attempt = await begin('link', local.token, google);
  const restarted = await accounts.beginGoogle('link', local.token, google, attempt.browserToken, password);
  assert.ok((await accounts.finishGoogle(attempt)).error);
  assert.equal(
    (
      await accounts.finishGoogle({
        ...attempt,
        state: new URL(restarted.url).searchParams.get('state'),
        browserToken: restarted.browserToken,
      })
    ).mode,
    'link',
  );
  assert.equal((await accounts.finishGoogle(await begin('link', local.token, google))).mode, 'link');
  const otherIdentity = fakeGoogle({ ...identity, subject: 'alternate' });
  assert.ok((await accounts.finishGoogle(await begin('link', local.token, otherIdentity))).error);
  assert.ok((await accounts.finishGoogle(await begin('password', local.token, google))).error);
  const missingIdentity = fakeGoogle({ ...identity, subject: 'unknown' });
  assert.ok((await accounts.finishGoogle(await begin('password', local.token, missingIdentity))).error);
  const race = accounts.beginGoogle('link', local.token, google, undefined, password);
  await accounts.logout(local.token);
  assert.ok((await race).error);

  const providerOnly = fakeGoogle({ ...identity, subject: 'provider-only', email: 'provider@example.test' });
  const account = await accounts.finishGoogle(await begin('login', undefined, providerOnly));
  assert.equal(
    (await accounts.finishGoogle(await begin('password', account.token, providerOnly))).mode,
    'password',
  );
  validClockReads = 2; // The session expires between the settings check and the write transaction.
  assert.ok((await accounts.setPassword(account.token, password)).error);
});
