const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');

async function openPostgres(connectionString) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 10000, statement_timeout: 10000 });
  pool.on('error', () => console.error('A PostgreSQL connection was interrupted.'));
  const context = new AsyncLocalStorage();

  async function transaction(work, scope) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (scope === 'accounts') await client.query('SELECT pg_advisory_xact_lock(361210, 2)');
      const result = await context.run(client, work);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  function prepare(sql) {
    let parameter = 0;
    const parameterized = sql.replace(/\?/g, () => `$${++parameter}`);
    const query = (values) => (context.getStore() ?? pool).query(parameterized, values);
    return {
      get: async (...values) => (await query(values)).rows[0],
      all: async (...values) => (await query(values)).rows,
      run: async (...values) => ({ changes: (await query(values)).rowCount }),
    };
  }

  try {
    await transaction(async () => {
      const client = context.getStore();
      await client.query('SELECT pg_advisory_xact_lock(361210, 1)');
      await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY)');
      const directory = join(__dirname, 'postgres-migrations');
      const migrations = readdirSync(directory)
        .filter((name) => /^\d{3}_.+\.sql$/.test(name))
        .sort();
      for (const migration of migrations) {
        const applied = await client.query('SELECT 1 FROM schema_migrations WHERE name = $1', [migration]);
        if (applied.rowCount) continue;
        await client.query(readFileSync(join(directory, migration), 'utf8'));
        await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [migration]);
      }
    });
    return { prepare, transaction, close: () => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}

module.exports = { openPostgres };
