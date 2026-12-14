const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');

function openDatabase(filename) {
  const db = new DatabaseSync(filename);
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY);
    `);
    const directory = join(__dirname, 'migrations');
    const migrations = readdirSync(directory)
      .filter((name) => /^\d{3}_.+\.sql$/.test(name))
      .sort();
    const hasMigration = db.prepare('SELECT 1 FROM schema_migrations WHERE name = ?');
    const record = db.prepare('INSERT INTO schema_migrations (name) VALUES (?)');

    for (const migration of migrations) {
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!hasMigration.get(migration)) {
          db.exec(readFileSync(join(directory, migration), 'utf8'));
          record.run(migration);
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { openDatabase };
