const { repositoryDatabase } = require('./repository-database');

function createAccountRepository(database) {
  const db = repositoryDatabase(database);
  const findUser = db.prepare('SELECT id, password_hash AS "passwordHash" FROM users WHERE email = ?');
  const findUserById = db.prepare(
    'SELECT id, email, password_hash AS "passwordHash" FROM users WHERE id = ?',
  );
  const createUser = db.prepare(`
    INSERT INTO users (email, password_hash) VALUES (?, ?)
    ON CONFLICT (email) DO NOTHING RETURNING id
  `);
  const createSession = db.prepare('INSERT INTO sessions (id_hash, user_id, expires_at) VALUES (?, ?, ?)');
  const findSession = db.prepare(`
    SELECT user_id AS "userId", CAST(password_setup_until AS DOUBLE PRECISION) AS "passwordSetupUntil"
    FROM sessions WHERE id_hash = ? AND expires_at > ?
  `);
  const deleteSession = db.prepare('DELETE FROM sessions WHERE id_hash = ?');
  const findIdentity = db.prepare(
    'SELECT user_id AS "userId" FROM external_identities WHERE provider = ? AND subject = ?',
  );
  const findUserIdentity = db.prepare(
    'SELECT subject FROM external_identities WHERE provider = ? AND user_id = ?',
  );
  const linkIdentity = db.prepare(
    'INSERT INTO external_identities (provider, subject, user_id) VALUES (?, ?, ?)',
  );
  const saveAttempt = db.prepare(`
    INSERT INTO oidc_attempts (state, browser_hash, nonce, verifier, mode, session_hash, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const consumeAttempt = db.prepare(`
    DELETE FROM oidc_attempts WHERE state = ? AND browser_hash = ? AND expires_at > ?
    RETURNING nonce, verifier, mode, session_hash AS "sessionHash"
  `);
  const clearAttempts = db.prepare('DELETE FROM oidc_attempts WHERE expires_at <= ? OR browser_hash = ?');
  const permitPasswordSetup = db.prepare('UPDATE sessions SET password_setup_until = ? WHERE id_hash = ?');
  const setPassword = db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash IS NULL');
  return {
    findUser: (email) => findUser.get(email),
    findUserById: (id) => findUserById.get(id),
    createUser: (email, hash) => createUser.get(email, hash),
    createSession: (idHash, userId, expiresAt) => createSession.run(idHash, userId, expiresAt),
    findSession: (idHash, now) => findSession.get(idHash, now),
    deleteSession: (idHash) => deleteSession.run(idHash),
    findIdentity: (provider, subject) => findIdentity.get(provider, subject),
    findUserIdentity: (provider, userId) => findUserIdentity.get(provider, userId),
    linkIdentity: (provider, subject, userId) => linkIdentity.run(provider, subject, userId),
    saveAttempt: (...values) => saveAttempt.run(...values),
    consumeAttempt: (state, browserHash, now) => consumeAttempt.get(state, browserHash, now),
    clearAttempts: (now, browserHash) => clearAttempts.run(now, browserHash),
    permitPasswordSetup: (until, sessionHash) => permitPasswordSetup.run(until, sessionHash),
    setPassword: async (hash, userId) => (await setPassword.run(hash, userId)).changes === 1,
    atomic: (work) => db.transaction(work, 'accounts'),
  };
}

module.exports = { createAccountRepository };
