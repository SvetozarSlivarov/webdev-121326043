CREATE TABLE external_identities (
  provider TEXT NOT NULL,
  subject TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (provider, subject),
  UNIQUE (provider, user_id)
) STRICT;

ALTER TABLE sessions ADD COLUMN password_setup_until INTEGER;

CREATE TABLE oidc_attempts (
  state TEXT PRIMARY KEY NOT NULL,
  browser_hash TEXT NOT NULL,
  nonce TEXT NOT NULL,
  verifier TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('login', 'link', 'password')),
  session_hash TEXT REFERENCES sessions(id_hash) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
) STRICT;
