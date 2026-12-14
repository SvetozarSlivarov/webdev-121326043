const assert = require('node:assert/strict');
const { once } = require('node:events');
const { test } = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/data/database');

async function start(t) {
  const db = openDatabase(':memory:');
  const app = createApp(db, { now: () => Date.parse('2027-01-14T12:00:00Z') });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    try {
      await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    } finally {
      db.close();
    }
  });
  await once(server, 'listening');
  return `http://127.0.0.1:${server.address().port}`;
}

function credentials(base, action, password) {
  return fetch(`${base}/${action}`, {
    method: 'POST',
    body: new URLSearchParams({ email: 'demo@example.test', password }),
    redirect: 'manual',
  });
}

test('AC-1 AC-2 AC-14 AC-15 the signed-in catalog reaches details and availability via REST', async (t) => {
  const base = await start(t);
  const guest = await fetch(`${base}/halls`, { redirect: 'manual' });
  assert.equal(guest.headers.get('location'), '/login');
  assert.equal((await fetch(`${base}/api/halls/1/availability?date=2027-01-15`)).status, 401);

  const password = 'example password only';
  assert.equal((await credentials(base, 'register', password)).status, 303);
  const invalid = await credentials(base, 'login', 'wrong password');
  assert.equal(invalid.status, 401);
  assert.match(await invalid.text(), /Invalid email or password/);
  assert.equal(invalid.headers.get('set-cookie'), null);
  const login = await credentials(base, 'login', password);
  assert.equal(login.status, 303);
  assert.equal(login.headers.get('location'), '/halls');
  const session = login.headers.get('set-cookie');
  assert.match(session, /HttpOnly/);
  const headers = { cookie: session.split(';')[0] };

  const catalog = await fetch(`${base}/halls`, { headers });
  assert.equal(catalog.status, 200);
  assert.match(await catalog.text(), /Hall catalog/);
  const date = '2027-01-15';
  const list = await fetch(`${base}/api/halls?date=${date}&minCapacity=20&equipment=1&equipment=2`, {
    headers,
  });
  const { halls } = await list.json();
  assert.deepEqual(
    halls.map((hall) => hall.id),
    [1],
  );

  const detail = await fetch(`${base}/halls/${halls[0].id}?date=${date}`, { headers });
  assert.match(await detail.text(), /data-hall-id="1"/);
  const hall = await fetch(`${base}/api/halls/1`, { headers }).then((response) => response.json());
  assert.equal(hall.name, 'Orion Hall');
  assert.deepEqual(
    hall.equipment.map((item) => item.name),
    ['Projector', 'Whiteboard'],
  );
  const availability = await fetch(`${base}/api/halls/1/availability?date=${date}`, { headers });
  const { slots } = await availability.json();
  assert.equal(slots.length, 12);
  assert.equal(slots[0].startAt, '2027-01-15T06:00:00.000Z');
});

test('AC-1 the account page shows only the signed-in user email', async (t) => {
  const base = await start(t);
  const guest = await fetch(`${base}/account`, { redirect: 'manual' });
  assert.equal(guest.headers.get('location'), '/login');

  const password = 'example password only';
  const registration = await credentials(base, 'register', password);
  const other = await fetch(`${base}/register`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ email: 'other@example.test', password }),
  });
  assert.equal(registration.status, 303);
  assert.equal(other.status, 303);

  const page = await fetch(`${base}/account?email=other%40example.test`, {
    headers: { cookie: registration.headers.get('set-cookie').split(';')[0] },
  });
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.match(html, /<dd>demo@example\.test<\/dd>/);
  assert.doesNotMatch(html, /other@example\.test|example password only/);
});

test('AC-16 catalog HTTP errors map validation to 400 and a missing hall to 404', async (t) => {
  const base = await start(t);
  const registration = await credentials(base, 'register', 'example password only');
  const headers = { cookie: registration.headers.get('set-cookie').split(';')[0] };
  assert.equal((await fetch(`${base}/api/halls?date=bad`, { headers })).status, 400);
  assert.equal((await fetch(`${base}/api/halls?minCapacity=0`, { headers })).status, 400);
  assert.equal((await fetch(`${base}/api/halls/999/availability?date=2027-01-15`, { headers })).status, 404);
});

test('AC-5 AC-6 AC-7 AC-8 AC-9 AC-17 booking API enforces sessions, conflicts and ownership', async (t) => {
  const base = await start(t);
  const password = 'example password only';
  const firstUser = await credentials(base, 'register', password);
  const secondUser = await fetch(`${base}/register`, {
    method: 'POST',
    redirect: 'manual',
    body: new URLSearchParams({ email: 'other@example.test', password }),
  });
  const headersFor = (response) => ({
    cookie: response.headers.get('set-cookie').split(';')[0],
    'Content-Type': 'application/json',
  });
  const first = headersFor(firstUser);
  const second = headersFor(secondUser);
  const interval = { hallId: 1, startAt: '2027-01-15T10:00:00+02:00', endAt: '2027-01-15T11:00:00+02:00' };
  const create = (headers, details = interval) =>
    fetch(`${base}/api/bookings`, {
      method: 'POST',
      headers,
      body: JSON.stringify(details),
    });
  assert.equal((await fetch(`${base}/api/bookings`)).status, 401);
  assert.equal((await create({ 'Content-Type': 'application/json' })).status, 401);
  assert.equal((await create(first, { ...interval, endAt: interval.startAt })).status, 400);

  const claims = await Promise.all([create(first), create(second)]);
  assert.deepEqual(claims.map((response) => response.status).sort(), [201, 409]);
  const winner = claims[0].status === 201 ? 0 : 1;
  const owner = [first, second][winner];
  const other = [first, second][1 - winner];
  const { id } = await claims[winner].json();
  const cancel = (headers) => fetch(`${base}/api/bookings/${id}/cancel`, { method: 'POST', headers });
  assert.equal((await cancel({})).status, 401);
  assert.equal((await cancel(other)).status, 404);
  const mine = await fetch(`${base}/api/bookings`, { headers: owner }).then((response) => response.json());
  assert.deepEqual(
    mine.map((booking) => booking.id),
    [id],
  );
  const page = await fetch(`${base}/bookings`, { headers: owner });
  assert.match(await page.text(), /My bookings/);
  assert.equal(
    (
      await create(other, {
        ...interval,
        startAt: interval.endAt,
        endAt: '2027-01-15T12:00:00+02:00',
      })
    ).status,
    201,
  );
  assert.equal((await cancel(owner)).status, 200);
  assert.equal((await create(other)).status, 201);
});
