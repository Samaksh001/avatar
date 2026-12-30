import { parentPort, workerData } from 'node:worker_threads';
import Database from 'better-sqlite3';
import '../companyProfile.mjs';
import { mentionsOwnBrand } from '../companyProfileCore.mjs';

const SPARE_ROOT = /spare|parts/i;
const NOT_SPARE = /packing|screw/i;
const num = (s) => { const v = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(v) ? v : 0; };

export function readBook(book, { linkedLedgers = [] } = {}) {
  const db = new Database(book.dbPath, { readonly: true, fileMustExist: true });
  try {
    const co = book.name;
    const from = book.from, to = book.to;
    const groups = db.prepare('SELECT group_name g, parent_group p FROM stock_groups WHERE company_name=?').all(co);
    const parent = new Map(groups.map((g) => [g.g, g.p]));
    const rootOf = (g) => { let x = g, n = 0; while (x && parent.get(x) && parent.get(x) !== 'Primary' && n++ < 20) x = parent.get(x); return x || ''; };
    const spareGroups = new Set();
    for (const g of groups) {
      if (NOT_SPARE.test(g.g)) continue;
      let x = g.g, n = 0, hit = false;
      while (x && n++ < 20) { if (SPARE_ROOT.test(x) && mentionsOwnBrand(x)) { hit = true; break; } x = parent.get(x); }
      if (hit) spareGroups.add(g.g);
    }
    const itemRows = db.prepare('SELECT item_name n, parent_group g, closing_balance_qty cq, standard_rate sr, last_purchase_rate pr, last_sales_rate lr FROM stock_items WHERE company_name=? AND is_deleted=0').all(co);
    const itemByName = new Map(itemRows.map((r) => [r.n, r]));
    const items = {};
    const noteItem = (n, lineRate = 0) => {
      if (items[n]) { if (!items[n].rate && lineRate) items[n].rate = lineRate; return; }
      const r = itemByName.get(n);
      const root = r ? rootOf(r.g) : '';
      items[n] = { spare: !!(r && spareGroups.has(r.g)), rate: num(r?.pr) || num(r?.sr) || num(r?.lr) || lineRate || 0, brand: root, avatar: mentionsOwnBrand(root) || mentionsOwnBrand(n) };
    };
    const ok = (v) => !/^(yes|true|1)$/i.test(String(v.c ?? '')) && !/^(yes|true|1)$/i.test(String(v.o ?? ''));
    const linesOf = db.prepare('SELECT item_name i, quantity q, rate r FROM voucher_items WHERE company_name=? AND voucher_external_key=?');

    const cg = db.prepare("SELECT group_name g FROM ledger_groups WHERE company_name=? AND lower(group_name) LIKE '%service cent%' AND upper(group_name) NOT LIKE '%EXP%'").all(co).map((r) => r.g);
    const centreLedgers = cg.length ? db.prepare(`SELECT ledger_name l, parent_group g FROM ledgers WHERE company_name=? AND parent_group IN (${cg.map(() => '?').join(',')})`).all(co, ...cg) : [];
    const ledgerSet = new Set([...centreLedgers.map((r) => r.l), ...linkedLedgers]);
    const centreLines = [];
    const byParty = db.prepare('SELECT voucher_type t, voucher_date d, external_key k, is_cancelled c, is_optional o FROM vouchers WHERE party_ledger_name=? AND company_name=? AND is_deleted=0 AND voucher_date>=? AND voucher_date<?');
    for (const l of ledgerSet) {
      for (const v of byParty.all(l, co, from, to)) {
        if (!ok(v)) continue;
        for (const x of linesOf.all(co, v.k)) { const q = num(x.q); if (!q) continue; noteItem(x.i, Math.abs(num(x.r))); centreLines.push({ tag: book.tag, ledger: l, type: v.t, date: v.d, item: x.i, qty: Math.abs(q), rate: Math.abs(num(x.r)) }); }
      }
    }
    const repl = new Map();
    const replV = db.prepare("SELECT voucher_type t, voucher_date d, party_ledger_name p, external_key k, is_cancelled c, is_optional o FROM vouchers WHERE voucher_date>=? AND voucher_date<? AND company_name=? AND is_deleted=0 AND voucher_type LIKE '%REPLACEMENT%'").all(from, to, co);
    let replVouchers = 0;
    for (const v of replV) {
      if (!ok(v) || ledgerSet.has(v.p)) continue;
      replVouchers++;
      for (const x of linesOf.all(co, v.k)) {
        const q = Math.abs(num(x.q)); if (!q) continue;
        noteItem(x.i, Math.abs(num(x.r)));
        if (items[x.i]?.spare) continue; 
        const key = `${x.i}\u0000${v.d}`; repl.set(key, (repl.get(key) || 0) + q);
      }
    }
    const replLines = [...repl].map(([k, q]) => { const [item, date] = k.split('\u0000'); return { tag: book.tag, item, date, qty: q }; });
    const spareLines = [];
    const spareNames = itemRows.filter((r) => spareGroups.has(r.g)).map((r) => r.n);
    const bySpare = db.prepare('SELECT voucher_type t, voucher_date d, quantity q, rate r FROM voucher_items WHERE item_name=? AND company_name=? AND voucher_date>=? AND voucher_date<?');
    for (const n of spareNames) {
      noteItem(n);
      for (const x of bySpare.all(n, co, from, to)) { const q = num(x.q); if (!q) continue; if (!items[n].rate && num(x.r)) items[n].rate = Math.abs(num(x.r)); spareLines.push({ tag: book.tag, type: x.t, date: x.d, item: n, qty: Math.abs(q), rate: Math.abs(num(x.r)) }); }
    }
    const stock = book.current ? spareNames.map((n) => ({ tag: book.tag, item: n, qty: num(itemByName.get(n)?.cq), rate: items[n]?.rate || 0 })).filter((s) => s.qty) : [];
    return { book: book.name, tag: book.tag, from, to, centreLedgers: centreLedgers.map((r) => ({ tag: book.tag, ledger: r.l, group: r.g })), centreLines, replLines, replVouchers, spareLines, stock, items };
  } finally { try { db.close(); } catch {  } }
}

if (parentPort && workerData?.books) {
  const out = [];
  for (const book of workerData.books) {
    const t0 = Date.now();
    try { out.push({ ...readBook(book, { linkedLedgers: workerData.linkedLedgers?.[book.tag] || [] }), tookMs: Date.now() - t0 }); }
    catch (e) { out.push({ book: book.name, error: String(e?.message || e) }); }
  }
  parentPort.postMessage(out);
}
