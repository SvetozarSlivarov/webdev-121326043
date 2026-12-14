const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { once } = require('node:events');
const { test } = require('node:test');
const { createServices } = require('../src/application');
const { openDatabase } = require('../src/data/database');
const { createApp } = require('../src/app');

async function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'hall-mcp-test-'));
  const database = join(directory, 'test.sqlite');
  const db = openDatabase(database);
  t.after(() => {
    db.close();
    rmSync(directory, { recursive: true, force: true });
  });
  const services = createServices(db);
  const owner = await services.accounts.register('owner@example.test', 'test password only');
  const other = await services.accounts.register('other@example.test', 'test password only');
  const tomorrow = Date.now() + 86400000;
  const interval = {
    startAt: new Date(tomorrow).toISOString(),
    endAt: new Date(tomorrow + 3600000).toISOString(),
  };
  function call(token, requests) {
    const input =
      requests
        .map(([name, args], id) =>
          JSON.stringify({
            jsonrpc: '2.0',
            id,
            method: 'tools/call',
            params: { name, arguments: args },
          }),
        )
        .join('\n') + '\n';
    const output = spawnSync(
      process.execPath,
      ['--experimental-sqlite', require.resolve('../mcp-server/server')],
      {
        input,
        encoding: 'utf8',
        env: {
          ...process.env,
          DATABASE_URL: '',
          RENDER: '',
          DATABASE_PATH: database,
          HALL_SESSION_TOKEN: token ?? '',
        },
        timeout: 5000,
      },
    );
    assert.equal(output.status, 0);
    if (token) assert.equal((output.stdout + output.stderr).includes(token), false);
    return output.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const { result } = JSON.parse(line);
        return { isError: result.isError, value: JSON.parse(result.content[0].text) };
      });
  }
  return { db, services, owner: owner.token, other: other.token, interval, call };
}

test('AC-12 MCP uses REST services for availability, conflicts and successful booking', async (t) => {
  const { db, services, owner, other, interval, call } = await setup(t);
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const criteria = { ...interval, minCapacity: 30, equipment: [1] };
    const [available] = call(owner, [['list_available_halls', criteria]]);
    const headers = { cookie: `hall_session=${owner}`, 'Content-Type': 'application/json' };
    const query = new URLSearchParams({ ...interval, minCapacity: '30', equipment: '1' });
    const availability = await fetch(`${url}/api/halls?${query}`, { headers });
    assert.equal(availability.status, 200);
    assert.deepEqual(available.value, await availability.json());
    const booking = await fetch(`${url}/api/bookings`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...interval, hallId: 1 }),
    });
    assert.equal(booking.status, 201);
    const [conflict] = call(other, [['create_booking', { ...interval, hallId: 1 }]]);
    assert.equal(conflict.isError, true);
    assert.equal(conflict.value.code, 'conflict');
    assert.equal(db.prepare('SELECT count(*) AS total FROM bookings').get().total, 1);
    const [created] = call(other, [['create_booking', { ...interval, hallId: 2 }]]);
    assert.equal(created.isError, false);
    assert.equal(created.value.userId, await services.accounts.getUserId(other));
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('AC-13 MCP refuses missing or expired sessions and does not expose another user’s bookings', async (t) => {
  const { db, services, owner, other, interval, call } = await setup(t);
  const id = await services.accounts.getUserId(owner);
  await services.bookings.createBooking(id, { ...interval, hallId: 1 });
  assert.equal(call(owner, [['list_my_bookings', {}]])[0].value.length, 1);
  assert.deepEqual(call(other, [['list_my_bookings', {}]])[0].value, []);
  const [spoofed] = call(other, [['list_my_bookings', { userId: id }]]);
  assert.equal(spoofed.isError, true);
  assert.equal(spoofed.value.code, 'invalid');
  db.prepare('UPDATE sessions SET expires_at = 0').run();
  for (const token of [null, other]) {
    const [guest] = call(token, [['list_my_bookings', {}]]);
    assert.equal(guest.isError, true);
    assert.equal(guest.value.code, 'unauthenticated');
  }
  assert.equal(db.prepare('SELECT count(*) AS total FROM bookings').get().total, 1);
});
