import { brand } from './brand.mjs';

// The item code a Tally name starts with: "75540 Desk Lamp" -> 75540, "SIG- 1080 Switch" -> SIG-1080.
export function leadCode(name) {
  const m = String(name ?? '').match(/^\s*([A-Z]{2,4}\s*-\s*\d{3,5}|\d{5})(?=\s|$)/i);
  return m ? m[1].replace(/\s+/g, '').toUpperCase() : '';
}

const COLOURS = new Set(['black', 'white', 'red', 'blue', 'green', 'yellow', 'grey', 'gray', 'brown', 'ivory', 'gold', 'golden', 'silver',
  'pink', 'orange', 'purple', 'copper', 'chrome', 'champagne', 'wood', 'walnut', 'teak', 'beige', 'cream', 'maroon', 'violet', 'rg', 'bb']);
export function commonName(names) {
  const list = [...new Set((names || []).map((n) => String(n ?? '').trim()).filter(Boolean))];
  if (list.length <= 1) return list[0] || '';
  // "1.5 mm" and "1.5mm" are one word here, so a size is never lost between two spellings
  const toks = list.map((n) => n.replace(/(\d)\s+(mm|w|k|a|v|m|mtr|ltr|watt)\b/gi, '$1$2').split(/\s+/));
  const letters = (w) => w.toLowerCase().replace(/[^a-z]/g, '');
  const key = (w) => w.toLowerCase().replace(/[.()]/g, '');
  const own = new Set(`${brand().brand} ${brand().brandWords.join(' ')}`.toLowerCase().split(/\s+/));
  // what differs between the stock items of one code: colour, light colour (3K/4K/6K), "Black Body"
  const variant = (t, i) => COLOURS.has(letters(t[i])) || /^\d{1,2}(\.\d)?k$|^\d{4}k$/i.test(t[i]) || (/^body$/i.test(t[i]) && i > 0 && COLOURS.has(letters(t[i - 1])));
  const N = toks.length, count = new Map();
  for (const t of toks) for (const k of new Set(t.map(key))) count.set(k, (count.get(k) || 0) + 1);
  // a word stays when every item has it, or (three or more items) most have it and it is not a variant word
  // ("Body" goes with the colour in front of it: "Black Body" / "White Body" leave no "Body")
  const keep = (t) => {
    const out = []; let dropped = false;
    t.forEach((w, i) => {
      const c = count.get(key(w)) || 0;
      const stay = (c === N || (N >= 3 && c * 2 >= N && !variant(t, i))) && !(/^body$/i.test(w) && dropped);
      dropped = !stay && COLOURS.has(letters(w));
      if (stay) out.push(w);
    });
    return out;
  };
  const best = toks.map(keep).reduce((a, b) => (b.length > a.length ? b : a));
  const code = leadCode(list[0]).toLowerCase();
  if (best.filter((w) => !own.has(key(w)) && key(w) !== code).length >= 2) return best.join(' ');
  const a = [...toks[0]]; while (a.length > 2 && COLOURS.has(letters(a[a.length - 1]))) a.pop();
  return a.join(' ');
}

// The company's own words, only the spaces tidied.
export const tidy = (text) => String(text ?? '').replace(/\s*-\s*$/, '').replace(/\s+/g, ' ').trim();
const hasNoun = (t) => /\p{L}{3,}/u.test(t);

/** The name to show: the item's own name in Tally without its code, or the price list name with its section when that says too little ("12W"). */
export function cleanName(p) {
  const full = tidy(p.tally_name);
  if (full) {
    const t = leadCode(full) ? tidy(full.replace(/^\s*[A-Z]{0,4}\s*-?\s*\d{3,5}\s*/i, '')) : full;
    if (t) return t.slice(0, 120);
  }
  const short = tidy(p.short_name || p.name);
  const section = tidy(String(p.section || '').split(' · ')[0]) || tidy(p.category);
  return (hasNoun(short) || !section ? short : `${section} ${short}`).slice(0, 120);
}

// Same name twice is no name: add what tells them apart (the Price Book's own words), and
// where that is the same too, the item code. rows: [{ id, name, short_name, item_code, active }].
export function distinct(rows) {
  const out = new Map(rows.map((r) => [r.id, r.name]));
  const groups = new Map();
  for (const r of rows) { const k = `${r.active ? 1 : 0}|${String(r.name).toLowerCase()}`; groups.set(k, [...(groups.get(k) || []), r]); }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const has = (name, w) => name.toLowerCase().split(' ').includes(w.toLowerCase());
    const extras = g.map((r) => tidy(r.short_name || '').split(' ').filter((w) => w && !has(r.name, w)));
    const shared = (w) => extras.every((e) => e.some((x) => x.toLowerCase() === w.toLowerCase()));
    g.forEach((r, i) => { if (r.fixed) return; const add = extras[i].filter((w) => !shared(w)).join(" "); if (add) out.set(r.id, `${r.name} ${add}`.slice(0, 120)); });
    const again = new Map();
    for (const r of g) { const k = out.get(r.id).toLowerCase(); again.set(k, [...(again.get(k) || []), r]); }
    for (const same of again.values()) if (same.length > 1) for (const r of same) if (!r.fixed && String(r.item_code || '').trim()) out.set(r.id, `${out.get(r.id)} · ${String(r.item_code).trim()}`.slice(0, 130));
  }
  // a name made unique above can meet another product's own name ("2 Pin Top" + "Urea" = the
  // other "2 Pin Top Urea"): then the item code, on every built name of that pair
  const final = new Map();
  for (const r of rows) { const k = `${r.active ? 1 : 0}|${out.get(r.id).toLowerCase()}`; final.set(k, [...(final.get(k) || []), r]); }
  for (const same of final.values()) {
    if (same.length < 2) continue;
    for (const r of same) { const c = String(r.item_code || '').trim(); if (c && !r.fixed && !out.get(r.id).endsWith(` · ${c}`)) out.set(r.id, `${out.get(r.id)} · ${c}`.slice(0, 130)); }
  }
  return out;
}

// ---------- in the database ----------
const hasCol = (d, c) => d.prepare('PRAGMA table_info(products)').all().some((x) => x.name === c);
export function nameColumns(d) {
  if (!d.prepare('PRAGMA table_info(products)').all().length) return false;
  if (!hasCol(d, 'short_name')) d.exec("ALTER TABLE products ADD COLUMN short_name TEXT NOT NULL DEFAULT ''");  // the Price Book's own name
  if (!hasCol(d, 'tally_name')) d.exec("ALTER TABLE products ADD COLUMN tally_name TEXT NOT NULL DEFAULT ''");  // Tally's full name (colours folded)
  if (!hasCol(d, 'name_set')) {
    d.exec('ALTER TABLE products ADD COLUMN name_set INTEGER NOT NULL DEFAULT 0');                               // 1 = an admin typed the name
    // made by hand (no Price Book row, not from Tally): the admin's own name stays
    d.exec("UPDATE products SET name_set=1 WHERE bi_id IS NULL AND COALESCE(tally_key,'')='' AND needs_review=0");
  }
  return true;
}

// Rebuild every built name (name_set = 0) and make the names unique. Returns how many changed.
export function refreshNames(d) {
  if (!nameColumns(d)) return 0;
  const rows = d.prepare('SELECT id, name, short_name, tally_name, tally_key, section, category, item_code, active, name_set, bi_id FROM products').all();
  // typed by an admin, or made by hand (no Price Book row, nothing from Tally): left exactly as it is
  const fixed = (r) => r.name_set || (r.bi_id == null && !r.tally_key && !r.tally_name);
  const built = rows.map((r) => {
    if (fixed(r)) return r;
    // a Price Book row without a Tally match keeps Tally's lower-case key as the full name
    const tn = r.tally_name || (r.tally_key && leadCode(r.tally_key) ? r.tally_key : '');
    const n = cleanName({ ...r, tally_name: tn, short_name: r.short_name || r.name });
    return { ...r, built: n || r.name };
  });
  const names = distinct(built.map((r) => ({ id: r.id, fixed: !!fixed(r), name: fixed(r) ? r.name : r.built, short_name: r.short_name || '', item_code: r.item_code, active: r.active })));
  const set = d.prepare("UPDATE products SET name=? WHERE id=? AND name_set=0");
  let n = 0;
  d.transaction(() => { for (const r of built) { if (fixed(r)) continue; const v = names.get(r.id); if (v && v !== r.name) { set.run(v, r.id); n++; } } })();
  return n;
}

export function tidyProducts(d, dedupe) {
  if (!nameColumns(d)) return { coded: 0, merged: 0, renamed: 0 };
  d.exec("UPDATE products SET short_name=name WHERE bi_id IS NOT NULL AND short_name=''");
  d.exec("UPDATE products SET tally_name=name WHERE bi_id IS NULL AND COALESCE(tally_key,'')<>'' AND tally_name='' AND name_set=0");
  const copies = d.prepare("SELECT id, name, tally_name FROM products WHERE bi_id IS NULL AND trim(item_code)='' AND COALESCE(tally_key,'')<>'' AND name_set=0").all();
  const byCode = new Map();
  for (const c of copies) { const k = leadCode(c.tally_name || c.name); if (k) byCode.set(k, [...(byCode.get(k) || []), c]); }
  // all Tally rows of a code (also the ones already coded) give the shared name
  const sameCode = d.prepare("SELECT tally_name FROM products WHERE lower(trim(item_code))=lower(?) AND tally_name<>''");
  let coded = 0;
  d.transaction(() => {
    for (const [code, list] of byCode) {
      const shared = commonName([...list.map((c) => c.tally_name || c.name), ...sameCode.all(code).map((r) => r.tally_name)]);
      for (const c of list) { d.prepare('UPDATE products SET item_code=?, tally_name=? WHERE id=?').run(code, shared, c.id); coded++; }
      // the product that already has this code takes the shared Tally name when it has none
      d.prepare("UPDATE products SET tally_name=? WHERE lower(trim(item_code))=lower(?) AND tally_name=''").run(shared, code);
    }
  })();
  const merged = coded && dedupe ? (dedupe(d, { who: 'product tidy' }).merged || 0) : 0;
  return { coded, merged, renamed: refreshNames(d) };
}
