class SyncLocalScope {
  #current;
  getStore() { return this.#current; }
  run(store, callback) {
    const previous = this.#current;
    this.#current = store;
    try { return callback(); } finally { this.#current = previous; }
  }
}
const scope = new SyncLocalScope();

export function activeIamLookupScope() {
  return scope.getStore();
}

export function withIamLookupScope(reads, operation) {
  if (typeof operation !== 'function') throw new TypeError('IAM lookup scope operation must be a function.');
  const store = { reads: reads || {}, queued: { notifications: [], audits: [] } };
  const result = scope.run(store, operation);
  if (result && typeof result.then === 'function') throw new Error('IAM lookup scope operations must finish synchronously.');
  return { result, queued: store.queued };
}
