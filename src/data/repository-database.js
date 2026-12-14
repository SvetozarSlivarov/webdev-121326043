const { AsyncLocalStorage } = require('node:async_hooks');
const { immediate } = require('./transaction');

const adapters = new WeakMap();

function repositoryDatabase(db) {
  if (db.transaction) return db;
  if (adapters.has(db)) return adapters.get(db);
  const context = new AsyncLocalStorage();
  let pending = Promise.resolve();

  function run(work) {
    if (context.getStore()) return work();
    const operation = pending.then(work);
    pending = operation.catch(() => {});
    return operation;
  }

  const adapter = {
    prepare(sql) {
      const statement = db.prepare(sql);
      return {
        get: (...args) => run(() => statement.get(...args)),
        all: (...args) => run(() => statement.all(...args)),
        run: (...args) => run(() => statement.run(...args)),
      };
    },
    transaction(work) {
      return run(() => immediate(db, () => context.run(true, work)));
    },
  };
  adapters.set(db, adapter);
  return adapter;
}

module.exports = { repositoryDatabase };
