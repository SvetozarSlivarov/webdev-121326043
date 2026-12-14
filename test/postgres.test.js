const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const { createApp } = require('../src/app');
const { openPostgres } = require('../src/data/postgres');

const connectionString = process.env.TEST_POSTGRES_URL;

async function start(db) {
  const server = createApp(db).listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    async close() {
      try {
        await new Promise((resolve) => server.close(resolve));
      } finally {
        await db.close();
      }
    },
  };
}

test(
  'AC-5 AC-6 AC-7 AC-9 AC-13 PostgreSQL preserves bookings and sessions across app restarts',
  {
    skip: !connectionString,
  },
  async () => {
    const firstDb = await openPostgres(connectionString);
    const first = await start(firstDb);
    const startAt = new Date(Date.now() + 24 * 3600000);
    const endAt = new Date(startAt.getTime() + 30 * 60000);
    const booking = { hallId: 1, startAt, endAt };
    let headers;
    let ids;
    try {
      const health = await fetch(`${first.url}/health`);
      assert.equal(health.status, 200);
      const signup = await fetch(`${first.url}/register`, {
        method: 'POST',
        redirect: 'manual',
        body: new URLSearchParams({
          email: `${randomUUID()}@example.test`,
          password: 'Example test password',
        }),
      });
      assert.equal(signup.status, 303);
      headers = {
        cookie: signup.headers.get('set-cookie').split(';')[0],
        'Content-Type': 'application/json',
      };
      const reserve = (details) =>
        fetch(`${first.url}/api/bookings`, {
          method: 'POST',
          headers,
          body: JSON.stringify(details),
        });
      const race = await Promise.all([reserve(booking), reserve(booking)]);
      assert.deepEqual(race.map((response) => response.status).sort(), [201, 409]);
      const created = await race.find((response) => response.status === 201).json();
      const adjacent = await reserve({
        ...booking,
        startAt: endAt,
        endAt: new Date(endAt.getTime() + 30 * 60000),
      });
      assert.equal(adjacent.status, 201);
      ids = [created.id, (await adjacent.json()).id];
    } finally {
      await first.close();
    }

    const secondDb = await openPostgres(connectionString);
    const second = await start(secondDb);
    try {
      const list = await fetch(`${second.url}/api/bookings`, { headers });
      assert.equal(list.status, 200);
      const bookings = await list.json();
      assert.deepEqual(
        bookings.map(({ id }) => id),
        [...ids].reverse(),
      );
      const mcp = spawnSync(process.execPath, ['--experimental-sqlite', 'mcp-server/server.js'], {
        input:
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: { name: 'list_my_bookings', arguments: {} },
          }) + '\n',
        env: {
          ...process.env,
          DATABASE_URL: connectionString,
          HALL_SESSION_TOKEN: headers.cookie.split('=')[1],
        },
        encoding: 'utf8',
        timeout: 10000,
      });
      assert.equal(mcp.status, 0);
      const response = JSON.parse(mcp.stdout).result;
      assert.equal(response.isError, false);
      assert.deepEqual(JSON.parse(response.content[0].text), bookings);
      for (const id of ids) {
        const cancellation = await fetch(`${second.url}/api/bookings/${id}/cancel`, {
          method: 'POST',
          headers,
        });
        assert.equal(cancellation.status, 200);
        assert.equal((await cancellation.json()).status, 'cancelled');
      }
      const migrations = await secondDb.prepare('SELECT name FROM schema_migrations ORDER BY name').all();
      assert.ok(migrations.some(({ name }) => name === '001_schema.sql'));
      assert.ok(migrations.some(({ name }) => name === '002_demo_catalog.sql'));
      assert.ok(migrations.some(({ name }) => name === '003_expand_demo_catalog.sql'));
      assert.equal(Number((await secondDb.prepare('SELECT count(*) AS total FROM halls').get()).total), 10);
    } finally {
      await second.close();
    }
  },
);
