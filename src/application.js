const { openDatabase } = require('./data/database');
const { openPostgres } = require('./data/postgres');
const { repositoryDatabase } = require('./data/repository-database');
const { createAccountRepository } = require('./data/accounts');
const { createBookingRepository } = require('./data/bookings');
const { createCatalogRepository } = require('./data/catalog');
const { createAccountService } = require('./services/accounts');
const { createBookingService } = require('./services/bookings');
const { createCatalogService } = require('./services/catalog');

function createServices(db, now = Date.now) {
  return {
    accounts: createAccountService(createAccountRepository(db), now),
    bookings: createBookingService(createBookingRepository(db), now),
    catalog: createCatalogService(createCatalogRepository(db), now),
    checkDatabase: () => repositoryDatabase(db).prepare('SELECT 1').get(),
  };
}

async function openConfiguredDatabase() {
  if (process.env.DATABASE_URL) return openPostgres(process.env.DATABASE_URL);
  if (process.env.RENDER === 'true') throw new Error('DATABASE_URL is required on Render.');
  return openDatabase(process.env.DATABASE_PATH ?? 'hall-booking.sqlite');
}

async function openApplication() {
  const db = await openConfiguredDatabase();
  return { ...createServices(db), close: () => db.close() };
}

module.exports = { createServices, openApplication, openConfiguredDatabase };
