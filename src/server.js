const { openConfiguredDatabase } = require('./application');
const { createApp } = require('./app');
const { createGoogleProvider } = require('./services/google-oidc');
const { createModelClient } = require('./services/model-client');

async function start() {
  const port = Number(process.env.PORT ?? 3000);
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  const google = createGoogleProvider({
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri,
  });
  const publicOrigin = google ? new URL(redirectUri).origin : undefined;
  const db = await openConfiguredDatabase();
  const app = createApp(db, {
    secureCookies: process.env.NODE_ENV === 'production' || publicOrigin?.startsWith('https://'),
    google,
    publicOrigin,
    modelClient: createModelClient(),
  });
  const server = app.listen(port, () => {
    console.log(`Hall Booking is listening on port ${server.address().port}.`);
  });
  server.once('error', async (error) => {
    console.error(`Hall Booking could not listen (${error.code ?? 'server error'}).`);
    process.exitCode = 1;
    await db.close();
  });
}

start().catch((error) => {
  console.error(`Hall Booking could not start (${error.code ?? 'configuration or database error'}).`);
  process.exitCode = 1;
});
