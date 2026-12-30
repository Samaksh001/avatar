class SyncLocalScope {
  #current;
  getStore() { return this.#current; }
  run(store, callback) {
    const previous = this.#current;
    this.#current = store;
    try {
      return callback();
    } finally {
      this.#current = previous;
    }
  }
}

let AsyncLocalStorageCtor = globalThis.AsyncLocalStorage || SyncLocalScope;
let scopeStorage = null;

export function configureAsyncLocalStorage(ctor) {
  if (typeof ctor !== 'function') throw new TypeError('AsyncLocalStorage constructor is required.');
  AsyncLocalStorageCtor = ctor;
  scopeStorage = null;
}

function storage() {
  if (!scopeStorage) scopeStorage = new AsyncLocalStorageCtor();
  return scopeStorage;
}

let defaultFactory = null;

function activeDatabase() {
  const database = storage().getStore();
  if (!database) throw new Error('No scoped metadata database is active in this cloud execution.');
  return database;
}

const scopedDatabaseProxy = new Proxy({}, {
  get(_target, property) {
    if (property === 'close') return () => undefined;
    const database = activeDatabase();
    const value = Reflect.get(database, property);
    return typeof value === 'function' ? value.bind(database) : value;
  },
});

export function createTableUnlessSynced(db, tableName, ddl) {
  if (db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(tableName)) return;
  db.exec(ddl);
}

const ensuredByStore = new WeakMap();
export function ensureSchemaOnce(db, ensureFn) {
  const real = storage().getStore() || db;
  let done = ensuredByStore.get(real);
  if (!done) { done = new WeakSet(); ensuredByStore.set(real, done); }
  if (done.has(ensureFn)) return;
  if (running.has(ensureFn)) return;
  running.add(ensureFn);
  try {
    ensureFn(db);
    done.add(ensureFn);
  } finally {
    running.delete(ensureFn);
  }
}
const running = new Set();

export function configureLocalMetaDb(factory) {
  if (typeof factory !== 'function') throw new TypeError('Metadata database factory must be a function.');
  defaultFactory = factory;
}

export function openMetaDb() {
  if (storage().getStore()) return scopedDatabaseProxy;
  if (!defaultFactory) throw new Error('Local metadata database has not been configured. Import metaDb.mjs in Node entry points.');
  return defaultFactory();
}

let kept = null; let keptFrom = null;
export function keptMetaDb() {
  if (storage().getStore()) return scopedDatabaseProxy;
  if (!kept?.open || keptFrom !== defaultFactory) { kept = openMetaDb(); keptFrom = defaultFactory; }
  return kept;
}

export function inOneSave(database, fn) {
  const save = database.transaction(fn);
  return (save.immediate || save)();
}

export function withScopedMetaDb(database, operation) {
  if (!database || typeof database.prepare !== 'function' || typeof database.transaction !== 'function') {
    throw new TypeError('A synchronous better-sqlite3-compatible metadata database is required.');
  }
  if (typeof operation !== 'function') throw new TypeError('Metadata operation must be a function.');
  return storage().run(database, () => {
    const result = operation();
    if (result && typeof result.then === 'function') {
      throw new Error('Cloud metadata operations must finish synchronously inside their Durable Object scope.');
    }
    return result;
  });
}
