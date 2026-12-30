import { $, me, bar, api, esc, icon, showError, toast, once, tapProduct } from './app.js';
import { dmy } from './sale.js';

const { user } = await me().catch(() => ({ user: null }));
bar(user);
const app = $('#app');
const n = (x) => Number(x || 0).toLocaleString('en-IN');
const pcs = (x) => `${n(x)} ${Number(x) === 1 ? 'piece' : 'pieces'}`;
const coverWord = (c) => (c.kind === 'guarantee' ? `${c.guarantee / 12 >= 1 && c.guarantee % 12 === 0 ? `${c.guarantee / 12} yr` : `${c.guarantee} mo`} guarantee`
  : c.kind === 'warranty' ? `${c.warranty % 12 === 0 ? `${c.warranty / 12} yr` : `${c.warranty} mo`} warranty` : `${c.months} mo cover`);

if (!(['retailer', 'partner'].includes(user?.role) && user.status === 'approved')) {
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Replacements for pickup</h1><p>For %BRAND% shops.</p></div><a class="btn" href="/login?next=/replacements">Sign in</a></div>`;
} else {
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Replacements for pickup</h1>
      <p>Faulty pieces you replaced for customers. %FIRM% collects them and gives you a credit note.<span class="hi">ग्राहक के बदले गए खराब प्रोडक्ट। %FIRM% इन्हें ले जाकर क्रेडिट नोट देगा।</span></p></div>
    <div id="wait"><p class="muted center">Loading…</p></div>
    <a class="btn withic" href="/scan?mode=given" style="margin-top:14px">${icon('scan')}<span>Scan the new pieces you give <span class="hi">दी गई नई यूनिट स्कैन करें</span></span></a>
    <p class="small muted center" style="margin:6px 0 0">No points for a replacement. Each scan adds the faulty piece here for pickup.</p>
    <h2 class="more-h">New pieces have no QR? Pick the products <span class="hi">बिना QR · प्रोडक्ट चुनें</span></h2>
    <p class="small muted" style="margin:-4px 0 10px">Only the date written on the faulty pieces. A faulty piece with a QR? Use <a href="/check">Warranty check</a> and tap Replace: it comes here by itself.</p>
    <label class="search">${icon('search')}<input id="q" type="search" placeholder="Bulb, batten, floodlight, SKU" enterkeyhint="search" autocomplete="off"></label>
    <ul class="list pl-list card flat" id="pl"><li class="pl-row muted">Loading…</li></ul>
    <div class="pl-bar" id="pb" hidden><div class="grow"><b id="pbt"></b><span class="small" id="pbs"></span></div>
      <button type="button" class="btn small ghost" id="pclr">Clear</button><button type="button" class="btn small" id="pgo">Next</button></div>
    <div id="done"></div></div>`;
  start();
}

async function start() {
  const pick = new Map(); // productId -> qty
  let products = [];
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase();
    const list = (q ? products.filter((p) => `${p.name} ${p.family} ${p.itemCode}`.toLowerCase().includes(q)) : products).slice(0, 80);
    const step = (p) => { const k = pick.get(p.id) || 0;
      return k ? `<span class="pl-step" role="group" aria-label="How many ${esc(p.name)}"><button type="button" data-dec="${p.id}" aria-label="One less">−</button><b>${k}</b><button type="button" data-inc="${p.id}" aria-label="One more">+</button></span>`
        : `<button type="button" class="pl-add" data-inc="${p.id}" aria-label="Add ${esc(p.name)}">+ Add</button>`; };
    $('#pl').innerHTML = list.length ? list.map((p) => `<li class="pl-row"><span class="pl-t" ${tapProduct(p)}><b>${esc(p.name)}</b><span class="small muted">${esc([p.family, p.itemCode, coverWord(p.cover)].filter(Boolean).join(' · '))}</span></span><span class="pl-r">${step(p)}</span></li>`).join('')
      : `<li class="pl-row muted">${q ? 'No product matches. Try fewer letters.' : 'No products with guarantee or warranty yet.'}</li>`;
    const units = [...pick.values()].reduce((a, b) => a + b, 0);
    $('#pb').hidden = !units;
    $('#pbt').textContent = pcs(units);
    $('#pbs').textContent = ` · ${pick.size} ${pick.size === 1 ? 'product' : 'products'}`;
  };
  $('#pl').addEventListener('click', (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    if (inc) { const id = +inc.dataset.inc; pick.set(id, Math.min(500, (pick.get(id) || 0) + 1)); }
    else if (dec) { const id = +dec.dataset.dec; const k = (pick.get(id) || 0) - 1; if (k > 0) pick.set(id, k); else pick.delete(id); }
    else return;
    draw();
  });
  let t; $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(draw, 150); });
  $('#pclr').onclick = () => { pick.clear(); draw(); };
  $('#pgo').onclick = () => confirmLot(pick, products, async () => { pick.clear(); draw(); await loadWaiting(); });
  try { products = (await api('/api/my/replacements/products')).products || []; draw(); }
  catch (e) { showError($('#pl'), e); }
  await loadWaiting();
}

// The lot: one date written on the pieces (or none), then save.
function confirmLot(pick, products, after) {
  const rows = [...pick.entries()].map(([id, qty]) => ({ p: products.find((x) => x.id === id), qty })).filter((r) => r.p);
  const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const box = document.createElement('div');
  box.className = 'sheet-wrap';
  box.innerHTML = `<div class="card" role="dialog" aria-modal="true" aria-labelledby="lotH" style="position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:30;max-width:520px;margin:0 auto;box-shadow:0 12px 40px rgba(0,0,0,.25)">
    <h2 id="lotH" style="margin:0 0 6px">Save ${pcs(rows.reduce((a, r) => a + r.qty, 0))}?</h2>
    ${rows.map((r) => `<div class="kv"><span>${esc(r.p.name)}</span><b>× ${n(r.qty)}</b></div>`).join('')}
    <label class="f" for="wd" style="margin-top:10px">Date written on the pieces <span class="hi">प्रोडक्ट पर लिखी तारीख</span></label>
    <input id="wd" type="date" max="${today}">
    <p class="small muted" style="margin:4px 0 0">Leave it empty if there is no date. %FIRM% checks the guarantee from this date.</p>
    <label class="f" style="display:flex;gap:10px;align-items:center;margin-top:12px;min-height:44px"><input id="oth" type="checkbox" style="width:22px;height:22px;flex:none;margin:0"><span>I gave another brand, %FIRM% was out of stock <span class="hi">दूसरी कंपनी का दिया</span></span></label>
    <div id="othb" hidden><input id="obn" maxlength="60" autocomplete="off" aria-label="Which brand did you give" placeholder="Which brand did you give?"></div>
    <div id="lerr"></div>
    <div class="grid2" style="margin-top:12px"><button type="button" class="btn ghost" id="lno">Back</button><button type="button" class="btn" id="lok">Save <span class="hi">सेव करें</span></button></div></div>`;
  const shade = document.createElement('div');
  shade.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.35);z-index:29';
  const close = () => { box.remove(); shade.remove(); };
  shade.onclick = close;
  document.body.append(shade, box);
  $('#oth', box).onchange = (e) => { $('#othb', box).hidden = !e.target.checked; if (e.target.checked) $('#obn', box).focus(); };
  $('#lno', box).onclick = close;
  $('#lok', box).onclick = once($('#lok', box), async () => {
    try {
      const r = await api('/api/my/replacements', { items: rows.map((x) => ({ productId: x.p.id, qty: x.qty })), writtenOn: $('#wd', box).value || '', ...($('#oth', box).checked ? { otherBrand: $('#obn', box).value } : {}) });
      close(); toast(`Saved ${pcs(r.units)} for %FIRM% pickup`); await after();
    } catch (e) { showError($('#lerr', box), e); }
  });
  $('#wd', box).focus();
}

async function loadWaiting() {
  const box = $('#wait');
  let r;
  try { r = await api('/api/my/replacements'); } catch (e) { showError(box, e); return; }
  const line = (l) => `<li class="pl-row"><span class="pl-t"><b>${esc(l.product.name)} × ${n(l.qty)}</b>
      <span class="small muted">${l.otherBrand ? `You gave ${esc(l.otherBrand)} (another brand) · ` : ''}${l.how === 'qr' ? (l.newCode ? `By QR · new unit <span class="mono">${esc(l.newCode)}</span>` : `By QR <span class="mono">${esc(l.oldCode || '')}</span>`) : `${l.newCode ? `New piece <span class="mono">${esc(l.newCode)}</span> · ` : ''}${l.writtenOn ? `Date on it: ${dmy(l.writtenOn)}` : 'No date on it'}`} · added ${dmy(String(l.at).slice(0, 10))}</span></span>
      <span class="pl-r">${l.inCover === false ? '<span class="chip warn">Past guarantee</span>' : ''}${l.how === 'hand' ? `<button type="button" class="pl-add" data-rm="${l.id}" aria-label="Remove ${esc(l.product.name)}">Remove</button>` : ''}</span></li>`;
  box.innerHTML = `<div class="card tint">
      <div class="row"><div class="grow"><b>Waiting for %FIRM% pickup</b><div class="small muted hi">इंतज़ार में</div></div><span class="money-sm">${pcs(r.units)}</span></div>
      ${r.summary.length ? `<p style="margin:8px 0 0">${r.summary.map((s) => `<b>${n(s.qty)}</b> ${esc(s.name)}`).join(', ')}</p>` : '<p class="small muted" style="margin:8px 0 0">Nothing waiting. When you replace a faulty piece for a customer, add it below.</p>'}</div>
    ${r.waiting.length ? `<details class="fold"><summary>Each entry (${r.waiting.length})</summary><ul class="list pl-list card flat">${r.waiting.map(line).join('')}</ul></details>` : ''}`;
  box.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', once(b, async () => {
    try { await api(`/api/my/replacements/${b.dataset.rm}/remove`, {}); toast('Removed'); await loadWaiting(); } catch (e) { showError(box, e); }
  })));
  // Past pickups, one row a credit note.
  const lots = new Map();
  for (const l of r.collected) { const k = `${l.cn}|${String(l.collectedAt).slice(0, 10)}`; const x = lots.get(k) || { cn: l.cn, on: String(l.collectedAt).slice(0, 10), units: 0 }; x.units += l.qty; lots.set(k, x); }
  $('#done').innerHTML = lots.size ? `<h2 class="more-h">Collected by %FIRM% <span class="hi">%FIRM% ले गया</span></h2><ul class="list card flat">${[...lots.values()].map((x) => `<li class="row"><div class="grow"><b>CN ${esc(x.cn || '')}</b><div class="small muted">${dmy(x.on)}</div></div><span>${pcs(x.units)}</span></li>`).join('')}</ul>` : '';
}
