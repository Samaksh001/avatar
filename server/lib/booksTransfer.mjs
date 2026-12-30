const PIECE = 2500;
const MIN_ROWS = 2 * PIECE;

const plainRow = (r) => {
  if (r === null || typeof r !== 'object' || Object.getPrototypeOf(r) !== Object.prototype) return false;
  for (const k in r) { const v = r[k]; if (v !== null && (typeof v === 'object' || typeof v === 'function')) return false; }
  return true;
};

export function cutBooks(data, minRows = MIN_ROWS) {
  const rest = { ...data }; const tables = []; const links = [];
  const where = new Map(); 
  for (const [name, v] of Object.entries(data)) {
    if (!Array.isArray(v) || v.length < minRows || !v.every((r) => plainRow(r) && !where.has(r))) continue;
    if (new Set(v).size !== v.length) continue;
    v.forEach((r, i) => where.set(r, [tables.length, i]));
    tables.push([name, v]); rest[name] = null;
  }
  for (const [name, v] of Object.entries(rest)) {
    const map = v instanceof Map; if (!map && !Array.isArray(v)) continue;
    const size = map ? v.size : v.length; if (!size) continue;
    let table = -1; let n = 0; const at = new Uint32Array(size); const keys = map ? [] : null; let whole = true;
    for (const e of map ? v : v.entries()) {
      const w = where.get(e[1]);
      if (!w || (table >= 0 && w[0] !== table)) { whole = false; break; }
      table = w[0]; at[n] = w[1]; n += 1; if (map) keys.push(e[0]);
    }
    if (whole) { links.push({ name, table, keys, at }); rest[name] = null; }
  }
  return { rest, tables, links };
}

export async function sendBooks(port, data, { sentAt = null, piece = PIECE, minRows = MIN_ROWS } = {}) {
  const { rest, tables, links } = cutBooks(data, minRows);
  let next; const onAck = () => next?.();
  port.on('message', onAck);
  const send = (m) => new Promise((r) => { next = r; if (sentAt) sentAt[0] = Date.now(); port.postMessage(m); });
  try {
    await send({ rest, order: Object.keys(data), tables: tables.map(([name]) => name), links });
    for (let t = 0; t < tables.length; t += 1) {
      const rows = tables[t][1];
      for (let i = 0; i < rows.length; i += piece) await send({ t, rows: rows.slice(i, i + piece) });
    }
    await send({ end: tables.map(([, rows]) => rows.length) });
  } finally { port.off('message', onAck); port.unref?.(); }
}

export function receiveBooks(worker, { sentAt = null, onPiece = null } = {}) {
  return new Promise((resolve, reject) => {
    let head = null; let got = [];
    worker.on('message', (m) => {
      try {
        if (sentAt?.[0] && onPiece) onPiece(Date.now() - sentAt[0]);
        if (m.rest) { head = m; got = m.tables.map(() => []); }
        else if (m.rows) { const into = got[m.t]; for (const r of m.rows) into.push(r); }
        else if (m.end) {
          if (m.end.length !== got.length || m.end.some((n, i) => n !== got[i].length)) throw new Error('the books did not arrive whole');
          const out = {};
          for (const k of head.order) out[k] = head.rest[k];
          head.tables.forEach((name, i) => { out[name] = got[i]; });
          for (const l of head.links) {
            const rows = got[l.table];
            if (l.keys) { const map = new Map(); l.keys.forEach((k, i) => map.set(k, rows[l.at[i]])); out[l.name] = map; }
            else out[l.name] = Array.from(l.at, (i) => rows[i]);
          }
          resolve(out);
        }
        setImmediate(() => { try { worker.postMessage(1); } catch {  } });
      } catch (e) { reject(e); }
    });
    worker.once('messageerror', reject);
  });
}

export function takeBooks(worker, options) {
  const ended = new Promise((done) => { worker.once('error', () => done()); worker.once('exit', () => done()); });
  const books = new Promise((resolve, reject) => {
    receiveBooks(worker, options).then(resolve, (error) => { reject(error); worker.terminate(); });
    worker.once('error', reject);
    worker.once('exit', (code) => reject(new Error(`build stopped with code ${code}`)));
  });
  return { books, ended };
}
