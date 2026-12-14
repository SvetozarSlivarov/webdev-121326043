const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openDatabase } = require('../src/data/database');
const { createAccountRepository } = require('../src/data/accounts');
const { createAccountService } = require('../src/services/accounts');

test('AC-1 registers a hashed password and issues a new session at sign-in', async (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  let now = 0;
  const accounts = createAccountService(createAccountRepository(db), () => now);
  const password = 'example password only';
  assert.ok((await accounts.register()).error);
  assert.ok((await accounts.register('invalid', 'short')).error);
  const registration = await accounts.register('USER@example.test', password);
  const user = db.prepare('SELECT * FROM users').get();
  assert.equal(user.email, 'user@example.test');
  assert.match(user.password_hash, /^[a-f0-9]{32}:[a-f0-9]{128}$/);
  assert.ok((await accounts.register('user@example.test', password)).error);
  const login = await accounts.login('user@example.test', password);
  assert.notEqual(login.token, registration.token);
  assert.equal(await accounts.getUserId(login.token), user.id);
  await accounts.logout(login.token);
  await accounts.logout();
  assert.equal(await accounts.getUserId(login.token), undefined);
  now += registration.maxAge;
  assert.equal(await accounts.getUserId(registration.token), undefined);
  assert.equal(await accounts.getUserId(), undefined);
});

test('AC-2 rejects incorrect and missing credentials without creating a session', async (t) => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const accounts = createAccountService(createAccountRepository(db));
  await accounts.register('user@example.test', 'example password only');
  db.prepare('INSERT INTO users (email) VALUES (?)').run('provider-only@example.test');
  for (const [email, password] of [
    ['user@example.test', 'wrong password'],
    ['missing@example.test', 'example password only'],
    ['provider-only@example.test', 'example password only'],
    [],
  ]) {
    assert.equal((await accounts.login(email, password)).error, 'Invalid email or password.');
  }
  assert.equal(db.prepare('SELECT count(*) AS total FROM sessions').get().total, 1);
});
