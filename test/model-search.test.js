const assert = require('node:assert/strict');
const { test } = require('node:test');
const { openDatabase } = require('../src/data/database');
const { createCatalogRepository } = require('../src/data/catalog');
const { createCatalogService } = require('../src/services/catalog');
const { createModelSearch } = require('../src/services/model-search');
const { createModelClient } = require('../src/services/model-client');

const description = 'Зала за 30 души с проектор във вторник следобед';
const request = { description, consent: true };
const criteria = {
  date: '2027-01-19',
  minCapacity: 30,
  equipment: ['Projector'],
  startMinute: 720,
  endMinute: 1080,
};
const now = () => Date.parse('2027-01-17T22:30:00Z');

function setup(t, client, timeoutMs) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const catalog = createCatalogService(createCatalogRepository(db), now);
  return {
    db,
    catalog,
    search: createModelSearch({ client, catalog, now, timeoutMs }),
    bookingCount: () => db.prepare('SELECT count(*) AS total FROM bookings').get().total,
  };
}

test('AC-10 extracts criteria and shows only genuinely free future slots without booking', async (t) => {
  const { db, search, bookingCount } = setup(t, {
    async extract(input) {
      assert.deepEqual(input, {
        description,
        referenceDate: '2027-01-18',
        timeZone: 'Europe/Sofia',
        equipmentNames: ['Projector', 'Video conferencing', 'Whiteboard'],
      });
      return criteria;
    },
  });
  db.prepare('INSERT INTO users (id, email) VALUES (1, ?)').run('example@example.test');
  const insert = db.prepare(
    'INSERT INTO bookings (hall_id, user_id, start_at, end_at, status) VALUES (1, 1, ?, ?, ?)',
  );
  insert.run(Date.parse('2027-01-19T13:00:00+02:00'), Date.parse('2027-01-19T14:00:00+02:00'), 'confirmed');
  insert.run(Date.parse('2027-01-19T14:00:00+02:00'), Date.parse('2027-01-19T15:00:00+02:00'), 'cancelled');

  const result = await search(request);
  assert.equal(result.mode, 'results');
  assert.deepEqual(result.criteria, criteria);
  assert.deepEqual(
    result.matches.map((match) => match.hall.name),
    ['Orion Hall'],
  );
  assert.deepEqual(
    result.matches[0].slots.map((slot) => slot.startAt.slice(11, 16)),
    ['10:00', '12:00', '13:00', '14:00', '15:00'],
  );
  assert.equal(bookingCount(), 2);
});

test('AC-10 a valid search with zero available matches returns an empty result', async (t) => {
  const { search } = setup(t, { extract: async () => ({ ...criteria, minCapacity: 200 }) });
  assert.deepEqual((await search(request)).matches, []);
});

test('AC-10 matching halls are sorted by capacity and ID and slots disappearing from the search are omitted', async (t) => {
  const { db, search } = setup(t, { extract: async () => ({ ...criteria, minCapacity: 1 }) });
  db.exec(`
    INSERT INTO halls VALUES (4, 'Another Hall', 'Building C', 32);
    INSERT INTO hall_equipment VALUES (4, 1);
    INSERT INTO users (id, email) VALUES (1, 'slots@example.test');
  `);
  db.prepare('INSERT INTO bookings (hall_id, user_id, start_at, end_at, status) VALUES (2, 1, ?, ?, ?)').run(
    Date.parse('2027-01-19T12:00:00+02:00'),
    Date.parse('2027-01-19T18:00:00+02:00'),
    'confirmed',
  );
  assert.deepEqual(
    (await search(request)).matches.map((match) => match.hall.id),
    [15, 3, 13, 1, 4],
  );
  const unavailable = createModelSearch({
    client: { extract: async () => criteria },
    catalog: {
      listEquipment: () => [{ id: 1, name: 'Projector' }],
      listHalls: () => ({ value: { halls: [{ id: 1 }] } }),
      getAvailability: () => ({ ok: false }),
    },
    now,
  });
  assert.deepEqual((await unavailable(request)).matches, []);
});

test('AC-11 timeout aborts the fake client and manual catalog remains available', async (t) => {
  let observedSignal;
  const { search, catalog, bookingCount } = setup(
    t,
    {
      extract(input, { signal }) {
        observedSignal = signal;
        return new Promise(() => {});
      },
    },
    10,
  );
  const result = await search(request);
  assert.equal(result.mode, 'manual');
  assert.match(result.message, /timed out.*manual filters/);
  assert.equal(observedSignal.aborted, true);
  assert.deepEqual(
    (await catalog.listHalls({ minCapacity: '30' })).value.halls.map((hall) => hall.name),
    ['Atlas Auditorium', 'Meridian Conference Room', 'Orion Hall'],
  );
  assert.equal(bookingCount(), 0);
});

test('AC-10 the default deadline allows a valid model response after three seconds', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let markStarted;
  const started = new Promise((resolve) => {
    markStarted = resolve;
  });
  const { search } = setup(t, {
    extract() {
      return new Promise((resolve) => {
        setTimeout(() => resolve(criteria), 5000);
        markStarted();
      });
    },
  });
  const result = search(request);
  await started;
  t.mock.timers.tick(5000);
  assert.equal((await result).mode, 'results');
});

test('AC-11 invalid model output never produces suggestions or writes bookings', async (t) => {
  for (const output of [
    null,
    { ...criteria, hallId: 1 },
    { ...criteria, minCapacity: '30' },
    { ...criteria, date: '2027-02-29' },
    { ...criteria, date: '2027-01-17' },
    { ...criteria, equipment: ['Unknown'] },
    { ...criteria, endMinute: 600 },
  ]) {
    const { search, bookingCount } = setup(t, { extract: async () => output });
    assert.equal((await search(request)).mode, 'manual');
    assert.equal(bookingCount(), 0);
  }
});

test('AC-11 missing configuration, missing consent and rate limit leave manual search available', async (t) => {
  const unconfigured = setup(t, createModelClient({ apiKey: '' }));
  assert.equal((await unconfigured.search(request)).mode, 'manual');
  let calls = 0;
  const { search } = setup(
    t,
    createModelClient({
      apiKey: 'test-placeholder',
      fetchResponse: async () => {
        calls++;
        return new Response(null, { status: 429 });
      },
    }),
  );
  assert.equal((await search({ description })).mode, 'manual');
  assert.equal(calls, 0);
  assert.match((await search(request)).message, /usage limit.*manual filters/);
  assert.equal(calls, 1);
});

test('AC-10 the adapter sends the documented input and parses JSON without a real request', async () => {
  const input = {
    description,
    referenceDate: '2027-01-18',
    timeZone: 'Europe/Sofia',
    equipmentNames: ['Projector'],
  };
  const client = createModelClient({
    apiKey: 'test-placeholder',
    model: 'gemini-3.8-flash',
    fetchResponse: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.deepEqual(JSON.parse(body.contents[0].parts[0].text), input);
      assert.equal(options.headers['x-goog-api-key'], 'test-placeholder');
      assert.equal(body.generationConfig.responseMimeType, 'application/json');
      assert.deepEqual(body.generationConfig.thinkingConfig, { thinkingLevel: 'LOW' });
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(criteria) }] } }],
        }),
      );
    },
  });
  assert.deepEqual(await client.extract(input, { signal: new AbortController().signal }), criteria);
});

test('AC-10 a model override is sent without Gemini 3.8-specific settings', async () => {
  const client = createModelClient({
    apiKey: 'test-placeholder',
    model: 'gemini-3.5-flash-lite',
    fetchResponse: async (url, options) => {
      assert.match(url, /gemini-3\.5-flash-lite:generateContent$/);
      assert.equal(JSON.parse(options.body).generationConfig.thinkingConfig, undefined);
      return new Response(
        JSON.stringify({
          candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(criteria) }] } }],
        }),
      );
    },
  });
  assert.deepEqual(await client.extract({ description }, { signal: new AbortController().signal }), criteria);
});

test('AC-11 provider output that is incomplete, missing or invalid never becomes criteria', async () => {
  const input = { description };
  let payload = {};
  const client = createModelClient({
    apiKey: 'test-placeholder',
    fetchResponse: async () => new Response(JSON.stringify(payload)),
  });
  const extract = () => client.extract(input, { signal: new AbortController().signal });
  await assert.rejects(extract, /response incomplete/);
  payload = {
    candidates: [{ finishReason: 'STOP', content: { parts: [{ thought: true }, {}, { text: 'not JSON' }] } }],
  };
  assert.equal(await extract(), null);
});

test('AC-11 distinguishes provider errors without showing upstream content', async (t) => {
  for (const [status, message] of [
    [400, /rejected the request/],
    [403, /denied access/],
    [404, /configured model is unavailable/],
    [503, /could not complete/],
  ]) {
    const client = createModelClient({
      apiKey: 'test-placeholder',
      fetchResponse: async () => new Response('private provider details', { status }),
    });
    const { search } = setup(t, client);
    const result = await search(request);
    assert.equal(result.mode, 'manual');
    assert.match(result.message, message);
    assert.doesNotMatch(result.message, /private provider details|test-placeholder/);
  }
  const { search } = setup(t, {
    extract: async () => {
      throw new Error('private network details');
    },
  });
  assert.equal(
    (await search(request)).message,
    'Search by description could not complete. Use the manual filters below.',
  );
});
