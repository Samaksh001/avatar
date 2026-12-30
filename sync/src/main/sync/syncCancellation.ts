// Stopping a sync that is already running.
//
// WHY A SHARED FLAG AND NOT A MESSAGE
//
// The sync runs in a worker thread and spends most of its life awaiting a
// Tally response. A postMessage would sit unread in the worker's queue until
// the current await resolves, which is the same wait the person is trying to
// escape. A SharedArrayBuffer is readable at any instant, from either side,
// with no event loop involved.
//
// WHY IT STOPS BETWEEN BATCHES AND NOT MID-REQUEST
let flag: Int32Array | null = null;

export function installStopFlag(buffer: SharedArrayBuffer | null | undefined): void {
  flag = buffer ? new Int32Array(buffer) : null;
}

export function createStopFlag(): { buffer: SharedArrayBuffer; view: Int32Array } {
  const buffer = new SharedArrayBuffer(4);
  return { buffer, view: new Int32Array(buffer) };
}

export function requestStopOn(view: Int32Array | null): void {
  if (view) Atomics.store(view, 0, 1);
}

export function stopRequested(): boolean {
  return flag ? Atomics.load(flag, 0) === 1 : false;
}

// Thrown at a checkpoint. Carried as its own type so the sync's own error
// handling can tell "the person pressed Stop" apart from "something went
// wrong", which are reported very differently and have different consequences
// for a fresh sync's candidate database.
export class SyncStoppedError extends Error {
  readonly stopped = true;
  constructor(where: string) {
    super(`Sync stopped at the user's request (${where}).`);
    this.name = "SyncStoppedError";
  }
}

export function isSyncStopped(error: unknown): boolean {
  return error instanceof SyncStoppedError || (typeof error === "object" && error !== null && (error as { stopped?: boolean }).stopped === true);
}

// Call at a point where stopping leaves the mirror consistent.
export function throwIfStopped(where: string): void {
  if (stopRequested()) throw new SyncStoppedError(where);
}
