const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { createInterface } = require('node:readline');
const { DatabaseSync } = require('node:sqlite');

async function verifyStart(database) {
  const child = spawn(process.execPath, ['--experimental-sqlite', 'src/server.js'], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '0',
      DATABASE_PATH: database,
      DATABASE_URL: '',
      RENDER: '',
      GOOGLE_CLIENT_ID: '',
      GOOGLE_CLIENT_SECRET: '',
      GOOGLE_REDIRECT_URI: '',
      GEMINI_API_KEY: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const exit = once(child, 'close');
  const output = createInterface({ input: child.stdout });
  try {
    const [line] = await Promise.race([
      once(output, 'line', { signal: AbortSignal.timeout(10000) }),
      exit.then(([code]) => {
        throw new Error(`Production server exited with code ${code}.`);
      }),
    ]);
    const port = line.match(/port (\d+)/)?.[1];
    assert.ok(port);
    const base = `http://127.0.0.1:${port}`;
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    const login = await fetch(`${base}/login`);
    assert.equal(login.status, 200);
    assert.match(await login.text(), /Sign in/);
  } finally {
    output.close();
    child.kill();
    await exit;
  }
}

async function main() {
  const directory = mkdtempSync(join(tmpdir(), 'hall-production-'));
  const database = join(directory, 'hall.sqlite');
  try {
    for (const phase of ['initial start', 'restart']) {
      await verifyStart(database);
      const db = new DatabaseSync(database, { readOnly: true });
      try {
        assert.equal(db.prepare('SELECT count(*) AS total FROM schema_migrations').get().total, 6);
        assert.equal(db.prepare('SELECT count(*) AS total FROM halls').get().total, 10);
      } finally {
        db.close();
      }
      console.log(`Production ${phase}: health and login HTTP 200, six migrations, ten demo halls.`);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
