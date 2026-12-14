const { createHash, randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveKey = promisify(scrypt);
const sessionLifetime = 8 * 60 * 60 * 1000;
const sessionHash = (token) => createHash('sha256').update(token).digest('hex');
const emailFormat = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isToken = (token) => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const newToken = () => randomBytes(32).toString('hex');
const validPassword = (password) =>
  typeof password === 'string' && password.length >= 12 && password.length <= 128;
const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}

async function matchesPassword(user, password) {
  if (typeof password !== 'string' || password.length > 128) return false;
  const [salt, storedKey] = user?.passwordHash?.split(':') ?? ['0'.repeat(32), '0'.repeat(128)];
  const key = await deriveKey(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(storedKey, 'hex')) && Boolean(user?.passwordHash);
}

function createAccountService(repository, now = Date.now) {
  async function signIn(userId) {
    const token = newToken();
    await repository.createSession(sessionHash(token), userId, now() + sessionLifetime);
    return { token, maxAge: sessionLifetime };
  }

  return {
    async register(rawEmail, password) {
      const email = normalizeEmail(rawEmail);
      if (!emailFormat.test(email) || email.length > 254 || !validPassword(password)) {
        return { error: 'Use a valid email and a password of 12 to 128 characters.' };
      }
      const user = await repository.createUser(email, await hashPassword(password));
      return user ? signIn(user.id) : { error: 'Could not register with those details.' };
    },
    async login(rawEmail, password) {
      const error = { error: 'Invalid email or password.' };
      if (typeof rawEmail !== 'string') return error;
      const user = await repository.findUser(rawEmail.trim().toLowerCase());
      return (await matchesPassword(user, password)) ? signIn(user.id) : error;
    },
    async getUserId(token) {
      return isToken(token) ? (await repository.findSession(sessionHash(token), now()))?.userId : undefined;
    },
    async logout(token) {
      if (isToken(token)) await repository.deleteSession(sessionHash(token));
    },
    async beginGoogle(mode, token, provider, previousBrowserToken, password) {
      const hash = isToken(token) ? sessionHash(token) : null;
      const session = hash && (await repository.findSession(hash, now()));
      if (mode !== 'login' && !session) {
        return { error: 'Sign in before changing account settings.' };
      }
      if (
        mode === 'link' &&
        !(await matchesPassword(await repository.findUserById(session.userId), password))
      ) {
        return { error: 'Enter your current password to link Google.' };
      }
      const state = newToken();
      const nonce = newToken();
      const verifier = newToken();
      const browserToken = newToken();
      const maxAge = 10 * 60 * 1000;
      const saved = await repository.atomic(async () => {
        if (mode !== 'login' && !(await repository.findSession(hash, now()))) return false;
        await repository.clearAttempts(
          now(),
          isToken(previousBrowserToken) ? sessionHash(previousBrowserToken) : '',
        );
        await repository.saveAttempt(
          state,
          sessionHash(browserToken),
          nonce,
          verifier,
          mode,
          mode === 'login' ? null : hash,
          now() + maxAge,
        );
        return true;
      });
      if (!saved) return { error: 'Sign in before changing account settings.' };
      return { browserToken, maxAge, url: provider.authorizationUrl({ state, nonce, verifier, mode }) };
    },
    async finishGoogle({ state, code, browserToken, token, provider }) {
      const failure = { error: 'Google sign-in could not be completed. Start again.' };
      if (!isToken(state) || !isToken(browserToken)) return failure;
      const attempt = await repository.consumeAttempt(state, sessionHash(browserToken), now());
      if (!attempt || typeof code !== 'string' || !code) return failure;
      if (attempt.sessionHash && (!isToken(token) || sessionHash(token) !== attempt.sessionHash))
        return failure;

      let identity;
      try {
        identity = await provider.exchange({
          code,
          nonce: attempt.nonce,
          verifier: attempt.verifier,
          mode: attempt.mode,
        });
      } catch {
        return failure;
      }
      const email = normalizeEmail(identity?.email);
      if (
        identity?.emailVerified !== true ||
        !emailFormat.test(email) ||
        email.length > 254 ||
        typeof identity.subject !== 'string' ||
        !identity.subject ||
        identity.subject.length > 255
      )
        return failure;

      return repository.atomic(async () => {
        const linked = await repository.findIdentity('google', identity.subject);
        if (attempt.mode === 'login') {
          if (linked) return signIn(linked.userId);
          const user = await repository.createUser(email, null);
          if (!user) {
            return { error: 'Sign in to your existing account and choose Link Google in account settings.' };
          }
          await repository.linkIdentity('google', identity.subject, user.id);
          return signIn(user.id);
        }

        const session = await repository.findSession(attempt.sessionHash, now());
        if (!session) return failure;
        const user = await repository.findUserById(session.userId);
        if (attempt.mode === 'password') {
          if (linked?.userId !== user.id || user.passwordHash) return failure;
          await repository.permitPasswordSetup(now() + 5 * 60 * 1000, attempt.sessionHash);
          return { mode: 'password' };
        }
        if (linked?.userId === user.id) return { mode: 'link' };
        if (linked || user.email !== email || (await repository.findUserIdentity('google', user.id))) {
          return { error: 'This Google account could not be linked to your current account.' };
        }
        await repository.linkIdentity('google', identity.subject, user.id);
        return { mode: 'link' };
      });
    },
    async settings(token) {
      const session = isToken(token) ? await repository.findSession(sessionHash(token), now()) : null;
      if (!session) return null;
      const user = await repository.findUserById(session.userId);
      return {
        email: user.email,
        linked: Boolean(await repository.findUserIdentity('google', user.id)),
        hasPassword: Boolean(user.passwordHash),
        canSetPassword: !user.passwordHash && session.passwordSetupUntil > now(),
      };
    },
    async setPassword(token, password) {
      if (!validPassword(password)) return { error: 'Use a password of 12 to 128 characters.' };
      if (!(await this.settings(token))?.canSetPassword)
        return { error: 'Confirm your Google account first.' };
      const hash = await hashPassword(password);
      return repository.atomic(async () => {
        const session = await repository.findSession(sessionHash(token), now());
        if (
          !session ||
          !(session.passwordSetupUntil > now()) ||
          !(await repository.setPassword(hash, session.userId))
        ) {
          return { error: 'Confirm your Google account first.' };
        }
        await repository.permitPasswordSetup(null, sessionHash(token));
        return { ok: true };
      });
    },
  };
}

module.exports = { createAccountService };
