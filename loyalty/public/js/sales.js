// My warranties (a shop): every unit it sold, with filters (Active, Expiring in
// 30 days, Expired, Claimed), product / SKU / mobile search, a date range, and
// two views: Detailed (one row a unit) and Summary (one row a product).
import { $, me, bar, api, esc, icon, showError, tapProduct } from './app.js';
import { dmy } from './sale.js';

const { user } = await me().catch(() => ({ user: null }));
bar(user);
const app = $('#app');
const qs = new URLSearchParams(location.search);
const STATUS = { active: ['ok', 'Active'], expiring: ['warn', 'Expiring'], expired: ['bad', 'Expired'], claimed: ['ghost', 'Claimed'], none: ['ghost', 'Points only'] };
const FILTERS = [['', 'All'], ['active', 'Active'], ['expiring', 'Expiring in 30 days'], ['expired', 'Expired'], ['claimed', 'Claimed']];
let view = 'detail';
try { view = localStorage.getItem('loy.salesView') || 'detail'; } catch { /* private mode */ }
const st = { status: qs.get('status') || '', q: qs.get('q') || '', from: qs.get('from') || '', to: qs.get('to') || '' };

if (!(['retailer', 'partner'].includes(user?.role) && user.status === 'approved')) {
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>My warranties</h1><p>For %BRAND% shops.</p></div><a class="btn" href="/login?next=/sales">Sign in</a></div>`;
} else {
  app.innerHTML = `<div class="wrap wide-ok"><div class="mode-head row"><div class="grow"><h1>My warranties</h1><p>Every unit you sold<span class="hi">मेरी बेची गई यूनिट</span></p></div>
      <div class="seg" id="view"><button type="button" data-v="detail">Detailed</button><button type="button" data-v="summary">Summary</button></div></div>
    <div class="chips-row" id="chips"></div>
    <div class="filters"><label class="search">${icon('search')}<input id="q" type="search" placeholder="Product, SKU or mobile" value="${esc(st.q)}" enterkeyhint="search"></label>
      <div class="grid2"><label><span class="f">From</span><input id="from" type="date" value="${esc(st.from)}"></label><label><span class="f">To</span><input id="to" type="date" value="${esc(st.to)}"></label></div></div>
    <div id="out"><p class="muted center">Loading…</p></div>
    <a class="btn withic" href="/scan?mode=sell" style="margin-top:16px">${icon('scan')}<span>Record a sale</span></a></div>`;
  $('#view').addEventListener('click', (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) { view = v; try { localStorage.setItem('loy.salesView', v); } catch { /* */ } load(); } });
  let t; $('#q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { st.q = $('#q').value.trim(); load(); }, 300); });
  for (const k of ['from', 'to']) $(`#${k}`).addEventListener('change', () => { st[k] = $(`#${k}`).value; load(); });
  load();
}

async function load() {
  app.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
  const p = new URLSearchParams({ view, ...Object.fromEntries(Object.entries(st).filter(([, v]) => v)) });
  history.replaceState(null, '', `/sales?${new URLSearchParams(Object.fromEntries(Object.entries(st).filter(([, v]) => v)))}`);
  let r;
  try { r = await api(`/api/my/warranties?${p}`); } catch (e) { showError($('#out'), e); return; }
  const c = r.counts || {};
  const n = { '': Object.values(c).reduce((a, b) => a + b, 0), active: (c.active || 0) + (c.expiring || 0), expiring: c.expiring || 0, expired: c.expired || 0, claimed: c.claimed || 0 };
  $('#chips').innerHTML = FILTERS.map(([k, label]) => `<button type="button" class="fchip ${k ? STATUS[k][0] : ''} ${st.status === k ? 'on' : ''}" data-s="${k}">${label} <b>${n[k]}</b></button>`).join('');
  $('#chips').querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', () => { st.status = b.dataset.s; load(); }));
  if (!r.rows.length) { $('#out').innerHTML = '<p class="note center">Nothing here yet. Sales you record show up here.</p>'; return; }
  $('#out').innerHTML = view === 'summary'
    ? `<div class="card flat"><table class="sum"><thead><tr><th>Product</th><th>Sold</th><th>Active</th><th>Expiring</th><th>Expired</th><th>Claimed</th></tr></thead><tbody>
        ${r.rows.map((x) => `<tr><td><b ${x.item_code ? tapProduct({ itemCode: x.item_code, name: x.name }) : ''}>${esc(x.name)}</b>${x.item_code ? `<span class="small muted mono">${esc(x.item_code)}</span>` : ''}</td><td>${x.units}</td><td class="ok">${x.active || ''}</td><td class="warn">${x.expiring || ''}</td><td class="bad">${x.expired || ''}</td><td>${x.claimed || ''}</td></tr>`).join('')}</tbody></table></div>`
    : r.rows.map((w) => { const [cl, t] = STATUS[w.status] || ['ghost', w.status]; return `<a class="unit-row ${w.status}" href="/check?code=${encodeURIComponent(w.code)}">
        <span class="grow"><b class="tap-name" data-unit="${esc(w.code)}" data-name="${esc(w.product?.name || '')}">${esc(w.product?.name || w.code)}</b><span class="small muted">Sold ${dmy(w.soldOn)} · <span class="mono">${esc(w.phone || '')}</span>${w.customerName ? ` · ${esc(w.customerName)}` : ''}</span>
        <span class="small muted">${w.months ? `Till ${dmy(w.endsOn)}${w.inWarranty ? ` · ${esc(w.remaining || '')}` : ''}` : 'Points only'}${w.replaces ? ' · replacement' : ''}</span></span>
        <span class="chip ${cl}">${t}</span></a>`; }).join('');
}
