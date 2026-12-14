const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openDatabase } = require('../src/data/database');
const { createCatalogRepository } = require('../src/data/catalog');
const { createCatalogService } = require('../src/services/catalog');

const date = '2027-01-15';
const now = () => Date.parse('2027-01-14T12:00:00Z');

function fixture(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  db.prepare('INSERT INTO users (id, email) VALUES (1, ?)').run('demo@example.test');
  const insertBooking = db.prepare(
    'INSERT INTO bookings (hall_id, user_id, start_at, end_at, status) VALUES (?, 1, ?, ?, ?)',
  );
  const service = createCatalogService(createCatalogRepository(db), now);
  return {
    service,
    addBooking: (hallId, start, end, status = 'confirmed') =>
      insertBooking.run(hallId, Date.parse(start), Date.parse(end), status),
    bookingCount: () => db.prepare('SELECT count(*) AS total FROM bookings').get().total,
  };
}

test('AC-4 filters an explicit interval by availability, capacity and every requested equipment ID', async (t) => {
  const { service, addBooking, bookingCount } = fixture(t);
  const filters = {
    minCapacity: '20',
    equipment: ['1', '2'],
    startAt: '2027-01-15T10:00:00+02:00',
    endAt: '2027-01-15T11:00:00+02:00',
  };
  assert.deepEqual(
    (await service.listHalls(filters)).value.halls.map((hall) => hall.id),
    [1],
  );
  addBooking(1, '2027-01-15T08:30:00Z', '2027-01-15T09:30:00Z');
  assert.deepEqual((await service.listHalls(filters)).value.halls, []);
  assert.equal(bookingCount(), 1);
});

test('AC-14 lists halls and shows their persisted capacity, location and equipment', async (t) => {
  const { service } = fixture(t);
  assert.equal((await service.listHalls({})).value.halls.length, 10);
  const { value: largeHalls } = await service.listHalls({ minCapacity: '70', equipment: '3' });
  assert.deepEqual(
    largeHalls.halls.map((item) => item.name),
    ['Atlas Auditorium'],
  );
  const { value: hall } = await service.getHall('1');
  assert.equal(hall.location, 'Building A, floor 1');
  assert.equal(hall.capacity, 32);
  assert.deepEqual(
    hall.equipment.map((item) => item.name),
    ['Projector', 'Whiteboard'],
  );
  assert.equal((await service.getHall('99')).code, 'not_found');
});

test('AC-15 lists future free local slots and filters the catalog by date and capacity', async (t) => {
  const { service, addBooking, bookingCount } = fixture(t);
  addBooking(1, '2027-01-15T07:30:00Z', '2027-01-15T09:00:00Z');
  addBooking(1, '2027-01-15T09:00:00Z', '2027-01-15T10:00:00Z', 'cancelled');
  addBooking(3, '2027-01-15T06:00:00Z', '2027-01-15T18:00:00Z');
  const { value } = await service.getAvailability('1', date);
  assert.equal(value.timeZone, 'Europe/Sofia');
  assert.equal(value.slots.length, 10);
  assert.deepEqual(value.slots.slice(0, 2), [
    { startAt: '2027-01-15T06:00:00.000Z', endAt: '2027-01-15T07:00:00.000Z' },
    { startAt: '2027-01-15T09:00:00.000Z', endAt: '2027-01-15T10:00:00.000Z' },
  ]);
  assert.deepEqual(
    (await service.listHalls({ date, minCapacity: '20' })).value.halls.map((hall) => hall.id),
    [11, 13, 14, 1, 17],
  );
  assert.deepEqual((await service.getAvailability('1', '2027-01-13')).value.slots, []);
  assert.equal(
    (await service.getAvailability('1', '2027-07-15')).value.slots[0].startAt,
    '2027-07-15T05:00:00.000Z',
  );
  assert.equal(bookingCount(), 3);
});

test('AC-16 rejects malformed filters and distinguishes unknown halls', async (t) => {
  const { service } = fixture(t);
  for (const filters of [
    { minCapacity: '0' },
    { minCapacity: ['20', '30'] },
    { equipment: 'x' },
    { date: '2027-02-29' },
    { date, startAt: date },
    { endAt: date },
    { startAt: '2027-01-15T10:00:00', endAt: '2027-01-15T11:00:00+02:00' },
    { startAt: '2027-01-15T10:00:00Z', endAt: '2027-01-15T10:00:00Z' },
  ]) {
    assert.equal((await service.listHalls(filters)).code, 'invalid');
  }
  assert.equal((await service.getHall('-1')).code, 'invalid');
  assert.equal((await service.getAvailability('1', ['2027-01-15'])).code, 'invalid');
  assert.equal((await service.getAvailability('99', date)).code, 'not_found');
});
