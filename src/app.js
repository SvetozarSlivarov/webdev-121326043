const express = require('express');
const { join } = require('node:path');
const { createAccountRepository } = require('./data/accounts');
const { createCatalogRepository } = require('./data/catalog');
const { createBookingRepository } = require('./data/bookings');
const { createAccountService } = require('./services/accounts');
const { createCatalogService } = require('./services/catalog');
const { createBookingService } = require('./services/bookings');
const { createModelSearch } = require('./services/model-search');
const { createCatalogRouter } = require('./routes/catalog');
const { createBookingRouter } = require('./routes/bookings');

function createApp(db, { now = Date.now, secureCookies = false, google = null, publicOrigin, modelClient = null } = {}) {
  const app = express();
  const accounts = createAccountService(createAccountRepository(db), now);
  const catalog = createCatalogService(createCatalogRepository(db), now);
  const modelSearch = createModelSearch({ client: modelClient, catalog, now });
  const bookings = createBookingService(createBookingRepository(db), now);
  const cookie = { httpOnly: true, sameSite: 'lax', secure: secureCookies, path: '/' };
  const readCookie = (request, name) =>
    request.headers.cookie?.match(new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})(?:;|$)`))?.[1];
  const readToken = request => readCookie(request, 'hall_session');
  const readGoogleToken = request => readCookie(request, 'hall_oidc');
  const setSession = (request, response, result) => {
    accounts.logout(readToken(request));
    response.cookie('hall_session', result.token, { ...cookie, maxAge: result.maxAge });
  };

  app.disable('x-powered-by');
  app.set('view engine', 'ejs');
  app.set('views', join(__dirname, 'views'));
  app.set('query parser', 'simple');
  app.locals.googleEnabled = Boolean(google);
  app.use('/assets', express.static(join(__dirname, 'public')));
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.use(express.json({ limit: '8kb' }));
  app.use((request, response, next) => {
    response.set('Cache-Control', 'no-store');
    if (request.method === 'POST') {
      const fetchSite = request.get('Sec-Fetch-Site');
      const origin = request.get('Origin');
      const expectedOrigin = publicOrigin ?? `${secureCookies ? 'https' : request.protocol}://${request.get('Host')}`;
      if ((fetchSite && fetchSite !== 'same-origin') || (origin && origin !== expectedOrigin)) {
        return response.sendStatus(403);
      }
    }
    request.userId = accounts.getUserId(readToken(request));
    return next();
  });

  for (const action of ['login', 'register']) {
    app.get(`/${action}`, (request, response) => response.render('auth', { action, error: '' }));
    app.post(`/${action}`, async (request, response, next) => {
      try {
        const { email, password } = request.body ?? {};
        const result = await accounts[action](email, password);
        if (result.error) {
          return response.status(action === 'login' ? 401 : 400).render('auth', { action, error: result.error });
        }
        setSession(request, response, result);
        return response.redirect(303, '/halls');
      } catch (error) {
        return next(error);
      }
    });
  }

  for (const mode of ['login', 'link', 'password']) {
    app.post(`/auth/google/${mode}`, async (request, response, next) => {
      if (!google) return response.status(503).render('message', { message: 'Google sign-in is unavailable.' });
      try {
        const result = await accounts.beginGoogle(
          mode, readToken(request), google, readGoogleToken(request), request.body?.password,
        );
        if (result.error) return response.status(401).render('message', { message: result.error });
        response.cookie('hall_oidc', result.browserToken, { ...cookie, maxAge: result.maxAge });
        return response.redirect(303, result.url);
      } catch (error) {
        return next(error);
      }
    });
  }
  app.get('/auth/google/callback', async (request, response, next) => {
    if (!google) return response.status(503).render('message', { message: 'Google sign-in is unavailable.' });
    response.set('Referrer-Policy', 'no-referrer');
    response.clearCookie('hall_oidc', cookie);
    try {
      const result = await accounts.finishGoogle({
        state: request.query.state, code: request.query.code, browserToken: readGoogleToken(request),
        token: readToken(request), provider: google,
      });
      if (result.error) return response.status(400).render('message', { message: result.error });
      if (result.mode) return response.redirect(303, '/account');
      setSession(request, response, result);
      return response.redirect(303, '/halls');
    } catch (error) {
      return next(error);
    }
  });
  app.get('/account', (request, response) => {
    const settings = accounts.settings(readToken(request));
    if (!settings) return response.redirect('/login');
    return response.render('account', { settings, error: '' });
  });
  app.post('/account/password', async (request, response, next) => {
    const settings = accounts.settings(readToken(request));
    if (!settings) return response.redirect('/login');
    try {
      const result = await accounts.setPassword(readToken(request), request.body?.password);
      if (result.error) return response.status(400).render('account', { settings, error: result.error });
      return response.redirect(303, '/account');
    } catch (error) {
      return next(error);
    }
  });

  app.post('/logout', (request, response) => {
    accounts.logout(readToken(request));
    response.clearCookie('hall_session', cookie);
    response.redirect(303, '/login');
  });
  app.get('/', (request, response) => response.redirect('/halls'));
  app.use('/api/halls', (request, response, next) => {
    if (!request.userId) {
      return response.status(401).json({ error: 'Sign in to view the hall catalog.' });
    }
    return next();
  }, createCatalogRouter(catalog, modelSearch));
  app.use('/api/bookings', createBookingRouter(bookings));
  app.get('/bookings', (request, response) => request.userId
    ? response.render('bookings') : response.redirect('/login'));
  function catalogPage(request, response) {
    if (!request.userId) return response.redirect('/login');
    return response.render('catalog', {
      hallId: request.params.id ?? '',
      date: typeof request.query.date === 'string' ? request.query.date : '',
    });
  }
  app.get('/halls', catalogPage);
  app.get('/halls/:id', catalogPage);
  app.use((error, request, response, next) => {
    if (response.headersSent) return next(error);
    const status = error.status === 400 || error.status === 413 ? error.status : 500;
    const message = status === 500 ? 'Something went wrong. Try again.' : 'Invalid request.';
    if (request.path.startsWith('/api/')) return response.status(status).json({ error: message });
    return response.status(status).render('message', { message });
  });
  return app;
}

module.exports = { createApp };
