const { openDatabase } = require('./data/database');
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
  };
}

function openApplication(databasePath) {
  const db = openDatabase(databasePath);
  return { ...createServices(db), close: () => db.close() };
}

module.exports = { createServices, openApplication };
