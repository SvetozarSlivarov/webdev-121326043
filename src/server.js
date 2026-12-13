const { openDatabase } = require('./data/database');
const { createApp } = require('./app');
const { createGoogleProvider } = require('./services/google-oidc');
const { createModelClient } = require('./services/model-client');

const db = openDatabase(process.env.DATABASE_PATH ?? 'hall-booking.sqlite');
const port = Number(process.env.PORT ?? 3000);
const redirectUri = process.env.GOOGLE_REDIRECT_URI;
const google = createGoogleProvider({
  clientId: process.env.GOOGLE_CLIENT_ID,
  clientSecret: process.env.GOOGLE_CLIENT_SECRET,
  redirectUri,
});
const publicOrigin = google ? new URL(redirectUri).origin : undefined;
const app = createApp(db, { secureCookies: process.env.NODE_ENV === 'production'
  || publicOrigin?.startsWith('https://'), google, publicOrigin, modelClient: createModelClient() });
const server = app.listen(port, () => {
  console.log(`Hall Booking is listening on port ${server.address().port}.`);
});
