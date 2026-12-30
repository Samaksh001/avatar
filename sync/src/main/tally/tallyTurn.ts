// Whose turn it is at Tally: an app order goes in BETWEEN two reads of a sync.
const ORDERS = 0;
const READING = 1;
const POLL_MS = 25;

let turn: Int32Array | null = null; // the worker's side
let waitedMs = 0; // how long this worker's reads have stood aside for orders, in all

export function createTurn(): { buffer: SharedArrayBuffer; view: Int32Array } {
  const buffer = new SharedArrayBuffer(8);
  return { buffer, view: new Int32Array(buffer) };
}

export function installTurn(buffer: SharedArrayBuffer | null | undefined): void {
  turn = buffer ? new Int32Array(buffer) : null;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Read before and after a request: the difference is not time Tally took.
export function waitedForOrdersMs(): number {
  return waitedMs;
}

// Worker side: every Tally request of a sync goes through here.
export async function whenNoOrderWaits<T>(request: () => Promise<T>): Promise<T> {
  const mine = turn;
  if (!mine) return request();
  const from = Date.now();
  for (;;) {
    while (Atomics.load(mine, ORDERS) > 0) await wait(POLL_MS);
    Atomics.store(mine, READING, 1);
    if (Atomics.load(mine, ORDERS) === 0) break;
    Atomics.store(mine, READING, 0);
  }
  waitedMs += Date.now() - from;
  try {
    return await request();
  } finally {
    Atomics.store(mine, READING, 0);
  }
}

// Main side: the sync sends nothing new from claim until release.
export function claimTurn(view: Int32Array): () => void {
  Atomics.add(view, ORDERS, 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    Atomics.sub(view, ORDERS, 1);
  };
}
export function syncIsReading(view: Int32Array): boolean {
  return Atomics.load(view, READING) === 1;
}
