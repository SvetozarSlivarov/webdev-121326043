const assert = require('node:assert/strict');
const { test } = require('node:test');
const { generateKeyPairSync, sign } = require('node:crypto');
const { openDatabase } = require('../src/data/database');
const { createAccountRepository } = require('../src/data/accounts');
const { createAccountService } = require('../src/services/accounts');
const { createGoogleProvider } = require('../src/services/google-oidc');

const identity = { subject: 'google-subject', email: 'user@example.test', emailVerified: true };
const password = 'example password only';
const fakeGoogle = subject => ({
  authorizationUrl: ({ state }) => `https://example.test/?state=${state}`,
  async exchange() { return subject; },
});

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const accounts = createAccountService(createAccountRepository(db));
  async function begin(mode, token, provider) {
    const step = await accounts.beginGoogle(mode, token, provider, undefined, password);
    return {
      state: new URL(step.url).searchParams.get('state'), code: 'test-code',
      browserToken: step.browserToken, token, provider,
    };
  }
  return { db, accounts, begin };
}

test('AC-3 matching email requires explicit linking; Google sub and password then resolve to one user', async t => {
  const { db, accounts, begin } = setup(t);
  const google = fakeGoogle(identity);
  const { token } = await accounts.register(identity.email, password);
  const userId = accounts.getUserId(token);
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
  assert.equal(accounts.getUserId(login.token), userId);
  assert.equal(accounts.getUserId((await accounts.login(identity.email, password)).token), userId);
  assert.equal(db.prepare('SELECT count(*) AS n FROM users').get().n, 1);
  assert.equal(db.prepare('SELECT count(*) AS n FROM external_identities').get().n, 1);
});

test('AC-3 rejects unverified email, links only the current account and requires Google confirmation to set a password', async t => {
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
  assert.equal(accounts.getUserId((await accounts.login(identity.email, password)).token), accounts.getUserId(token));
  assert.ok((await accounts.setPassword(token, password)).error);
});

test('AC-3 a linking callback cannot be completed in a different or expired local session', async t => {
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
    iss: 'https://accounts.google.com', aud: 'test-client', sub: identity.subject,
    email: identity.email, email_verified: true, nonce: 'test-nonce',
    iat: nowSeconds, exp: nowSeconds + 60,
  };
  function token(overrides, validSignature = true) {
    const payload = Buffer.from(JSON.stringify({ ...claims, ...overrides })).toString('base64url');
    const unsigned = `${header}.${payload}`;
    return `${unsigned}.${validSignature ? sign('RSA-SHA256', Buffer.from(unsigned), privateKey).toString('base64url') : 'bad'}`;
  }
  let idToken = token({});
  const provider = createGoogleProvider({
    clientId: 'test-client', clientSecret: 'test-placeholder', redirectUri: 'http://localhost:3000/auth/google/callback',
    now: () => now,
    fetchJson: async url => new Response(JSON.stringify(url.endsWith('/token')
      ? { id_token: idToken } : { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test' }] })),
  });
  const input = { code: 'test-code', nonce: 'test-nonce', verifier: 'test-verifier' };
  assert.deepEqual(await provider.exchange(input), identity);
  await assert.rejects(() => provider.exchange({ ...input, mode: 'password' }), /not recent/);
  idToken = token({ auth_time: nowSeconds });
  assert.deepEqual(await provider.exchange({ ...input, mode: 'password' }), identity);
  for (const invalid of [
    token({}, false), token({ aud: 'wrong' }), token({ nonce: 'wrong' }),
    token({ exp: nowSeconds }), token({ email_verified: false }),
  ]) {
    idToken = invalid;
    await assert.rejects(() => provider.exchange(input), /Invalid Google identity token/);
  }
});
