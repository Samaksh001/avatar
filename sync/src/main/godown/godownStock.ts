
export const GODOWN_STOCK_KEY = "godown_stock_v1";
export const BASIS = "stock-summary";
export const SLOW_REQUEST_MS = 3_000;
export const REQUEST_TIMEOUT_MS = 10_000;
export const PAUSE_BETWEEN_MS = 25;
// Gap Sync's Tally queue keeps before each godown request (its default is
// 1.5 s, which made a night's read take about four hours).
export const QUEUE_GAP_MS = 200;
// An item Tally takes long over (a long history) is not a reason to stop: the
// read pauses SLOW_PAUSE_MS so whoever is typing in Tally has it to themselves,
// then goes on. MAX_SLOW slow items, or one past REQUEST_TIMEOUT_MS, ends it.
export const SLOW_PAUSE_MS = 10_000;
export const MAX_SLOW = 5;

export type GodownItem = { name: string; closing: number };
export type GodownSnapshot = {
  version: 1;
  company: string;
  startedAt: string;
  checkedAt: string;
  // item name -> godown -> quantity (only items whose godowns add up)
  items: Record<string, Record<string, number>>;
  mismatched: Array<{ name: string; closing: number; sum: number }>;
  skipped: string[];
  godowns: string[];
  itemsAsked: number;
  // What each item's godowns were checked against (BASIS). A snapshot saved
  // without it was checked against stale item masters and is read again.
  basis: typeof BASIS;
  slow: Array<{ name: string; ms: number }>;
  // Items Tally did not answer even on a second try: no split for them.
  failed?: string[];
};

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// A name that can be sent safely as a quoted formula string.
export function isSafeItemName(name: string): boolean {
  return !!name && name.trim() === name && !/["\r\n\t]/.test(name) && !/&#\d+;/.test(name) && name.length <= 200;
}

// READ ONLY REQUEST -- DO NOT MODIFY TALLY DATA
export function itemBatchesXml(companyName: string, itemName: string, requestId: string): string | null {
  if (!isSafeItemName(itemName)) return null;
  const id = `AvatarGodownBatches_${requestId.replace(/[^A-Za-z0-9_]/g, "")}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>EXPORT</TALLYREQUEST><TYPE>COLLECTION</TYPE><ID>${id}</ID></HEADER>
<BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT><SVCURRENTCOMPANY>${xmlEscape(companyName)}</SVCURRENTCOMPANY></STATICVARIABLES>
<TDL><TDLMESSAGE><COLLECTION NAME="${id}" ISMODIFY="No"><TYPE>Batch</TYPE><CHILDOF>"${xmlEscape(itemName)}"</CHILDOF><FETCH>NAME,GODOWNNAME,BATCHNAME,CLOSINGBALANCE</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>`;
}

// The first number in a Tally quantity ("120.00 pcs", "-3 coil = 1500.00 mtr",
// " 1,200.50 nos"): the same reading used for the item's own closing stock.
export function firstQty(text: unknown): number {
  const m = String(text ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : 0;
}

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

// Quantity per godown from one item's Batch answer (batches of one godown added).
export function parseItemBatches(xml: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const m of String(xml || "").matchAll(/<BATCH\b[^>]*>([\s\S]*?)<\/BATCH>/gi)) {
    const block = m[1];
    const godown = unescapeXml(((block.match(/<GODOWNNAME[^>]*>([^<]*)</i) || [])[1] || "").trim());
    const qty = firstQty((block.match(/<CLOSINGBALANCE[^>]*>([^<]*)</i) || [])[1]);
    if (!godown) continue;
    out[godown] = Math.round(((out[godown] || 0) + qty) * 1000) / 1000;
  }
  return out;
}

export type GodownProgress = {
  version: 1;
  company: string;
  startedAt: string;
  done: string[];
  items: GodownSnapshot["items"];
  mismatched: GodownSnapshot["mismatched"];
  skipped: string[];
  failed: string[];
  slow: GodownSnapshot["slow"];
};
export const MAX_FAILS_IN_A_ROW = 3;
export const PROGRESS_EVERY = 100;

export async function readGodownStock(input: {
  companyName: string;
  items: GodownItem[];
  ask: (xml: string) => Promise<string>;
  shouldStop?: () => boolean;
  now?: () => Date;
  pause?: (ms: number) => Promise<void>;
  resume?: GodownProgress | null;
  onProgress?: (progress: GodownProgress) => void;
  gapMs?: number;
}): Promise<{ ok: true; snapshot: GodownSnapshot } | { ok: false; reason: string; asked: number; progress: GodownProgress }> {
  const now = input.now || (() => new Date());
  const pause = input.pause || ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const from = input.resume && input.resume.company === input.companyName ? input.resume : null;
  const progress: GodownProgress = {
    version: 1, company: input.companyName, startedAt: from?.startedAt || now().toISOString(),
    done: [...(from?.done || [])], items: { ...(from?.items || {}) }, mismatched: [...(from?.mismatched || [])],
    skipped: [...(from?.skipped || [])], failed: [], slow: [...(from?.slow || [])],
  };
  const done = new Set(progress.done);
  let asked = 0;
  let failsInARow = 0;

  // One item: true when Tally answered (whatever the answer said).
  const readOne = async (item: GodownItem): Promise<boolean> => {
    const xml = itemBatchesXml(input.companyName, item.name, `${Date.now().toString(36)}${asked.toString(36)}`);
    if (!xml) { progress.skipped.push(item.name); return true; }
    const t0 = Date.now();
    let answer: string;
    try { answer = await input.ask(xml); } catch { return false; }
    asked += 1;
    const took = Date.now() - t0;
    if (took > SLOW_REQUEST_MS) { progress.slow.push({ name: item.name, ms: took }); await pause(SLOW_PAUSE_MS); }
    const split = parseItemBatches(answer);
    const sum = Math.round(Object.values(split).reduce((a, q) => a + q, 0) * 1000) / 1000;
    if (Math.abs(sum - item.closing) > 0.001) progress.mismatched.push({ name: item.name, closing: item.closing, sum });
    else progress.items[item.name] = Object.fromEntries(Object.entries(split).filter(([, q]) => Math.abs(q) > 0.0005));
    return true;
  };
  const stopWith = (reason: string) => ({ ok: false as const, reason, asked, progress: { ...progress, done: [...done] } });

  const failedFirstTime: GodownItem[] = [];
  for (const item of input.items) {
    if (done.has(item.name)) continue;
    if (input.shouldStop?.()) return stopWith("stopped");
    if (await readOne(item)) {
      failsInARow = 0;
      done.add(item.name);
    } else {
      failsInARow += 1;
      failedFirstTime.push(item);
      if (failsInARow >= MAX_FAILS_IN_A_ROW) return stopWith(`Tally did not answer ${failsInARow} items in a row (last: "${item.name}"); it is closed or busy. Stopped; the next run goes on from here.`);
      await pause(SLOW_PAUSE_MS);
      continue;
    }
    if (done.size % PROGRESS_EVERY === 0) input.onProgress?.({ ...progress, done: [...done] });
    await pause(input.gapMs ?? PAUSE_BETWEEN_MS);
  }
  // Each item Tally could not answer gets one more try at the end; one that
  // still fails shows no split (listed as failed), the rest of the read stands.
  for (const item of failedFirstTime) {
    if (input.shouldStop?.()) return stopWith("stopped");
    if (await readOne(item)) done.add(item.name);
    else progress.failed.push(item.name);
    await pause(SLOW_PAUSE_MS);
  }
  const godowns = new Set<string>();
  for (const split of Object.values(progress.items)) Object.keys(split).forEach((g) => godowns.add(g));
  return {
    ok: true,
    snapshot: {
      version: 1, company: input.companyName, startedAt: progress.startedAt, checkedAt: now().toISOString(),
      items: progress.items, mismatched: progress.mismatched, skipped: progress.skipped, failed: progress.failed,
      godowns: [...godowns].sort(), itemsAsked: done.size, slow: progress.slow, basis: BASIS,
    },
  };
}

export const DAY_BATCH = 30;
export const DAY_TOTALS_EVERY_MS = 30 * 60_000;
export const DAY_GAP_MS = 400;

export function movedItems(snapshot: GodownSnapshot, items: GodownItem[], onVouchers: Iterable<string>): string[] {
  const touched = new Set(onVouchers);
  const knownWrong = new Map(snapshot.mismatched.map((m) => [m.name, m.closing]));
  return items.filter(({ name, closing }) => {
    if (!isSafeItemName(name)) return false;
    if (touched.has(name)) return true;
    const split = snapshot.items[name];
    if (split) return Math.abs(Object.values(split).reduce((a, q) => a + q, 0) - closing) > 0.001;
    return knownWrong.get(name) !== closing && !(snapshot.failed || []).includes(name);
  }).map((i) => i.name);
}

export function withReadItems(snapshot: GodownSnapshot, read: Pick<GodownProgress, "items">, items: GodownItem[], checkedAt: string): GodownSnapshot {
  const inStock = new Set(items.map((i) => i.name));
  const next: GodownSnapshot["items"] = {};
  for (const [name, split] of Object.entries({ ...snapshot.items, ...read.items })) if (inStock.has(name)) next[name] = split;
  const godowns = new Set<string>();
  for (const split of Object.values(next)) Object.keys(split).forEach((g) => godowns.add(g));
  return {
    ...snapshot, checkedAt, items: next, godowns: [...godowns].sort(),
    mismatched: snapshot.mismatched.filter((m) => inStock.has(m.name) && !read.items[m.name]),
    failed: (snapshot.failed || []).filter((name) => inStock.has(name) && !read.items[name]),
  };
}
