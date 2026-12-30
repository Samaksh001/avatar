export function productRowsOf(db, firms) {
  const read = db.prepare('SELECT * FROM product_intelligence WHERE item_key >= ? AND item_key < ? ORDER BY id');
  const out = [];
  for (const f of new Set((firms || []).map((x) => String(x).toLowerCase().trim()))) {
    for (const r of read.all(`${f}::`, `${f}:;`)) out.push(r); 
  }
  return out;
}
