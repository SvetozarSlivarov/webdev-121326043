const assert = require('node:assert/strict');
const { test } = require('node:test');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Worker } = require('node:worker_threads');
const { openDatabase } = require('../src/data/database');
const { createBookingRepository } = require('../src/data/bookings');
const { createBookingService } = require('../src/services/bookings');

const now = Date.parse('2027-01-14T12:00:00Z');
const interval = { hallId: 1, startAt: '2027-01-15T10:00:00+02:00', endAt: '2027-01-15T11:00:00+02:00' };

function setup(t, filename = ':memory:') {
  const db = openDatabase(filename);
  t.after(() => db.close());
  db.exec("INSERT INTO users (id, email) VALUES (1, 'one@example.test'), (2, 'two@example.test')");
  return { db, bookings: createBookingService(createBookingRepository(db), () => now) };
}

test('AC-5 creates one confirmed booking visible to its owner', async (t) => {
  const { db, bookings } = setup(t);
  const result = await bookings.createBooking(1, interval);
  assert.equal(result.value.status, 'confirmed');
  assert.equal((await bookings.listMyBookings(1)).value[0].id, result.value.id);
  assert.deepEqual((await bookings.listMyBookings(2)).value, []);
  assert.equal(db.prepare('SELECT count(*) AS total FROM bookings').get().total, 1);
  assert.equal((await bookings.createBooking(1, { ...interval, hallId: 99 })).code, 'not_found');
});

test('AC-6 simultaneous writers on separate connections produce one booking and one conflict', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'hall-booking-test-'));
  const filename = join(directory, 'test.sqlite');
  const { db } = setup(t, filename);
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const gate = new Int32Array(new SharedArrayBuffer(4));
  const source = `
    const { parentPort, workerData } = require('node:worker_threads');
    const { openDatabase } = require(workerData.database);
    const { createBookingRepository } = require(workerData.repository);
    const { createBookingService } = require(workerData.service);
    const db = openDatabase(workerData.filename);
    const service = createBookingService(createBookingRepository(db), () => workerData.now);
    parentPort.postMessage('ready');
    Atomics.wait(workerData.gate, 0, 0, 10000);
    (async () => {
    try {
      parentPort.postMessage(await service.createBooking(workerData.userId, workerData.interval));
    } finally {
      db.close();
    }
    })();
  `;
  const writers = [1, 2].map(
    (userId) =>
      new Worker(source, {
        eval: true,
        workerData: {
          filename,
          userId,
          gate,
          now,
          interval,
          database: require.resolve('../src/data/database'),
          repository: require.resolve('../src/data/bookings'),
          service: require.resolve('../src/services/bookings'),
        },
      }),
  );
  t.after(() => Promise.all(writers.map((writer) => writer.terminate())));
  await Promise.all(writers.map((writer) => once(writer, 'message')));
  const results = Promise.all(writers.map((writer) => once(writer, 'message')));
  const exits = Promise.all(writers.map((writer) => once(writer, 'exit')));
  Atomics.store(gate, 0, 1);
  Atomics.notify(gate, 0);
  const outcomes = (await results).map(([result]) => (result.ok ? 'created' : result.code)).sort();
  await exits;
  assert.deepEqual(outcomes, ['conflict', 'created']);
  assert.equal(db.prepare('SELECT count(*) AS total FROM bookings').get().total, 1);
});

test('AC-7 allows adjacent intervals and rejects an overlapping direct update', async (t) => {
  const { db, bookings } = setup(t);
  const first = (await bookings.createBooking(1, interval)).value;
  const second = (
    await bookings.createBooking(2, {
      ...interval,
      startAt: interval.endAt,
      endAt: '2027-01-15T12:00:00+02:00',
    })
  ).value;
  assert.equal(first.endAt, second.startAt);
  assert.throws(
    () =>
      db.prepare('UPDATE bookings SET start_at = ? WHERE id = ?').run(Date.parse(first.startAt), second.id),
    /booking_overlap/,
  );
});

test('AC-8 rejects invalid intervals without writing a booking', async (t) => {
  const { db, bookings } = setup(t);
  assert.equal((await bookings.createBooking(1, { ...interval, endAt: interval.startAt })).code, 'invalid');
  assert.equal(db.prepare('SELECT count(*) AS total FROM bookings').get().total, 0);
});

test('AC-9 only the owner can cancel, and cancellation frees the interval', async (t) => {
  const { bookings } = setup(t);
  const { id } = (await bookings.createBooking(1, interval)).value;
  assert.equal((await bookings.cancelBooking(2, id)).code, 'not_found');
  assert.equal((await bookings.cancelBooking(1, 999)).code, 'not_found');
  assert.equal((await bookings.cancelBooking(1, 'invalid')).code, 'invalid');
  assert.equal((await bookings.listMyBookings(1)).value[0].status, 'confirmed');
  assert.equal((await bookings.cancelBooking(1, id)).value.status, 'cancelled');
  assert.equal((await bookings.cancelBooking(1, id)).code, 'conflict');
  assert.equal((await bookings.createBooking(2, interval)).ok, true);
});

test('AC-17 requests without a session cannot create, list or cancel bookings', async (t) => {
  const { bookings } = setup(t);
  assert.equal((await bookings.createBooking(undefined, interval)).code, 'unauthenticated');
  assert.equal((await bookings.listMyBookings(undefined)).code, 'unauthenticated');
  assert.equal((await bookings.cancelBooking(undefined, 1)).code, 'unauthenticated');
  assert.deepEqual((await bookings.listMyBookings(1)).value, []);
});
