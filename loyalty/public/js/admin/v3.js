// Admin v3 pages: overview, approvals, label jobs, the code / product / batch /
// shop pages (everything links to everything), gifts, help desk inbox, scans,
// what we learn and dispatch scan. admin.js hands in its helpers as ctx.
import { $, $$, api, esc, rupees, dateText, toast, showError, roleName, shrink } from '../app.js';
import { normalize } from '../codeText.js';
import { ic } from './icons.js';
import { dataTable } from './table.js';
import { confirmDialog, dialog } from './member.js';
import { columns, pairs, legend, wireTips, C as CC } from '../charts.js';

const N = (n) => Number(n || 0).toLocaleString('en-IN');
export const RESULT_LABEL = {
  earned: 'Earned', held: 'Held', already: 'Already scanned', needs_approval: 'Before approval', genuine: 'Genuine check',
  warranty_ready: 'Warranty ready', warranty_mine: 'Own warranty', warranty_other: 'Warranty (other)', dispatched: 'Dispatched',
  unknown: 'Unknown code', bad_code: 'Not a code', claim_mode: 'Claim mode', blocked: 'Blocked',
  sale_ready: 'Ready to sell', sold: 'Already sold', sale: 'Sale recorded', replacement: 'Replacement',
};
const RES_CHIP = { sale: 'ok', sale_ready: 'ok', replacement: 'wire', sold: 'ghost', earned: 'ok', genuine: 'ok', warranty_ready: 'ok', warranty_mine: 'ok', dispatched: 'wire', held: 'warn', needs_approval: 'warn', warranty_other: 'warn', already: 'ghost', claim_mode: 'ghost', bad_code: 'bad', unknown: 'bad', blocked: 'bad' };
const resChip = (r) => `<span class="chip ${RES_CHIP[r] || 'ghost'}">${esc(RESULT_LABEL[r] || r)}</span>`;
const at = (t) => {
  if (!t) return '—';
  const d = new Date(String(t).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? '' : 'Z'));
  return Number.isNaN(+d) ? esc(t) : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
};
const L = (hash, html) => `<a class="lnk" href="#${hash}">${html}</a>`;
const mem = (id, name) => (id ? L(`member/${id}`, esc(name || 'Member')) : `<span class="muted">${esc(name || 'Guest')}</span>`);
const codeL = (c) => (c ? L(`code/${encodeURIComponent(c)}`, `<span class="mono">${esc(c)}</span>`) : '');
const prodL = (id, name) => (id ? L(`product/${id}`, esc(name || `Product ${id}`)) : esc(name || ''));
const batchL = (id, txt) => (id ? L(`batch/${id}`, txt ?? `Batch ${id}`) : '');
const shopL = (key, name) => (key ? L(`shop/${encodeURIComponent(key)}`, esc(name)) : esc(name || ''));
const placeOf = (r) => esc([r.town, r.district, r.pin].filter(Boolean).join(' · ')) || '<span class="muted">—</span>';
const kpi = (label, val, sub = '') => `<div class="kpi"><span>${label}</span><b>${val}</b><em>${sub}</em></div>`;
const ptsChips = (p, cover) => `<span class="pk-pts">${p?.retailer || p?.electrician ? `<span class="chip ok">Shop ₹${N(p.retailer)}</span><span class="chip wire">Elec ₹${N(p.electrician)}</span>` : '<span class="chip warn">No points</span>'}${cover ? coverChips(cover) : ''}</span>`;
// A product's cover: a guarantee (piece-to-piece replacement) and/or a warranty (repair). 24 -> "2 yr", 18 -> "18 mo".
const monthsText = (m) => { const n = Math.max(0, Math.round(Number(m) || 0)); return n && n % 12 === 0 ? `${n / 12} yr` : `${n} mo`; };
function coverChips(c) {
  const g = Number(c?.guarantee) || 0, w = Number(c?.warranty) || 0;
  if (!g && !w) return '<span class="chip ghost" title="No guarantee and no warranty: points only">No cover</span>';
  return (g ? `<span class="chip cv-g" title="Piece-to-piece replacement">${monthsText(g)} guarantee</span>` : '') + (w ? `<span class="chip cv-w" title="Repair">${monthsText(w)} warranty</span>` : '');
}
// After a save, when the fresh search row cannot be had: the product's own values, else its group's.
function withOwn(p, b) {
  const num = (v) => (v === '' || v == null ? null : Number(v));
  const own = { retailer: num(b.retailerPts), electrician: num(b.electricianPts), guarantee: num(b.guaranteeMonths), warranty: num(b.warrantyMonths) };
  const eff = (k) => own[k] ?? (Number(p?.inherit?.[k]) || 0);
  const guarantee = eff('guarantee'), warranty = eff('warranty');
  return { ...p, own, points: { retailer: eff('retailer'), electrician: eff('electrician') },
    cover: { guarantee, warranty, months: Math.max(guarantee, warranty), kind: guarantee && warranty ? 'both' : guarantee ? 'guarantee' : warranty ? 'warranty' : 'none' } };
}
// The four boxes of the label-job editor: [what is posted, the label, the key in own / inherit].
const COVER_FIELDS = [['retailerPts', 'Shop ₹ a code', 'retailer'], ['electricianPts', 'Electrician ₹ a code', 'electrician'], ['guaranteeMonths', 'Guarantee (months)', 'guarantee'], ['warrantyMonths', 'Warranty (months)', 'warranty']];

const hourText = (x) => { const n = ((Number(x) % 24) + 24) % 24; return `${n % 12 || 12} ${n < 12 ? 'am' : 'pm'}`; };
const hourOpt = (n) => (n % 24 === 0 ? '12 am (midnight)' : n === 12 ? '12 pm (noon)' : hourText(n));
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // the week from Monday; 0 = Sunday, as the server counts
// The list sends days as names ("Sun, Sat"), the form posts "0,6": this reads either.
const daysCsv = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => (/^\d$/.test(x) ? Number(x) : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(x))).filter((n) => n >= 0 && n <= 6).join(',');
const istDay = (plus = 0) => new Date(Date.now() + 5.5 * 3600e3 + plus * 864e5).toISOString().slice(0, 10);
const dayMonth = (s) => (s ? new Date(`${s}T00:00:00Z`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '');
const boostGives = (b) => (b.kind === 'flat' ? `+₹${N(b.value)} a unit` : `+${N(b.value)}%${Number(b.value) === 100 ? ' (double)' : ''}`);
const BOOST_STATE = { on: ['ok', 'On'], later: ['wire', 'Starts later'], ended: ['ghost', 'Ended'], off: ['ghost', 'Switched off'], spent: ['warn', 'Budget used up'] };
const BOOST_FOR = { '': 'Shops and electricians', retailer: 'Shops', electrician: 'Electricians' };
function boostWhen(b) {
  const d = b.starts_on === b.ends_on ? dayMonth(b.starts_on) : `${dayMonth(b.starts_on)} – ${dayMonth(b.ends_on)}`;
  const hrs = b.from_hour != null && b.to_hour != null ? `${hourText(b.from_hour)}–${hourText(b.to_hour)}` : 'all day';
  const on = daysCsv(b.days).split(',').filter(Boolean);
  return { d, hrs, days: on.length && on.length < 7 ? DAY_ORDER.filter((n) => on.includes(String(n))).map((n) => DAY_SHORT[n]).join(', ') : 'every day' };
}
// Ready-made boosts: one click fills the form.
const BOOST_STARTERS = {
  happy: ['clock', 'Happy hour', '+50% today, 6 pm–9 pm', () => ({ name: 'Happy hour', kind: 'pct', value: 50, starts_on: istDay(), ends_on: istDay(), from_hour: 18, to_hour: 21, budget: 0, active: 1 })],
  town: ['map-pin', 'Town bonus', '+₹5 a unit in one town, 7 days', () => ({ name: 'Town bonus', kind: 'flat', value: 5, place: '', starts_on: istDay(), ends_on: istDay(6), budget: 0, active: 1 })],
  weekend: ['calendar', 'Weekend', '+20% on Saturdays and Sundays, 30 days', () => ({ name: 'Weekend bonus', kind: 'pct', value: 20, days: '6,0', starts_on: istDay(), ends_on: istDay(29), budget: 0, active: 1 })],
};
function boostForm(b, groups, places) {
  const sel = (v, x) => (String(v ?? '') === String(x) ? 'selected' : '');
  const scope = b.product_id != null ? 'product' : b.group_id != null ? 'group' : 'all';
  const some = b.from_hour != null && b.to_hour != null;
  const fromH = some ? Number(b.from_hour) : 18, toH = some ? (Number(b.to_hour) === 0 ? 24 : Number(b.to_hour)) : 21;
  const days = daysCsv(b.days).split(',').filter(Boolean);
  const hours = (from) => (from ? [...Array(24).keys()] : [...Array(24).keys()].map((n) => n + 1));
  return `<div class="bst-form">
    <label class="f" for="bst-name">Name</label><input id="bst-name" data-b="name" maxlength="60" value="${esc(b.name || '')}" placeholder="e.g. Happy hour or Nagpur week">
    <div class="bst-two"><div><label class="f" for="bst-kind">What it gives</label><select id="bst-kind" data-b="kind"><option value="pct" ${sel(b.kind, 'pct')}>% more of the scan's points</option><option value="flat" ${sel(b.kind, 'flat')}>₹ more a unit</option></select></div>
      <div><label class="f" for="bst-value" data-vl>How much</label><input id="bst-value" data-b="value" type="number" min="1" step="1" inputmode="numeric" value="${esc(b.value ?? '')}"></div></div>
    <p class="small muted bst-hint" data-vhint></p>
    <div class="bst-two"><div><label class="f" for="bst-roles">For</label><select id="bst-roles" data-b="roles"><option value="" ${sel(b.roles, '')}>Shops and electricians</option><option value="retailer" ${sel(b.roles, 'retailer')}>Shops</option><option value="electrician" ${sel(b.roles, 'electrician')}>Electricians</option></select></div>
      <div><label class="f" for="bst-place">Where (a town or district)</label><input id="bst-place" data-b="place" list="bst-places" maxlength="60" value="${esc(b.place || '')}" placeholder="Everywhere"><datalist id="bst-places">${places.map((p) => `<option value="${esc(p)}">`).join('')}</datalist></div></div>
    <label class="f" for="bst-member">One shop or electrician (optional)</label>
    <div class="ta bst-pick"><input id="bst-member" data-b="member" autocomplete="off" placeholder="Search name, shop, town or mobile" value="${esc(b.user_id != null ? b.member_name || `Member ${b.user_id}` : '')}" data-id="${b.user_id ?? ''}" class="${b.user_id != null ? 'picked' : ''}"><div class="ta-list" hidden></div></div>
    <label class="f" for="bst-scope">Products</label><select id="bst-scope" data-b="scope"><option value="all" ${sel(scope, 'all')}>Every product that pays points</option><option value="group" ${sel(scope, 'group')}>A group or sub-group</option><option value="product" ${sel(scope, 'product')}>One product</option></select>
    <div data-when="group" hidden><select data-b="groupId" aria-label="Group" style="margin-top:8px"><option value="">Pick the group</option>${groups.map((g) => `<option value="${g.id}" ${sel(b.group_id, g.id)}>${esc(g.parent ? `${g.parent} › ${g.name}` : g.name)}</option>`).join('')}</select></div>
    <div data-when="product" hidden><div class="ta bst-pick" style="margin-top:8px"><input data-b="product" aria-label="Product" autocomplete="off" placeholder="Search product: name, item code or family" value="${esc(b.product_id != null ? b.product_name || `Product ${b.product_id}` : '')}" data-id="${b.product_id ?? ''}" class="${b.product_id != null ? 'picked' : ''}"><div class="ta-list" hidden></div></div></div>
    <div class="bst-two"><div><label class="f" for="bst-from">From</label><input id="bst-from" data-b="startsOn" type="date" value="${esc(b.starts_on || istDay())}"></div><div><label class="f" for="bst-to">To (last day)</label><input id="bst-to" data-b="endsOn" type="date" value="${esc(b.ends_on || istDay(6))}"></div></div>
    <label class="f" for="bst-hours">Hours (India time)</label><select id="bst-hours" data-b="hours"><option value="" ${some ? '' : 'selected'}>All day</option><option value="some" ${some ? 'selected' : ''}>Only some hours, like a happy hour</option></select>
    <div class="bst-two" data-hrs hidden><div><label class="f" for="bst-fh">From</label><select id="bst-fh" data-b="fromHour">${hours(true).map((n) => `<option value="${n}" ${n === fromH ? 'selected' : ''}>${hourOpt(n)}</option>`).join('')}</select></div>
      <div><label class="f" for="bst-th">Until</label><select id="bst-th" data-b="toHour">${hours(false).map((n) => `<option value="${n}" ${n === toH ? 'selected' : ''}>${hourOpt(n)}</option>`).join('')}</select></div></div>
    <label class="f">Days of the week</label><div class="bst-days">${DAY_ORDER.map((n) => `<label class="check"><input type="checkbox" data-day="${n}" ${days.includes(String(n)) ? 'checked' : ''}> ${DAY_SHORT[n]}</label>`).join('')}</div>
    <p class="small muted bst-hint">None ticked = every day.</p>
    <label class="f" for="bst-budget">Budget (₹)</label><input id="bst-budget" data-b="budget" type="number" min="0" step="1" inputmode="numeric" value="${esc(b.budget ?? 0)}">
    <p class="small muted bst-hint">0 = no limit. Once the boost has paid this much, it stops.</p>
    <label class="check"><input type="checkbox" data-b="active" ${b.active === 0 || b.active === false ? '' : 'checked'}> <span>On: members earn it on the days and hours above</span></label></div>`;
}
// A search box with a pick list (one member, one product): the picked id sits on the input.
function searchPick(inp, url, label) {
  const box = inp.nextElementSibling; let t, seq = 0;
  const pick = (b) => { inp.value = b.dataset.label; inp.dataset.id = b.dataset.id; inp.classList.add('picked'); box.hidden = true; };
  const paint = (rows) => {
    box.innerHTML = rows.length ? rows.map((x, i) => { const l = label(x); return `<button type="button" data-id="${esc(x.id)}" data-label="${esc(l.name)}" class="${i ? '' : 'hi'}"><b>${esc(l.name)}</b> <span class="small muted">${esc(l.sub)}</span></button>`; }).join('') : '<p class="small muted" style="padding:8px">Nothing matches.</p>';
    box.hidden = false;
  };
  inp.addEventListener('input', () => {
    inp.dataset.id = ''; inp.classList.remove('picked'); clearTimeout(t);
    const q = inp.value.trim(); if (q.length < 2) { box.hidden = true; return; }
    t = setTimeout(async () => {
      const my = ++seq;
      try { const r = await api(url(q)); if (my === seq && inp.value.trim() === q) paint(r.rows || []); }
      catch (e) { box.innerHTML = `<p class="small bad" style="padding:8px">${esc(e.message)}</p>`; box.hidden = false; }
    }, 200);
  });
  box.addEventListener('mousedown', (e) => e.preventDefault()); // the input keeps focus while picking
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) pick(b); });
  inp.addEventListener('keydown', (e) => {
    const opts = $$('button[data-id]', box); if (box.hidden || !opts.length) return;
    const i = opts.findIndex((x) => x.classList.contains('hi'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; opts.forEach((x, k) => x.classList.toggle('hi', k === j)); opts[j].scrollIntoView({ block: 'nearest' }); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(opts[Math.max(0, i)]); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.hidden = true; } // not the whole dialog
  });
  inp.addEventListener('blur', () => setTimeout(() => { box.hidden = true; }, 150));
}
const kv = (k, v) => `<div class="kv"><span>${k}</span><b>${v || '<span class="muted">—</span>'}</b></div>`;
const roleChip = (r) => `<span class="chip ${r === 'electrician' ? 'wire' : 'ghost'}">${esc(roleName(r))}</span>`;
const hashArgs = () => new URLSearchParams(location.hash.split('?')[1] || '');
const linkFilters = () => { const f = {}; for (const [k, v] of hashArgs()) if (k.startsWith('f.')) f[k.slice(2)] = v; return f; };

function overviewCharts(a) {
  const days = (a.days || []).map((d) => ({ label: `${d.day.slice(8)}/${d.day.slice(5, 7)}`, value: d.total, tip: `${d.day}: ${N(d.total)} scans (${N(d.retailer)} retailer, ${N(d.electrician)} electrician, ${N(d.customer)} customer)` }));
  const months = a.months || [];
  const pa = { key: 'printed', name: 'Printed', color: CC.soft }, pb = { key: 'scanned', name: 'Scanned', color: CC.main };
  return `<div class="ov-charts">${days.length ? `<div class="card"><h3>Scans per day, last 30 days</h3>${columns(days, { height: 190, empty: 'No scans in 30 days' })}</div>` : ''}
    ${months.length ? `<div class="card"><h3>Codes printed and scanned, by month</h3>${legend([pa, pb])}${pairs(months, { a: pa, b: pb, height: 190 })}</div>` : ''}</div>`;
}
function weekBars(weeks) {
  const W = 640, H = 110, T = 16, max = Math.max(1, ...weeks.map((w) => w.n)), bw = W / weeks.length;
  return `<svg class="wk" viewBox="0 0 ${W} ${H + T + 18}" role="img" aria-label="Scans per week, last ${weeks.length} weeks">${weeks.map((w, i) => {
    const hh = Math.round((w.n / max) * H), x = i * bw;
    return `<rect x="${x + 6}" y="${T + H - Math.max(hh, 1)}" width="${bw - 12}" height="${Math.max(hh, 1)}" rx="3" fill="var(--accent)" fill-opacity="${i === weeks.length - 1 ? 1 : 0.5}"><title>Week to ${w.to}: ${w.n} scans</title></rect>`
      + `<text x="${x + bw / 2}" y="${T + H - hh - 4}" text-anchor="middle" font-size="11" fill="var(--text)">${w.n || ''}</text>`
      + `<text x="${x + bw / 2}" y="${T + H + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${w.to.slice(8)}/${w.to.slice(5, 7)}</text>`;
  }).join('')}</svg>`;
}

export function v3Pages(ctx) {
  const { h, table, dotMap, refreshCounts, isAdmin, crumb, route, side } = ctx;
  const isOwner = ctx.isOwner || isAdmin;

  // ---------- one code, its whole life ----------
  async function codePage(main, arg) {
    let c;
    try { c = await api(`/api/admin/code/${encodeURIComponent(arg || '')}`); } catch (e) {
      if (e.status === 404) { main.innerHTML = h(`Code ${esc(arg)}`, '', '', crumb(`Code ${arg}`)) + `<div class="card empty">${esc(e.message)}</div>`; return; }
      throw e;
    }
    const w = c.warranty, dsp = c.dispatch;
    main.innerHTML = h(`Code <span class="mono">${esc(c.code)}</span>`, c.known ? `${prodL(c.product.id, c.product.name)}${c.product.itemCode ? ` · ${esc(c.product.itemCode)}` : ''}${c.batch?.id ? ` · ${batchL(c.batch.id)}` : ''}` : '<span class="chip bad">Not our code</span> Someone scanned a code we never printed.', '', crumb(`Code ${c.code}`)) +
      `<section class="kpis">${kpi('Scans', N(c.scans.length), c.scans.length ? `last ${at(c.scans[c.scans.length - 1].at)}` : 'never scanned')}${kpi('Points paid on it', N(c.earned), `${c.points.length} ledger rows`)}
        ${kpi('Warranty', w ? 'Registered' : '—', w ? `from ${dateText(w.startedOn)}` : 'not registered')}${kpi('Dispatch', dsp ? 'Sent' : '—', dsp ? esc(dsp.shop) : 'not dispatch-scanned')}</section>
      <div class="grid2" style="align-items:start"><div class="card"><h3>Facts</h3>
        ${c.known ? kv('Product', prodL(c.product.id, c.product.name)) + kv('Item code', esc(c.product.itemCode)) + kv('Family', esc(c.product.category)) : ''}
        ${c.batch?.id ? kv('Batch', `${batchL(c.batch.id)}${c.batch.batchNo ? ` · no. ${esc(c.batch.batchNo)}` : ''}`) + kv('Printed', `${dateText(c.batch.madeAt)}${c.batch.supplier ? ` · ${esc(c.batch.supplier)}` : ''}${c.batch.job ? ` · label job ${c.batch.job}` : ''}`) : ''}
        ${dsp ? kv('Dispatched', `${at(dsp.at)}${dsp.bill ? ` · bill <span class="mono">${esc(dsp.bill)}</span>` : ''}`) + kv('To shop', `${shopL(dsp.shopKey, dsp.shop)}${dsp.town ? ` · ${esc(dsp.town)}` : ''}`) : ''}
        ${w ? kv('Sold by', w.retailerId ? mem(w.retailerId, w.shop) : esc(w.shop || '')) + kv('Customer', `<span class="mono">${esc(w.phone || '')}</span>${w.customer ? ` · ${esc(w.customer)}` : ''}${w.customerId ? ` · ${mem(w.customerId, 'old account')}` : ''}`) + kv('Warranty', w.months ? `${w.months} months, ${dateText(w.startedOn)} to ${dateText(w.endsOn)}${w.status === 'claimed' ? ' · claimed' : ''}` : `none · sold ${dateText(w.startedOn)}`) + (w.replaces ? kv('Replaces', `<a class="mono" href="#code/${esc(w.replaces)}">${esc(w.replaces)}</a>`) : '') + (w.replacedBy ? kv('Replaced by', `<a class="mono" href="#code/${esc(w.replacedBy)}">${esc(w.replacedBy)}</a>`) : '') + (w.remarks ? kv('Remarks', esc(w.remarks)) : '') + kv('Fitted by', w.electricianId ? mem(w.electricianId, w.electrician) : '') : ''}
      </div><div class="card"><h3>Scans</h3>${c.scans.length ? `<ol class="tl">${c.scans.map((s) => `<li><span class="tl-t">${at(s.at)}</span><div>${mem(s.user_id, s.name)} ${s.role && s.role !== 'guest' ? roleChip(s.role) : ''} ${resChip(s.result)}<div class="small muted">${placeOf(s)}${s.lat != null ? ` · located ±${Math.round(s.acc || 0)} m` : ''}</div></div></li>`).join('')}</ol>` : '<p class="muted">Not scanned yet.</p>'}</div></div>` +
      `<h2>Points on this code</h2>${table([
        { t: 'When', f: (p) => at(p.at) }, { t: 'Member', f: (p) => mem(p.user_id, p.name) }, { t: 'Role', f: (p) => roleChip(p.role) },
        { t: 'Part', f: (p) => esc(p.part) }, { t: 'Points', num: 1, f: (p) => `<b class="${p.amount < 0 ? 'neg' : ''}">${N(p.amount)}</b>` },
        { t: 'Status', f: (p) => `<span class="chip ghost">${esc(p.status)}</span>${p.reason ? `<div class="small muted">${esc(p.reason)}</div>` : ''}` },
      ], c.points, 'No points on this code.')}` +
      (c.flags.length ? `<h2>Checks</h2>${table([{ t: 'When', f: (f) => at(f.created_at) }, { t: 'Member', f: (f) => mem(f.user_id, f.name) }, { t: 'Why', f: (f) => esc(f.reason || f.kind || '') }, { t: 'Status', f: (f) => `<span class="chip ${f.status === 'open' ? 'warn' : 'ghost'}">${esc(f.status)}</span>` }], c.flags)}` : '') +
      (c.tickets.length ? `<h2>Help desk</h2>${table([{ t: 'Ticket', f: (t) => L(`complaints?box=${t.status === 'new' ? 'open' : t.status === 'closed' ? 'closed' : 'answered'}&t=${t.id}`, `${t.kind === 'service' ? 'SC' : 'HD'}-${String(t.id).padStart(5, '0')}`) }, { t: 'When', f: (t) => at(t.created_at) }, { t: 'Message', f: (t) => `<div class="clamp">${esc(t.problem)}</div>` }, { t: 'Status', f: (t) => esc(t.status) }], c.tickets)}` : '');
  }

  // ---------- one product ----------
  async function productPage(main, arg) {
    const { product: p, counts: n, batches, top } = await api(`/api/admin/product/${encodeURIComponent(arg || '')}`);
    main.innerHTML = h(esc(p.name), esc([p.item_code, p.category, p.active ? '' : 'hidden from members'].filter(Boolean).join(' · ')), `<a class="btn ghost" href="#codes">${ic('printer')}Print labels</a>`, crumb(p.name)) +
      `<section class="kpis k5">${kpi('Codes printed', N(n.codes), `${batches.length} batches`)}${kpi('Dispatched', N(n.dispatched), 'to shops')}${kpi('Codes scanned', N(n.scanned), n.codes ? `${Math.round((n.scanned / n.codes) * 100)}% of printed` : '')}${kpi('Sold', N(n.registered), 'sales recorded')}${kpi('Scans', N(n.scans), 'all roles')}</section>
      <div class="grid2" style="align-items:start"><div class="card" id="pedit"><h3>Name, points and warranty</h3>
        <label class="f" for="pname">Name in the app</label><input id="pname" data-k="name" maxlength="120" value="${p.name_set ? esc(p.name) : ''}" placeholder="${esc(p.name)}">
        <p class="small muted">${esc([p.short_name && `Price Book: ${p.short_name}`, p.tally_name && `Tally: ${p.tally_name}`].filter(Boolean).join(' · ') || 'Made by hand')}. Leave it empty to keep the clean name built from these.</p>
        <p class="small muted">Empty means the group's points (none on the group: no points), and the standard months for warranty.</p>
        <div class="kv"><span>Retailer points</span><input data-k="retailerPts" type="number" min="0" value="${p.retailer_pts ?? ''}" placeholder="${p.points.retailer}" style="width:110px;padding:7px;text-align:right"></div>
        <div class="kv"><span>Electrician points</span><input data-k="electricianPts" type="number" min="0" value="${p.electrician_pts ?? ''}" placeholder="${p.points.electrician}" style="width:110px;padding:7px;text-align:right"></div>
        <div class="kv"><span>Warranty months</span><input data-k="warrantyMonths" type="number" min="0" value="${p.warranty_months ?? ''}" placeholder="${p.warranty}" style="width:110px;padding:7px;text-align:right"></div>
        <div class="row" style="margin-top:10px"><span class="grow small muted">Now: retailer ${N(p.points.retailer)} · electrician ${N(p.points.electrician)} · ${p.warranty} months</span>${isAdmin() ? '<button class="btn small" id="psave">Save</button>' : ''}</div><div id="perr"></div></div>
      <div class="card"><h3>Top scanners</h3>${top.length ? top.map((u) => `<div class="kv"><span>${mem(u.id, u.name)} ${roleChip(u.role)} <span class="small muted">${esc(u.town || '')}</span></span><b>${N(u.scans)}</b></div>`).join('') : '<p class="muted">Nobody has scanned it yet.</p>'}</div></div>
      <h2>Batches</h2>${table([
        { t: 'Batch', f: (b) => `<b>${batchL(b.id)}</b><div class="small muted">${dateText(b.created_at)}</div>` },
        { t: 'Supplier / no.', f: (b) => esc([b.supplier, b.batch_no && `no. ${b.batch_no}`].filter(Boolean).join(' · ')) || '<span class="muted">—</span>' },
        { t: 'Codes', num: 1, f: (b) => N(b.qty) }, { t: 'Dispatched', num: 1, f: (b) => N(b.dispatched) }, { t: 'Scanned', num: 1, f: (b) => N(b.scanned) },
        { t: '', f: (b) => `<a class="btn small ghost" href="/admin/labels/${b.id}/file?fmt=pdf">${ic('download')}PDF</a>` },
      ], batches, 'No codes printed for this product yet.')}
      <h2>Scans</h2><div id="pscans"></div>`;
    dataTable($('#pscans'), { name: 'scans', storeKey: 'p-scans', fixed: { product_id: p.id }, cols: ['date', 'member', 'role', 'code', 'result', 'points', 'town', 'district'], onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; }, empty: 'No scans yet.' });
    $('#psave')?.addEventListener('click', async () => {
      const body = {}; $$('#pedit [data-k]').forEach((i) => { body[i.dataset.k] = i.value; });
      try { await api(`/api/admin/products/${p.id}`, body); toast('Saved'); route(); } catch (e) { showError($('#perr'), e); }
    });
  }

  // ---------- one batch ----------
  async function batchPage(main, arg) {
    const { batch: b, counts: n, shops } = await api(`/api/admin/batch/${encodeURIComponent(arg || '')}`);
    main.innerHTML = h(`Batch ${b.id}`, `${prodL(b.productId, b.product)} · ${N(b.qty)} codes · made ${dateText(b.at)}${b.supplier ? ` · ${esc(b.supplier)}` : ''}${b.batchNo ? ` · no. ${esc(b.batchNo)}` : ''}${b.job ? ` · part of label job ${b.job}` : ''}`,
      `<a class="btn" href="/admin/labels/${b.id}/file?fmt=pdf">${ic('download')}Labels PDF</a><a class="btn ghost" href="/admin/labels/${b.id}" target="_blank" rel="noopener">${ic('printer')}Label studio</a><a class="btn ghost" href="/api/admin/batches/${b.id}/codes.csv">CSV</a>${b.job ? `<a class="btn ghost" href="/admin/labels/j${b.job}/file?fmt=pdf">Whole job PDF</a>` : ''}`, crumb(`Batch ${b.id}`)) +
      `<section class="kpis">${kpi('Codes', N(n.codes))}${kpi('Dispatched', N(n.dispatched), n.codes ? `${Math.round((n.dispatched / n.codes) * 100)}%` : '')}${kpi('Scanned', N(n.scanned), n.codes ? `${Math.round((n.scanned / n.codes) * 100)}%` : '')}${kpi('Sold', N(n.registered), 'sales recorded')}</section>
      <h2>Where it went</h2>${table([{ t: 'Shop', f: (s) => `<b>${esc(s.shop)}</b><div class="small muted">${esc(s.firm || '')}</div>` }, { t: 'Bill', f: (s) => `<span class="mono">${esc(s.bill || '—')}</span>` }, { t: 'Codes', num: 1, f: (s) => N(s.n) }, { t: 'When', f: (s) => at(s.at) }], shops, 'Not dispatch-scanned yet. Use Dispatch scan as cartons leave the godown.')}
      <h2>Codes</h2><div id="bcodes"></div>${isAdmin() ? '<h2>Scans</h2><div id="bscans"></div>' : ''}`;
    dataTable($('#bcodes'), { name: 'codes', storeKey: 'b-codes', fixed: { batch: b.id }, onRow: isAdmin() ? (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; } : undefined, empty: 'No codes.' });
    if (isAdmin()) dataTable($('#bscans'), { name: 'scans', storeKey: 'b-scans', fixed: { batch: b.id }, cols: ['date', 'member', 'role', 'code', 'result', 'points', 'town'], onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; }, empty: 'No scans yet.' });
  }

  // ---------- one Tally shop ----------
  async function shopPage(main, arg) {
    const { shop: s, members, counts: n, bills } = await api(`/api/admin/shop/${encodeURIComponent(decodeURIComponent(arg || ''))}`);
    main.innerHTML = h(esc(s.ledger), esc([s.firm, s.town, s.mobile, s.gstin && `GSTIN ${s.gstin}`].filter(Boolean).join(' · ')), '', crumb(s.ledger)) +
      `<section class="kpis">${kpi('Dispatched to it', N(n.dispatched), 'codes')}${kpi('Shop scanned', N(n.shopScanned), n.dispatched ? `${Math.round((n.shopScanned / n.dispatched) * 100)}%` : '')}${kpi('Installed', N(n.installed), n.dispatched ? `${Math.round((n.installed / n.dispatched) * 100)}% sold through` : '')}${kpi('Members', N(members.length), 'linked to this shop')}</section>
      <div class="grid2" style="align-items:start"><div class="card"><h3>Members</h3>${members.length ? members.map((m) => `<div class="kv"><span>${mem(m.id, m.name)} ${roleChip(m.role)}</span><span class="small muted">${esc(m.status)}</span></div>`).join('') : '<p class="muted">Nobody is linked to this shop yet.</p>'}${s.address ? `<p class="small muted">${esc(s.address)}</p>` : ''}</div>
      <div class="card"><h3>Bills with codes</h3>${bills.length ? bills.map((b) => `<div class="kv"><span><span class="mono">${esc(b.bill || '—')}</span> <span class="small muted">${dateText(b.at)} · ${esc(b.products || '')}</span></span><b>${N(b.n)}</b></div>`).join('') : '<p class="muted">No dispatch-scanned bills yet.</p>'}</div></div>
      <h2>Codes sent here</h2><div id="scodes"></div>`;
    dataTable($('#scodes'), { name: 'codes', storeKey: 's-codes', fixed: { shop: s.ledger }, onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; }, empty: 'No codes dispatched to this shop.' });
  }

  return {
    code: codePage, product: productPage, batch: batchPage, shop: shopPage,

    // ---------- overview: what needs you, plain numbers, two lists ----------
    async today(main) {
      const [x, o, an, adj] = await Promise.all([api('/api/admin/home'), api('/api/admin/overview').catch(() => null), api('/api/admin/analytics').catch(() => null), api('/api/admin/adjustments').catch(() => null)]);
      const { needs, nums: k, latest, top, weeks } = x;
      const nAdj = adj?.rows?.length || 0;
      const due = [...(nAdj ? [{ go: 'payouts', label: 'Big adjustments to approve', n: nAdj }] : []), ...needs].filter((n) => n.n);
      const pct = k.printed ? Math.round((k.scanned / k.printed) * 100) : 0;
      main.innerHTML = h('Overview', k.lastScan ? `Last scan ${at(k.lastScan)}.` : 'No scans yet.', nAdj ? `<a class="chip warn wait-chip" href="#payouts">${ic('coins')}${nAdj} adjustment${nAdj === 1 ? '' : 's'} waiting for a second owner</a>` : '') +
        `<div class="card"><h3>Needs you</h3>${due.length ? `<div class="needs">${due.map((n) => `<a href="#${n.go}"><b>${N(n.n)}</b><span>${esc(n.label)}</span>${ic('chevron-right')}</a>`).join('')}</div>` : '<p class="muted" style="margin:0">Nothing is waiting. All clear.</p>'}</div>
        <section class="kpis k6">${kpi('Retailers', N(k.members.retailer), 'approved')}${kpi('Electricians', N(k.members.electrician), 'approved')}${kpi('Sales, 30 days', N(k.sales30), 'recorded by shops')}
          ${kpi('Scans, 7 days', N(k.scans7), `${N(k.scans30)} in 30 days`)}${kpi('Points owed', N(k.owedReady + k.owedLater), `${N(k.owedReady)} ready to cash`)}${kpi('Codes scanned', N(k.scanned), `of ${N(k.printed)} printed · ${pct}%`)}</section>
        <div class="card"><h3>Scans per week</h3>${weekBars(weeks)}</div>
        ${an ? overviewCharts(an) : ''}
        <div class="ov2"><div class="card"><div class="row"><h3 class="grow">Latest scans</h3><a class="small" href="#scans">All scans</a></div>${table([
          { t: 'When', f: (s) => `<span class="small">${at(s.at)}</span>` }, { t: 'Who', f: (s) => `${mem(s.user_id, s.name)}<div class="small muted">${esc(roleName(s.role || 'guest'))}</div>` },
          { t: 'Product', f: (s) => `${prodL(s.product_id, s.product)}<div class="small">${codeL(s.code)}</div>` }, { t: 'Result', f: (s) => resChip(s.result) }, { t: 'Place', f: (s) => `<span class="small">${placeOf(s)}</span>` },
        ], latest, 'No scans yet.')}</div>
        <div class="card"><h3>Top scanners this month</h3>${top.length ? top.map((u, i) => `<div class="kv"><span><span class="rank">${i + 1}</span>${mem(u.id, u.name)} <span class="small muted">${esc(roleName(u.role))}${u.town ? ` · ${esc(u.town)}` : ''}</span></span><span><b>${N(u.scans)}</b> <span class="small muted">scans · ${N(u.points)} pts</span></span></div>`).join('') : '<p class="muted">No scans this month yet.</p>'}</div></div>` +
        (o ? `<div class="card flat"><div class="row"><div class="grow"><b>Link with %APP%</b> <span class="small muted">${o.bridge.configured ? (o.bridge.at ? `last synced ${dateText(o.bridge.at)} · ${o.bridge.ok ? `${o.bridge.products} products, ${o.bridge.shops} shops` : esc(o.bridge.error || 'failed')}` : 'not synced yet') : 'not set up (BI_URL and SCAN_BRIDGE_SECRET)'}</span>
          <div class="small muted">QR codes point to <span class="mono">${esc(o.publicUrl)}</span></div></div>${o.bridge.configured ? '<button class="btn small" id="sync">Sync now</button>' : ''}</div></div>` : '');
      if (an) wireTips(main);
      $('#sync')?.addEventListener('click', async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = 'Syncing…';
        try { const r = await api('/api/admin/sync', {}); if (!r.ok) throw new Error(r.error || '%APP% did not answer.'); toast(`Synced ${r.products} products, ${r.shops} shops${r.tally?.ok ? `, ${r.tally.added} new from Tally` : r.tally?.retry ? ', Tally items later (BI loading)' : ''}`, 4000); route(); }
        catch (err) { b.disabled = false; b.textContent = 'Sync now'; toast(`Sync failed: ${err.message}`, 6000); }
      });
    },

    // ---------- approvals: one tab per role ----------
    async approvals(main) {
      const { rows, counts } = await api('/api/admin/approvals');
      const TABS = [['electrician', 'Electricians'], ['retailer', 'Retailers'], ['stockist', 'Stockists'], ['partner', 'Channel partners']];
      const tab = hashArgs().get('tab') || TABS.find(([t]) => counts[t])?.[0] || 'electrician';
      const list = rows.filter((r) => r.role === tab);
      const picked = {};
      const KYC = { none: ['ghost', 'No KYC'], submitted: ['warn', 'KYC to check'], approved: ['ok', 'KYC done'], rejected: ['bad', 'KYC rejected'] };
      const card = (u) => {
        if (u.shopKey) picked[u.id] = u.shopKey;
        const title = u.role !== 'electrician' && u.shopName ? u.shopName : u.name || 'No name';
        const kc = KYC[u.kyc] || KYC.none;
        const facts = [
          u.referredBy && `Referred by ${mem(u.referredBy.id, u.referredBy.name)} (${esc(roleName(u.referredBy.role))})`,
          u.role === 'electrician' && u.years && `${esc(u.years)} years`, u.role === 'electrician' && u.jobs.length && esc(u.jobs.join(', ')), u.areas && `Works in ${esc(u.areas)}`,
          u.role !== 'electrician' && (u.hasLocation ? 'Shop location saved' : '<span class="chip warn">No shop location</span>'), u.gstin && `GSTIN <span class="mono">${esc(u.gstin)}</span>`,
          u.scans ? `${N(u.scans)} scans waiting (last ${dateText(u.lastScan)}); recent ones count when you approve` : '',
        ].filter(Boolean);
        return `<div class="card ap" data-id="${esc(u.id)}" data-role="${esc(u.role)}" data-title="${esc(title)}"><div class="ap-h"><input type="checkbox" class="apck" aria-label="Select ${esc(title)}"><div class="grow">
          <h3>${L(`member/${u.id}`, esc(title))}</h3>
          <div class="meta">${u.role !== 'electrician' && u.shopName ? `<span>${ic('user')}${esc(u.name)}</span>` : ''}<span>${ic('phone')}<span class="mono">${esc(u.phone)}</span></span><span>${ic('map-pin')}${esc([u.town, u.district, u.state, u.pin].filter(Boolean).join(', ') || 'no town given')}</span><span>${ic('calendar')}Joined ${dateText(u.created)}</span></div></div>
          <div class="ap-side"><span class="chip ${kc[0]}">${kc[1]}</span>${u.scans ? `<span class="chip">${N(u.scans)} scans</span>` : '<span class="chip ghost">no scans</span>'}</div></div>
          ${u.warn.length ? `<div class="ap-warn">${u.warn.map((w) => `<div>${ic('triangle-alert')}<span>${esc(w.text)}: ${mem(w.id, w.name || 'open')}</span></div>`).join('')}</div>` : ''}
          ${facts.length ? `<p class="small ap-facts">${facts.join(' · ')}</p>` : ''}
          ${u.role !== 'electrician' ? `<div class="ap-shop"><label class="f">Tally shop${u.shopKey ? ' <span class="chip ok">linked</span>' : ''}</label>
            ${u.suggest.length ? `<div class="choices sugg">${u.suggest.map((s) => `<button type="button" data-k="${esc(s.key)}" class="${s.key === u.shopKey ? 'on' : ''}">${esc(s.ledger)} <span class="muted small">${esc([s.firm, s.town].filter(Boolean).join(' · '))} · ${esc(s.why)}</span></button>`).join('')}</div>` : '<p class="small muted" style="margin:2px 0 6px">No close match in Tally. Search below.</p>'}
            <input class="shopq" placeholder="Search another shop, town or phone" aria-label="Search Tally shops"><div class="shoplist"></div></div>` : ''}
          <div class="ap-act"><button class="btn small" data-act="approve">${ic('check')}Approve</button><button class="btn small ghost" data-act="reject">Reject</button>
            <span class="rej" hidden><input class="rejwhy" maxlength="200" placeholder="Why? They see this" aria-label="Reason for rejecting"><button class="btn small danger" data-act="reject-go">Reject</button></span><span class="err" hidden></span></div></div>`;
      };
      main.innerHTML = h('Approvals', 'Retailers and electricians earn only after you approve them. Match each retailer to their shop in Tally.', `<a class="btn ghost" href="#members?f.status=pending">${ic('users')}See them in Members</a>`) +
        `<nav class="st-tabs">${TABS.map(([t, l]) => `<a href="#approvals?tab=${t}" class="${t === tab ? 'on' : ''}">${l} <em>${counts[t] || 0}</em></a>`).join('')}</nav>` +
        (list.length ? `<div class="bulk"><label class="check"><input type="checkbox" id="apall"> <span>Select all ${list.length}</span></label><span class="grow"></span><span class="small muted" id="apnote"></span><button class="btn small" id="apbulk" disabled>${ic('check')}Approve selected</button></div>` + list.map(card).join('')
          : `<div class="card empty">No ${TABS.find(([t]) => t === tab)[1].toLowerCase()} waiting.</div>`);
      const sel = () => $$('.apck', main).filter((x) => x.checked).map((x) => x.closest('.ap'));
      const pickIn = (cardEl, key) => { picked[cardEl.dataset.id] = key; $$('[data-k]', cardEl).forEach((x) => x.classList.toggle('on', x.dataset.k === key)); };
      for (const c of $$('.ap', main)) {
        const q = $('.shopq', c); if (!q) continue;
        let t; q.oninput = () => { clearTimeout(t); t = setTimeout(async () => {
          if (!q.value.trim()) { $('.shoplist', c).innerHTML = ''; return; }
          let r; try { r = await api(`/api/admin/shops?q=${encodeURIComponent(q.value)}`); } catch (err) { $('.shoplist', c).innerHTML = `<p class="note bad">Shop search failed: ${esc(err.message)}</p>`; return; }
          $('.shoplist', c).innerHTML = r.rows.length ? `<div class="choices" style="margin-top:8px">${r.rows.map((s) => `<button type="button" data-k="${esc(s.key)}" class="${picked[c.dataset.id] === s.key ? 'on' : ''}">${esc(s.ledger)} <span class="muted small">${esc(s.firm)}${s.town ? ` · ${esc(s.town)}` : ''}</span></button>`).join('')}</div>` : '<p class="note">No shop found. Try another word, or Sync now on Overview.</p>';
        }, 250); };
      }
      const busy = new Set();
      const lock = (c, on) => { $$('button, input', c).forEach((x) => { x.disabled = on; }); };
      const once = async (c, fn) => {
        if (busy.has(c.dataset.id)) throw new Error('Already saving.');
        busy.add(c.dataset.id); lock(c, true);
        try { return await fn(); } finally { busy.delete(c.dataset.id); lock(c, false); }
      };
      const approveOne = async (c) => {
        if (c.dataset.role === 'retailer' && !picked[c.dataset.id]) throw new Error('Pick the shop from the Tally list first.');
        return once(c, () => api(`/api/admin/people/${c.dataset.id}/approve`, { shopKey: picked[c.dataset.id] || null }));
      };
      const fail = (c, err) => { const s = $('.err', c); s.hidden = false; s.textContent = err.message; };
      main.onchange = (e) => {
        if (e.target.id === 'apall') $$('.apck', main).forEach((x) => { x.checked = e.target.checked; });
        const n = sel().length; const b = $('#apbulk'); if (b) { b.disabled = !n; b.innerHTML = `${ic('check')}Approve ${n || ''} selected`; }
      };
      main.onclick = async (e) => {
        const k = e.target.closest('[data-k]'); if (k) { pickIn(k.closest('.ap'), k.dataset.k); return; }
        if (e.target.closest('#apbulk')) {
          const bb = $('#apbulk'); if (bb.disabled) return;
          const cards = sel(); if (!cards.length) return;
          const noShop = cards.filter((c) => c.dataset.role === 'retailer' && !picked[c.dataset.id]);
          const go = cards.length - noShop.length;
          if (!go) { toast('Pick the Tally shop for each retailer first.', 5000); return; }
          const yes = await confirmDialog(`Approve ${go} ${go === 1 ? 'person' : 'people'}?`, `<p>These <b>${go}</b> start earning as soon as you approve them.</p>
            <ul class="pv-list">${cards.map((c) => { const miss = c.dataset.role === 'retailer' && !picked[c.dataset.id]; return `<li><span>${esc(c.dataset.title || 'No name')}</span><span class="small ${miss ? 'bad' : 'muted'}">${miss ? 'no Tally shop: skipped' : esc(roleName(c.dataset.role))}</span></li>`; }).join('')}</ul>
            ${noShop.length ? `<p class="note warn-note">${noShop.length} retailer${noShop.length === 1 ? ' has' : 's have'} no Tally shop picked and will be skipped.</p>` : ''}`,
          { okText: `Yes, approve ${go}` });
          if (!yes) return;
          bb.disabled = true; bb.textContent = 'Approving…'; if ($('#apall')) $('#apall').disabled = true;
          let ok = 0, skip = 0, counted = 0;
          for (const c of cards) { try { const r = await approveOne(c); ok++; counted += r.counted || 0; } catch (err) { skip++; fail(c, err); } }
          if ($('#apall')) $('#apall').disabled = false;
          toast(`Approved ${ok}${skip ? ` · ${skip} need a look` : ''}${counted ? ` · ${counted} earlier scans counted` : ''}`, 4000);
          await refreshCounts(); if (!skip) route(); else { side('approvals'); $('#apnote').textContent = `${ok} approved. Reload to see the rest.`; }
          return;
        }
        const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
        const c = b.closest('.ap');
        if (busy.has(c.dataset.id)) return;
        try {
          if (b.dataset.act === 'reject') { $('.rej', c).hidden = false; $('.rejwhy', c).focus(); return; }
          if (b.dataset.act === 'reject-go') { await once(c, () => api(`/api/admin/people/${c.dataset.id}/reject`, { note: $('.rejwhy', c).value })); toast('Rejected'); }
          else { const r = await approveOne(c); toast(`Approved${r.counted ? ` · ${r.counted} earlier scans counted` : ''}`); }
          await refreshCounts(); route();
        } catch (err) { fail(c, err); }
      };
    },

    // ---------- codes & labels: one job, many products ----------
    async codes(main) {
      const admin = isAdmin();
      const [{ rows: jobs, max, onlyHere }, { rows: batches }] = await Promise.all([api('/api/admin/label-jobs'), api('/api/admin/batches')]);
      const justMade = +hashArgs().get('job') || 0;
      const jobLinks = (j) => `<a class="btn small" href="/admin/labels/j${j.id}/file?fmt=pdf">${ic('download')}PDF</a> <a class="btn small ghost" href="/admin/labels/j${j.id}" target="_blank" rel="noopener">${ic('printer')}Print / Word</a>`;
      const made = justMade && jobs.find((j) => j.id === justMade);
      main.innerHTML = h('Codes & labels', 'Pick the products and how many labels of each. One PDF holds them all, on the same A4 sheets: 4 × 10 labels of 51 × 28 mm.', admin ? `<a class="btn ghost" href="#codelist">${ic('qr-code')}Every code</a><a class="btn ghost" href="#batchlist">${ic('layers')}Batches table</a>` : '') +
        (onlyHere ? '<div class="card warn-card"><b>Do not print these for real yet</b><p class="small muted">No web address is set, so the codes open only on this computer. Set it in %APP%: Control, Loyalty, Web address.</p></div>' : '') +
        (made ? `<div class="card ok-card"><div class="row"><div class="grow"><b>Label job ${made.id} is ready</b><div class="small muted">${N(made.total)} labels · ${made.items.length} product${made.items.length === 1 ? '' : 's'} · ${Math.ceil(made.total / 40)} A4 sheet${made.total > 40 ? 's' : ''}</div></div>${jobLinks(made)}</div></div>` : '') +
        (admin ? `<div class="card job"><h3>New label job</h3><p class="small muted">Each product shows what one scan of its code pays, <b>Shop</b> (retailer) and <b>Elec</b> (electrician), and its cover: a <b>guarantee</b> (piece-to-piece replacement) or a <b>warranty</b> (repair). Pick a product, then <b>Edit</b> to change them before printing.</p><div class="jhead small muted"><span>Product</span><span>Labels</span><span></span></div><div id="jrows"></div>
          <button class="btn small ghost" id="jadd">${ic('plus')}Add product</button>
          <div class="grid3"><div><label class="f" for="js">Supplier (optional)</label><input id="js" maxlength="60"></div><div><label class="f" for="jn">Batch no. (optional)</label><input id="jn" maxlength="40"></div><div><label class="f" for="jd">Made on (optional)</label><input id="jd" type="date"></div></div>
          <div class="row jfoot"><span class="grow" id="jtot"><b>0</b> labels</span><button class="btn" id="jmake">${ic('printer')}Make codes and PDF</button></div><div id="jerr"></div></div>` : '') +
        `<h2>Label jobs</h2>${table([
          { t: 'Job', f: (j) => `<b>${j.id}</b><div class="small muted">${dateText(j.at)}</div>` },
          { t: 'Products', f: (j) => j.items.map((it) => `<div>${prodL(it.productId, it.product)} <span class="muted">× ${N(it.qty)}</span> <span class="small">${batchL(it.batchId)}</span></div>`).join('') },
          { t: 'Labels', num: 1, f: (j) => `<b>${N(j.total)}</b><div class="small muted">${Math.ceil(j.total / 40)} sheets</div>` },
          { t: 'Files', f: jobLinks },
        ], jobs, 'No label jobs yet. Make one above.')}
        <h2>Batches</h2>${table([
          { t: 'Batch', f: (b) => `<b>${batchL(b.id)}</b><div class="small muted">${dateText(b.created_at)}</div>` },
          { t: 'Product', f: (b) => `${prodL(b.product_id, b.product)}<div class="small muted">${esc([b.supplier, b.batch_no && `no. ${b.batch_no}`, b.made_on].filter(Boolean).join(' · '))}</div>` },
          { t: 'Codes', num: 1, f: (b) => N(b.qty) }, { t: 'Dispatched', num: 1, f: (b) => N(b.dispatched) }, { t: 'Registered', num: 1, f: (b) => N(b.registered) },
          { t: 'Print', f: (b) => `<a class="btn small" href="/admin/labels/${b.id}" target="_blank" rel="noopener">Print labels</a> <a class="btn small ghost" href="/api/admin/batches/${b.id}/codes.csv">CSV</a>` },
        ], batches, 'No codes yet.')}`;
      if (!admin) return;
      const rowsEl = $('#jrows');
      const addRow = () => {
        rowsEl.insertAdjacentHTML('beforeend', `<div class="jrow"><div class="ta"><input class="jp" placeholder="Search product: name, item code or family" autocomplete="off" aria-label="Product"><div class="ta-list" hidden></div></div>
          <input class="jq" type="number" min="1" max="${max}" placeholder="How many" aria-label="How many labels"><button type="button" class="btn small ghost icon jdel" title="Remove this row" aria-label="Remove this row">${ic('trash-2')}</button></div>`);
        const r = rowsEl.lastElementChild; $('.jp', r).focus(); return r;
      };
      const total = () => { const t = $$('.jq', rowsEl).reduce((a, i) => a + (Math.max(0, Math.round(+i.value)) || 0), 0); $('#jtot').innerHTML = `<b>${N(t)}</b> labels${t ? ` · ${Math.ceil(t / 40)} A4 sheets` : ''}`; return t; };
      // Every product the search showed, by id: its points, cover, own values and its group's (for the chips and the editor).
      const found = new Map();
      const show = async (r) => {
        const inp = $('.jp', r), box = $('.ta-list', r);
        const { rows: hits } = await api(`/api/admin/products/search?q=${encodeURIComponent(inp.value)}`);
        for (const p of hits) found.set(String(p.id), p);
        if (document.activeElement !== inp) return;
        box.hidden = false;
        box.innerHTML = hits.length ? hits.map((p, i) => `<button type="button" data-pid="${p.id}" data-name="${esc(p.name)}" data-r="${p.points?.retailer || 0}" data-e="${p.points?.electrician || 0}" class="pk${i === 0 ? ' hi' : ''}"><span class="pk-pic">${p.pic ? `<img src="${esc(p.pic)}" alt="" loading="lazy">` : ''}</span><span class="pk-t"><b>${esc(p.name)}</b><span class="small muted">${esc([p.item_code, p.category, p.active ? '' : 'hidden'].filter(Boolean).join(' · '))}</span></span>${ptsChips(p.points, p.cover)}</button>`).join('') : '<p class="small muted" style="padding:8px">No product matches.</p>';
      };
      // "Each code pays [Shop ₹ Elec ₹] · [2 yr guarantee]  Edit"
      const ptsLine = (p) => {
        const pts = p.points || {};
        return `<div class="jpts small">${pts.retailer || pts.electrician ? `Each code pays ${ptsChips(pts)}` : '<span class="chip warn">No points set</span> Scans of these codes will pay nothing until points are set.'}<span class="jsep" aria-hidden="true">·</span><span class="pk-pts">${coverChips(p.cover)}</span>${p.inherit ? `<button type="button" class="btn small ghost jedit" aria-expanded="false">${ic('pencil')}Edit</button>` : ''}</div>`;
      };
      const paintPts = (r, p) => {
        r.querySelector('.jform')?.remove();
        const old = r.querySelector('.jpts');
        if (old) old.outerHTML = ptsLine(p); else r.insertAdjacentHTML('beforeend', ptsLine(p));
      };
      const choose = (r, b) => {
        const inp = $('.jp', r); inp.value = b.dataset.name; inp.dataset.id = b.dataset.pid; $('.ta-list', r).hidden = true; inp.classList.add('picked');
        paintPts(r, found.get(b.dataset.pid) || { id: +b.dataset.pid, name: b.dataset.name, points: { retailer: +b.dataset.r || 0, electrician: +b.dataset.e || 0 } });
        $('.jq', r).focus();
      };
      // The inline editor: the product's own value in each box (empty = it follows its group), the group's value as the hint.
      const closeForm = (r, focus = true) => { r.querySelector('.jform')?.remove(); const b = $('.jedit', r); if (b) { b.setAttribute('aria-expanded', 'false'); if (focus) b.focus(); } };
      const openForm = (r) => {
        const p = found.get($('.jp', r).dataset.id); if (!p?.inherit) return;
        r.querySelector('.jform')?.remove();
        $('.jpts', r).insertAdjacentHTML('afterend', `<div class="jform" role="group" aria-label="Points and cover for ${esc(p.name)}"><div class="jf-grid">${COVER_FIELDS.map(([k, l, o]) => `<label>${l}<input type="number" min="0" step="1" ${/Months$/.test(k) ? 'max="240"' : ''} inputmode="numeric" data-f="${k}" value="${p.own?.[o] ?? ''}" placeholder="group: ${esc(p.inherit?.[o] ?? 0)}"></label>`).join('')}</div>
          <p class="small muted">Empty = use the group's value. Guarantee = piece-to-piece replacement; warranty = repair.</p>
          <div class="jf-act"><button type="button" class="btn small jfsave">Save</button><button type="button" class="btn small ghost jfcancel">Cancel</button></div><div class="jferr"></div></div>`);
        $('.jedit', r)?.setAttribute('aria-expanded', 'true');
        $('.jform [data-f]', r).focus();
      };
      const saveForm = async (r) => {
        const id = $('.jp', r).dataset.id, form = $('.jform', r); if (!id || !form) return;
        const btn = $('.jfsave', form); if (btn.disabled) return;
        const body = {};
        for (const i of $$('[data-f]', form)) {
          const v = i.value.trim();
          if (v !== '' && !/^\d+$/.test(v)) { showError($('.jferr', form), new Error(`${i.parentElement.firstChild.textContent.trim()}: whole numbers only, or empty.`)); i.focus(); return; }
          body[i.dataset.f] = v;
        }
        btn.disabled = true; btn.textContent = 'Saving…';
        try {
          await api(`/api/admin/products/${id}`, body);
          const was = found.get(id);
          let fresh = null;
          try { fresh = (await api(`/api/admin/products/search?q=${encodeURIComponent(was?.name || $('.jp', r).value)}`)).rows.find((x) => String(x.id) === id); } catch { /* worked out below instead */ }
          const p = fresh || withOwn(was, body);
          found.set(id, p);
          for (const x of $$('.jrow', rowsEl)) if ($('.jp', x).dataset.id === id) paintPts(x, p); // the same product on another row too
          toast('Saved');
          $('.jedit', r)?.focus();
        } catch (e) { btn.disabled = false; btn.textContent = 'Save'; showError($('.jferr', form), e); }
      };
      let t;
      rowsEl.oninput = (e) => {
        const r = e.target.closest('.jrow');
        if (e.target.closest('.jform')) return;
        if (e.target.classList.contains('jp')) { delete e.target.dataset.id; e.target.classList.remove('picked'); r.querySelector('.jpts')?.remove(); r.querySelector('.jform')?.remove(); clearTimeout(t); t = setTimeout(() => show(r), 180); }
        else total();
      };
      rowsEl.addEventListener('focusin', (e) => { if (e.target.classList.contains('jp') && !e.target.dataset.id) show(e.target.closest('.jrow')); });
      rowsEl.addEventListener('focusout', (e) => { if (e.target.classList.contains('jp')) setTimeout(() => { const l = $('.ta-list', e.target.closest('.jrow')); if (l && !l.contains(document.activeElement)) l.hidden = true; }, 150); });
      rowsEl.onkeydown = (e) => {
        const r = e.target.closest('.jrow');
        if (e.target.closest('.jform')) {
          if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); saveForm(r); }
          else if (e.key === 'Escape') { e.preventDefault(); closeForm(r); }
          return;
        }
        if (e.target.classList.contains('jq') && e.key === 'Enter') { e.preventDefault(); addRow(); return; }
        if (!e.target.classList.contains('jp')) return;
        const opts = $$('.ta-list button', r); if (!opts.length || $('.ta-list', r).hidden) return;
        const i = opts.findIndex((x) => x.classList.contains('hi'));
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const j = (i + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; opts.forEach((x, k) => x.classList.toggle('hi', k === j)); opts[j].scrollIntoView({ block: 'nearest' }); }
        if (e.key === 'Enter') { e.preventDefault(); choose(r, opts[Math.max(0, i)]); }
        if (e.key === 'Escape') $('.ta-list', r).hidden = true;
      };
      rowsEl.onclick = (e) => {
        const b = e.target.closest('[data-pid]'); if (b) { choose(b.closest('.jrow'), b); return; }
        const ed = e.target.closest('.jedit'); if (ed) { const r = ed.closest('.jrow'); if (r.querySelector('.jform')) closeForm(r); else openForm(r); return; }
        if (e.target.closest('.jfsave')) { saveForm(e.target.closest('.jrow')); return; }
        if (e.target.closest('.jfcancel')) { closeForm(e.target.closest('.jrow')); return; }
        const d = e.target.closest('.jdel'); if (d) { d.closest('.jrow').remove(); if (!rowsEl.children.length) addRow(); total(); }
      };
      $('#jadd').onclick = () => addRow();
      addRow(); $('.jp', rowsEl).blur();
      $('#jmake').onclick = async () => {
        const items = [];
        try {
          for (const r of $$('.jrow', rowsEl)) {
            const inp = $('.jp', r), qty = Math.round(+$('.jq', r).value || 0);
            if (!inp.value.trim() && !qty) continue;
            if (!inp.dataset.id) throw new Error(`Pick "${inp.value || 'a product'}" from the list.`);
            if (qty < 1) throw new Error(`Type how many labels for ${inp.value}.`);
            items.push({ productId: +inp.dataset.id, qty });
          }
          if (!items.length) throw new Error('Add a product and how many labels.');
          $('#jmake').disabled = true;
          const r = await api('/api/admin/label-jobs', { items, supplier: $('#js').value, batchNo: $('#jn').value, madeOn: $('#jd').value });
          toast(`${N(r.total)} codes made`);
          location.hash = `codes?job=${r.id}`;
        } catch (e) { $('#jmake').disabled = false; showError($('#jerr'), e); }
      };
    },

    // ---------- gifts: photo, points, no stock ----------
    async gifts(main) {
      const { gifts, orders } = await api('/api/admin/gifts');
      const ST = { requested: 'warn', approved: 'warn', dispatched: 'ok', rejected: 'bad' };
      let file = null;
      const form = (g = {}) => `<div class="gform"><label class="drop" id="gdrop" tabindex="0"><input type="file" accept="image/*" id="gfile" hidden>
          <img id="gprev" alt="" ${g.photo ? `src="${esc(g.photo)}"` : 'hidden'}><span id="gdtext">${ic('image')}<b>${g.photo ? 'Change photo' : 'Add a photo'}</b><small>Drop it here or click to pick</small></span></label>
        <div class="grow"><div class="grid2"><div><label class="f" for="gname">Gift name</label><input id="gname" maxlength="80" value="${esc(g.name || '')}" placeholder="Electric kettle"></div>
          <div><label class="f" for="gpts">Points</label><input id="gpts" type="number" min="1" value="${g.points ?? ''}"></div></div>
          <label class="f" for="gnote">Note for members (optional)</label><input id="gnote" maxlength="200" value="${esc(g.note || '')}" placeholder="1.5 litre, steel">
          <label class="check"><input type="checkbox" id="gact" ${g.active === false ? '' : 'checked'}> <span>Show to members</span></label>
          <div id="gerr"></div><button class="btn small" id="gsave" data-id="${g.id || ''}">${g.id ? 'Save changes' : 'Add gift'}</button>${g.id ? ' <button class="btn small ghost" id="gcancel">Cancel</button>' : ''}</div></div>`;
      main.innerHTML = h('Gifts', 'Members spend points on a gift sent to their address. Points are kept aside when they ask; reject and they come back. Approve, then mark sent with the courier and tracking number.', `<a class="btn ghost" href="#redemptions?f.kind=Gift">${ic('wallet')}Gift history</a>`) +
        '<h2 style="margin-top:0">Requests</h2>' +
        table([
          { t: 'Who', f: (o) => `<b>${mem(o.userId || o.user_id, o.shopName || o.name)}</b><div class="small muted">${esc(roleName(o.role))} · ${esc(o.phone)}${o.town ? ` · ${esc(o.town)}` : ''}</div>` },
          { t: 'Gift', f: (o) => `<b>${esc(o.gift)}</b><div class="small muted">${esc(o.reference)} · ${dateText(o.createdAt)} · ${N(o.points)} points</div>` },
          { t: 'Send to', f: (o) => `${esc(o.shipName)} · <span class="mono">${esc(o.shipPhone)}</span><div class="small muted">${esc(o.address)} ${esc(o.pin)}</div>` },
          { t: 'Status', f: (o) => `<span class="chip ${esc(ST[o.status] || '')}">${esc(o.status)}</span>${o.status === 'dispatched' ? `<div class="small muted">${esc(o.courier)} · <span class="mono">${esc(o.tracking)}</span></div>` : o.note ? `<div class="small muted">${esc(o.note)}</div>` : ''}` },
          { t: '', f: (o) => (o.status === 'requested' ? `<button class="btn small" data-o="${o.id}" data-s="approved">Approve</button> <button class="btn small ghost" data-o="${o.id}" data-s="rejected">Reject</button>`
            : o.status === 'approved' ? `<div class="row" style="gap:6px;flex-wrap:wrap"><input data-cour="${o.id}" placeholder="Courier" aria-label="Courier" maxlength="40" style="width:120px;padding:6px"> <input data-trk="${o.id}" class="mono" placeholder="Tracking no." aria-label="Tracking number" maxlength="40" style="width:150px;padding:6px"> <button class="btn small" data-o="${o.id}" data-s="dispatched">Mark sent</button> <button class="btn small ghost" data-o="${o.id}" data-s="rejected">Reject</button></div>` : '') },
        ], orders, 'No gift requests yet.') +
        '<h2 style="margin-top:22px">Catalogue</h2>' +
        table([
          { t: '', f: (g) => `<label class="thumb" title="${g.photo ? 'Change photo' : 'Add a photo'}">${g.photo ? `<img src="${esc(g.photo)}" alt="">` : ic('image')}<input type="file" accept="image/*" data-photo="${g.id}" hidden></label>` },
          { t: 'Gift', f: (g) => `<b>${esc(g.name)}</b>${g.note ? `<div class="small muted">${esc(g.note)}</div>` : ''}` },
          { t: 'Points', num: 1, f: (g) => N(g.points) },
          { t: 'Shown', f: (g) => (g.active ? '<span class="chip ok">yes</span>' : '<span class="chip ghost">hidden</span>') },
          { t: '', f: (g) => `<button class="btn small ghost" data-edit="${g.id}">${ic('pencil')}Edit</button>` },
        ], gifts, 'No gifts yet. Add the first one below.') +
        `<details class="fold card" id="gbox" ${gifts.length ? '' : 'open'}><summary>Add a gift</summary><div id="gform">${form()}</div></details>`;
      const preview = (f) => { if (!f || !/^image\//.test(f.type)) { toast('Pick a photo (JPG or PNG).'); return; } file = f; const img = $('#gprev'); img.src = URL.createObjectURL(f); img.hidden = false; $('#gdtext b').textContent = 'Change photo'; };
      const bindForm = () => {
        file = null;
        const drop = $('#gdrop');
        drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
        drop.ondragleave = () => drop.classList.remove('over');
        drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); preview(e.dataTransfer.files[0]); };
        drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#gfile').click(); } };
        $('#gfile').onchange = (e) => preview(e.target.files[0]);
        $('#gsave').onclick = async () => {
          const id = $('#gsave').dataset.id;
          try {
            const r = await api('/api/admin/gifts', { ...(id ? { id } : {}), name: $('#gname').value, points: $('#gpts').value === '' ? '' : +$('#gpts').value, note: $('#gnote').value, active: $('#gact').checked });
            if (file) await api(`/api/admin/gifts/${id || r.id}/photo`, undefined, { raw: await shrink(file) });
            toast(id ? 'Saved' : 'Gift added'); route();
          } catch (e) { showError($('#gerr'), e); }
        };
        const c = $('#gcancel'); if (c) c.onclick = () => route();
      };
      bindForm();
      main.onchange = async (e) => {
        const f = e.target.closest('[data-photo]'); if (!f || !f.files[0]) return;
        try { await api(`/api/admin/gifts/${f.dataset.photo}/photo`, undefined, { raw: await shrink(f.files[0]) }); toast('Photo saved'); route(); } catch (err) { toast(err.message, 4000); }
      };
      main.onclick = async (e) => {
        const ed = e.target.closest('[data-edit]');
        if (ed) { const g = gifts.find((x) => String(x.id) === ed.dataset.edit); $('#gform').innerHTML = form(g); $('#gbox').open = true; $('#gbox summary').textContent = `Edit ${g.name}`; bindForm(); $('#gbox').scrollIntoView({ behavior: 'smooth' }); return; }
        const b = e.target.closest('[data-o]'); if (!b) return;
        const body = { status: b.dataset.s };
        if (b.dataset.s === 'rejected') { const why = prompt('Why can this gift not be sent? The member sees this, and the points go back to the wallet.'); if (why === null) return; body.note = why; }
        if (b.dataset.s === 'dispatched') { body.courier = $(`[data-cour="${b.dataset.o}"]`)?.value; body.tracking = $(`[data-trk="${b.dataset.o}"]`)?.value; }
        try { const r = await api(`/api/admin/gift-orders/${b.dataset.o}`, body); toast(r.refunded ? `Rejected: ${r.refunded} points back` : 'Done'); await refreshCounts(); route(); } catch (err) { toast(err.message, 4000); }
      };
    },

    // ---------- help desk: inbox on the left, the conversation on the right ----------
    async complaints(main) {
      const a = hashArgs();
      const f = { box: a.get('box') || 'open', q: a.get('q') || '', kind: a.get('kind') || '', topic: a.get('topic') || '', from: a.get('from') || '', to: a.get('to') || '' };
      let sel = a.get('t') || '';
      const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
      const [ib, { faq }] = await Promise.all([api(`/api/admin/inbox?${qs}`), api('/api/admin/faq')]);
      const go = (patch) => { const n = { ...f, ...patch }; const p = new URLSearchParams(Object.entries(n).filter(([k, v]) => v && !(k === 'box' && v === 'open'))).toString(); location.hash = `complaints${p ? `?${p}` : ''}`; };
      const BOXES = [['open', 'Open'], ['answered', 'Answered'], ['closed', 'Closed']];
      const ST = { new: 'warn', sent_to_service: 'wire', answered: 'ok', closed: 'ghost' };
      const QUICK = ['Thank you. We have noted this and will get back to you today.', 'Your points are added. Please check your wallet.', 'Please send a clear photo of the code label.', 'Your cash-out is sent. It reaches your bank in 1 to 2 working days.', 'This product is under warranty. Our service team will call you.'];
      const faqForm = (x = {}) => `<div class="faq-ed" data-fid="${x.id || ''}"><div class="grid2"><div><label class="f">Question</label><input data-k="q" maxlength="160" value="${esc(x.q || '')}" placeholder="When can I cash out?"></div>
        <div><label class="f">Hindi line (optional)</label><input data-k="qHi" maxlength="160" value="${esc(x.qHi || '')}"></div></div>
        <label class="f">Answer</label><textarea data-k="a" rows="3" maxlength="1000">${esc(x.a || '')}</textarea>
        <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:8px"><label class="f" style="margin:0">Order <input data-k="sort" type="number" value="${x.sort ?? ''}" style="width:80px;padding:6px"></label>
        <label class="check" style="margin:0"><input type="checkbox" data-k="active" ${x.active === false ? '' : 'checked'}> <span>Show</span></label><span class="grow"></span>
        <button class="btn small" data-fsave>${x.id ? 'Save' : 'Add question'}</button>${x.id ? ' <button class="btn small ghost" data-fdel>Remove</button>' : ''}</div></div>`;
      const rowHTML = (r) => `<button class="ib-row ${r.unread ? 'unread' : ''} ${String(r.id) === sel ? 'on' : ''}" data-t="${r.id}"><span class="dot" aria-label="${r.unread ? 'New message' : ''}"></span>
        <span class="ib-main"><span class="ib-top"><b>${esc(r.name || 'Member')}</b><span class="small muted">${at(r.last_them)}</span></span>
        <span class="small muted">${esc(r.ref)} · ${r.kind === 'service' ? 'Service' : esc((ib.topics.find((t) => t.id === r.topic) || {}).en || r.topic || 'Question')} · ${esc(roleName(r.role))}${r.photo ? ' · photo' : ''}</span>
        <span class="ib-text">${esc(r.problem)}</span></span></button>`;
      main.innerHTML = h('Help desk', 'Questions from retailers and electricians, and service requests from customers. Your reply shows in their app (no SMS or WhatsApp is sent).', `<a class="btn ghost" href="#tickets">${ic('file-spreadsheet')}Table and export</a>`) +
        `<div class="inbox"><aside class="ib-list"><nav class="st-tabs">${BOXES.map(([b, l]) => `<a href="#" data-box="${b}" class="${b === ib.box ? 'on' : ''}">${l} <em>${ib.counts[b]}</em></a>`).join('')}</nav>
          <div class="ib-tools"><input type="search" id="ibq" value="${esc(f.q)}" placeholder="Search name, phone, code, text" aria-label="Search tickets">
            <div class="ib-f"><select id="ibk" aria-label="Kind"><option value="">All kinds</option><option value="ticket" ${f.kind === 'ticket' ? 'selected' : ''}>Questions</option><option value="service" ${f.kind === 'service' ? 'selected' : ''}>Service</option></select>
            <select id="ibtp" aria-label="Topic"><option value="">All topics</option>${ib.topics.map((t) => `<option value="${esc(t.id)}" ${t.id === f.topic ? 'selected' : ''}>${esc(t.en)}</option>`).join('')}</select></div>
            <div class="ib-f"><input type="date" id="ibf" value="${esc(f.from)}" aria-label="From date"><input type="date" id="ibto" value="${esc(f.to)}" aria-label="To date"></div></div>
          <div class="ib-rows">${ib.rows.length ? ib.rows.map(rowHTML).join('') : `<p class="muted" style="padding:16px">${f.box === 'open' && !qs.includes('q=') ? 'Nothing open. All answered.' : 'Nothing here.'}</p>`}</div></aside>
          <section class="ib-thread card" id="ibt"><div class="empty-state">${ic('message-square')}<b>Pick a conversation</b><span class="small muted">The newest message from them is on top.</span></div></section></div>` +
        `<details class="fold card" id="faqbox"><summary>Common questions (${faq.length}) · shown in the app's Help</summary>
          ${faq.map((x) => faqForm(x)).join('<hr class="soft">')}<hr class="soft"><h3 style="margin:10px 0 0">Add a question</h3>${faqForm()}<div id="ferr"></div></details>`;
      const pane = $('#ibt');
      const open = async (id) => {
        sel = String(id);
        $$('.ib-row', main).forEach((x) => { x.classList.toggle('on', x.dataset.t === sel); if (x.dataset.t === sel) x.classList.remove('unread'); });
        const p = new URLSearchParams(location.hash.split('?')[1] || ''); p.set('t', sel); history.replaceState(null, '', `#complaints?${p}`);
        const { ticket: x } = await api(`/api/admin/complaints/${id}`);
        const row = ib.rows.find((r) => r.id === x.id) || {};
        const who = row.name || 'Them';
        const msg = (from, when, body, cls) => `<div class="msg ${cls}"><div class="small muted">${esc(from)} · ${at(when)}</div><p>${esc(body)}</p></div>`;
        const opts = x.kind === 'service' ? [['new', 'New'], ['sent_to_service', 'With service centre'], ['closed', 'Closed']] : [['new', 'Open'], ['answered', 'Answered'], ['closed', 'Closed']];
        pane.innerHTML = `<div class="ib-head"><div class="grow"><h3>${esc(x.reference)} · ${esc(x.topicName)} <span class="chip ${ST[x.status] || 'ghost'}">${esc(x.statusName)}</span></h3>
            <div class="meta">${row.user_id ? `<a class="chip mchip" href="#member/${row.user_id}">${ic('user')}${esc(who)} · ${esc(roleName(row.role))}</a>` : ''}${row.phone ? `<span class="mono small">${esc(row.phone)}</span>` : ''}${row.town ? `<span class="small muted">${esc(row.town)}</span>` : ''}${x.code ? `<span class="small">Code ${codeL(x.code)}</span>` : ''}</div></div></div>
          <div class="thread">${msg(who, x.createdAt, x.text, 'them')}${x.photo ? `<a href="/api/admin/file/${encodeURIComponent(x.photo)}" target="_blank" rel="noopener"><img class="msg-img" src="/api/admin/file/${encodeURIComponent(x.photo)}" alt="Their photo"></a>` : ''}
            ${x.thread.map((m) => msg(m.fromOffice ? '%FIRM%' : who, m.at, m.body, m.fromOffice ? 'you' : 'them')).join('')}</div>
          <div class="quick">${QUICK.map((q) => `<button type="button" class="chip ghost" data-quick="${esc(q)}">${esc(q.length > 42 ? `${q.slice(0, 40)}…` : q)}</button>`).join('')}</div>
          <textarea id="hdrep" rows="3" maxlength="1000" placeholder="Type a reply. They see it in the app." aria-label="Reply"></textarea>
          <div class="ib-opts"><label>Status <select id="hdst">${opts.map(([s, l]) => `<option value="${s}" ${s === x.status ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
            ${x.kind === 'service' ? `<label>Service ref <input id="hdref" maxlength="40" value="${esc(x.serviceRef || '')}" style="width:130px"></label>` : ''}
            <label>Assigned to <input id="hdas" maxlength="40" value="${esc(row.assigned_to || '')}" placeholder="Nobody" style="width:120px"></label></div>
          <div id="hderr"></div><div class="row" style="gap:8px;margin-top:10px"><span class="grow"></span>${x.status !== 'closed' ? '<button class="btn small ghost" data-hd="close">Reply and close</button>' : ''}<button class="btn small" data-hd="send">${ic('send')}${x.status === 'closed' ? 'Save' : 'Send'}</button></div>`;
        pane.dataset.id = x.id; pane.dataset.status = x.status; pane.dataset.as = row.assigned_to || '';
        $('#hdrep').focus();
      };
      if (sel) open(sel).catch((e) => showError(pane, e));
      let t;
      $('#ibq').oninput = (e) => { clearTimeout(t); t = setTimeout(() => go({ q: e.target.value.trim() }), 500); };
      $('#ibk').onchange = (e) => go({ kind: e.target.value });
      $('#ibtp').onchange = (e) => go({ topic: e.target.value });
      $('#ibf').onchange = (e) => go({ from: e.target.value });
      $('#ibto').onchange = (e) => go({ to: e.target.value });
      main.onclick = async (e) => {
        const bx = e.target.closest('[data-box]'); if (bx) { e.preventDefault(); sel = ''; go({ box: bx.dataset.box }); return; }
        const r = e.target.closest('.ib-row'); if (r) { try { await open(r.dataset.t); } catch (err) { showError(pane, err); } return; }
        const qk = e.target.closest('[data-quick]'); if (qk) { const ta = $('#hdrep'); ta.value = (ta.value ? `${ta.value.trimEnd()} ` : '') + qk.dataset.quick; ta.focus(); return; }
        const hd = e.target.closest('[data-hd]');
        if (hd) {
          const body = { reply: $('#hdrep').value.trim() }; const st = $('#hdst').value;
          if (hd.dataset.hd === 'close') body.status = 'closed'; else if (st !== pane.dataset.status) body.status = st;
          const ref = $('#hdref'); if (ref) body.ref = ref.value;
          const as = $('#hdas').value.trim();
          try {
            if (as !== pane.dataset.as) await api(`/api/admin/complaints/${pane.dataset.id}/assign`, { to: as });
            if (body.reply || body.status || (ref && ref.value)) await api(`/api/admin/complaints/${pane.dataset.id}`, body);
            toast('Saved'); await refreshCounts(); route();
          } catch (err) { showError($('#hderr'), err); }
          return;
        }
        const ed = e.target.closest('.faq-ed'); if (!ed) return;
        const val = (k) => ed.querySelector(`[data-k="${k}"]`);
        try {
          if (e.target.closest('[data-fdel]')) { if (!confirm('Remove this question from the app?')) return; await api(`/api/admin/faq/${ed.dataset.fid}/delete`, {}); }
          else if (e.target.closest('[data-fsave]')) await api('/api/admin/faq', { ...(ed.dataset.fid ? { id: ed.dataset.fid } : {}), q: val('q').value, qHi: val('qHi').value, a: val('a').value, sort: val('sort').value, active: val('active').checked });
          else return;
          toast('Saved'); route();
        } catch (err) { showError($('#ferr'), err); toast(err.message, 4000); }
      };
    },

    // ---------- scans: filters, a summary on top, the table ----------
    async scans(main) {
      const init = linkFilters();
      const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const ago = (d) => new Date(Date.now() + 5.5 * 3600e3 - d * 86400e3).toISOString().slice(0, 10);
      const PRESETS = [['', 'All time'], [`${today}..${today}`, 'Today'], [`${ago(6)}..${today}`, '7 days'], [`${ago(29)}..${today}`, '30 days'], [`${today.slice(0, 8)}01..${today}`, 'This month']];
      main.innerHTML = h('Scans', 'Every scan: who, which product, where, and what happened. Click a row to open the code.', `<a class="btn ghost" id="sxl" href="/api/admin/t/scans/export.xlsx" download>${ic('file-spreadsheet')}Excel</a>`) +
        `<div class="card fbar"><div class="seg" id="spre">${PRESETS.map(([v, l]) => `<button type="button" data-v="${v}" class="${(init.date || '') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
          <select data-f="role" aria-label="Role"><option value="">Everyone</option>${['retailer', 'electrician', 'stockist', 'partner', 'guest'].map((r) => `<option value="${r}" ${init.role === r ? 'selected' : ''}>${roleName(r)}</option>`).join('')}</select>
          <select data-f="result" aria-label="Result"><option value="">Any result</option>${Object.entries(RESULT_LABEL).map(([k, l]) => `<option value="${k}" ${init.result === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <input data-f="product" placeholder="Product" value="${esc(init.product || '')}" aria-label="Product"><input data-f="town" placeholder="Town" value="${esc(init.town || '')}" aria-label="Town">
          <input data-f="district" placeholder="District" value="${esc(init.district || '')}" aria-label="District"><input data-f="member" placeholder="Member" value="${esc(init.member || '')}" aria-label="Member"></div>
        <div id="sgh" class="sg"></div><div id="tt"></div>`;
      const bar = $('.fbar', main);
      const group = async (p) => {
        $('#sxl').href = `/api/admin/t/scans/export.xlsx?${p}`;
        try {
          const { groups: g } = await api(`/api/admin/t/scans/groups?by=result,role,product,town&${p}`);
          const chips = (k, list, lab = (v) => v) => list.map((x) => `<button type="button" class="sgc" data-gk="${k}" data-gv="${esc(x.v)}"><span>${esc(lab(x.v) || '(none)')}</span><b>${N(x.n)}</b></button>`).join('') || '<span class="muted small">—</span>';
          $('#sgh').innerHTML = `<div class="sg-tot"><b>${N(g.total)}</b><span>scans</span></div>
            <div><h4>By result</h4>${chips('result', g.result, (v) => RESULT_LABEL[v] || v)}</div><div><h4>By role</h4>${chips('role', g.role, (v) => roleName(v))}</div>
            <div><h4>Top products</h4>${chips('product', g.product)}</div><div><h4>Top towns</h4>${chips('town', g.town)}</div>`;
        } catch { $('#sgh').innerHTML = ''; }
      };
      const tbl = dataTable($('#tt'), { name: 'scans', label: 'member, code, product, pin', filters: init, storeKey: 'scans-v3', onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; }, onLoad: (r, p) => group(p) });
      const set = (k, v) => { const el = $(`[data-f="${k}"]`, bar); if (el) el.value = v; tbl.setFilter(k, v); };
      $('#spre').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $$('#spre button').forEach((x) => x.classList.toggle('on', x === b)); tbl.setFilter('date', b.dataset.v); };
      bar.onchange = (e) => { const k = e.target.dataset.f; if (k) tbl.setFilter(k, e.target.value.trim()); };
      bar.onkeydown = (e) => { if (e.key === 'Enter' && e.target.dataset.f) tbl.setFilter(e.target.dataset.f, e.target.value.trim()); };
      $('#sgh').onclick = (e) => { const b = e.target.closest('[data-gk]'); if (b) set(b.dataset.gk, b.dataset.gv); };
    },

    // ---------- what we learn: only what has data ----------
    async data(main) {
      const T = [
        ['r_pins', 'Where it is installed', 'when a shop records a sale, or an electrician scans, with a pin code.'],
        ['r_shops', 'Sell-through by shop', 'when cartons are scanned out with Dispatch scan and then scanned at shops.'],
        ['r_electricians', 'Electricians', 'when electricians scan codes.'],
        ['r_fakes', 'Fake codes', 'when someone scans a code we never printed.'],
        ['r_homes', 'Homes', 'when one home registers two or more products.'],
        ['r_failures', 'Complaints by batch', 'when customers raise service requests on registered products.'],
      ];
      const OLD = [['moved', 'Moved between shops', 'when a code dispatched to one shop is scanned by another.'], ['sites', 'Building sites', 'when electricians add sites in their app.']];
      const [totals, olds] = await Promise.all([
        Promise.all(T.map(([n]) => api(`/api/admin/t/${n}?size=25`).then((r) => r.total).catch(() => 0))),
        Promise.all(OLD.map(([n]) => api(`/api/admin/report/${n}`).then((r) => r.data).catch(() => null))),
      ]);
      const has = (d) => (Array.isArray(d) ? d.length : d && Object.values(d).some((v) => Array.isArray(v) && v.length));
      const tabs = [...T.map((x, i) => ({ id: x[0], l: x[1], why: x[2], n: totals[i] })), ...OLD.map((x, i) => ({ id: x[0], l: x[1], why: x[2], n: has(olds[i]) ? 1 : 0, data: olds[i] }))];
      const live = tabs.filter((x) => x.n), wait = tabs.filter((x) => !x.n);
      const pick = live.find((x) => x.id === hashArgs().get('r')) || live[0];
      main.innerHTML = h('What we learn', 'Every scan is a fact no competitor has. These reports read only this server.') +
        (live.length ? `<nav class="tabs">${live.map((x) => `<button data-r="${x.id}" class="${x === pick ? 'on' : ''}">${x.l}${x.id.startsWith('r_') ? ` <em>${N(x.n)}</em>` : ''}</button>`).join('')}</nav><div id="repx"></div><div id="rep"></div>` : '') +
        (wait.length ? `<div class="card soon"><h3>${live.length ? 'More reports appear as data comes in' : 'Reports appear as data comes in'}</h3>${wait.map((x) => `<div class="kv"><span><b>${x.l}</b></span><span class="small muted">Appears ${x.why}</span></div>`).join('')}</div>` : '');
      $('.tabs', main)?.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) location.hash = `data?r=${b.dataset.r}`; });
      if (!pick) return;
      const rep = $('#rep');
      if (pick.id.startsWith('r_')) {
        if (pick.id === 'r_pins') api('/api/admin/report/realSales').then(({ data: d }) => { if (d.dots?.length) $('#repx').innerHTML = `<div class="card"><h3>Installs on the map</h3><p class="small muted">Purple: sales recorded by shops · amber: electrician scans.</p>${dotMap(d.dots)}</div>`; }).catch(() => {});
        dataTable(rep, { name: pick.id, storeKey: `wl-${pick.id}`, empty: `Appears ${pick.why}` });
        return;
      }
      const d = pick.data;
      const bars = (list) => { const mx = Math.max(1, ...list.map((x) => x.n)); return list.map((x) => `<div class="kv"><span>${esc(x.k)}</span><span><i class="minibar" style="width:${Math.round((x.n / mx) * 140)}px"></i>${x.n}</span></div>`).join('') || '<p class="muted">No answers yet.</p>'; };
      if (pick.id === 'moved') rep.innerHTML = table([{ t: 'Code', f: (r) => codeL(r.code) }, { t: 'Product', f: (r) => esc(r.product) }, { t: 'Billed to', f: (r) => esc(r.billedTo) }, { t: 'Scanned by shop', f: (r) => esc(r.scannedLedger || r.scannedBy) }, { t: 'When', f: (r) => dateText(r.at) }], d);
      else if (pick.id === 'sites') rep.innerHTML = table([{ t: 'Site', f: (r) => `<b>${esc(r.name)}</b><div class="small muted">${esc([r.kind, r.stage, r.rooms && `${r.rooms} rooms`].filter(Boolean).join(' · '))}</div>` }, { t: 'Pin', f: (r) => esc(r.pin) }, { t: 'Electrician', f: (r) => `${esc(r.electrician)}<div class="small muted">${esc(r.phone)}</div>` }, { t: 'Added', f: (r) => dateText(r.created_at) }], d);
    },

    // ---------- dispatch scan ----------
    async dispatch(main) {
      let shopKey = null, shop = null; // shop: the picked row, shown above Save
      const codes = [];
      main.innerHTML = h('Dispatch scan', 'Scan cartons as they leave the godown. Each code gets the shop and bill it went to. That is what powers sell-through per shop and catches codes scanned far from where they were sold.') +
        `<div class="grid2" style="align-items:start"><div class="card"><ol class="steps">
          <li><label class="f" for="dq">Shop it is going to</label><input id="dq" placeholder="Search shop, town or phone" autocomplete="off"><div id="dl"></div></li>
          <li><label class="f" for="db">Tally bill number</label><input id="db" placeholder="e.g. SE/2026/4471" maxlength="40"></li>
          <li><label class="f" for="dscan">Scan the codes</label><div class="row" style="gap:8px"><input id="dscan" class="mono grow" placeholder="Click here, then scan with the USB scanner" autocomplete="off"><button class="btn ghost" id="cam" type="button">${ic('camera')}Camera</button></div>
            <p class="small muted" style="margin:6px 0 0">A USB scanner types the code and presses Enter: each one is added below. You can also paste many at once.</p>
            <div id="camwrap" hidden><video id="dv" playsinline muted></video><button class="btn small ghost" id="camstop" type="button">Stop camera</button></div></li></ol>
          <div class="dcodes" id="dcodes"></div>
          <div class="picked none" id="dpick" aria-live="polite">No shop picked yet.</div>
          <div class="row" style="margin-top:10px"><span class="grow" id="dn"><b>0</b> codes</span><button class="btn small ghost" id="dclear" type="button">Clear</button><button class="btn" id="dgo">Save dispatch</button></div><div id="derr"></div></div>
        <div><div id="dres"></div><div class="card flat"><h3>Why this matters</h3><p class="small">When the retailer, then the electrician, then the customer scans a code, we already know which shop and bill it left on. That gives sell-through per shop (What we learn), and a code scanned far from its shop is flagged.</p></div></div></div>`;
      const draw = () => {
        $('#dn').innerHTML = `<b>${N(codes.length)}</b> code${codes.length === 1 ? '' : 's'}`;
        $('#dcodes').innerHTML = codes.slice().reverse().map((c) => `<span class="chip ghost mono">${esc(c)}<button type="button" data-x="${esc(c)}" aria-label="Remove ${esc(c)}">${ic('x')}</button></span>`).join('');
      };
      const add = (raw) => {
        let n = 0;
        for (const part of String(raw).split(/[\s,;]+/)) { const c = normalize(part); if (c.length >= 9 && !codes.includes(c)) { codes.push(c); n++; } }
        if (n) { draw(); navigator.vibrate?.(30); }
        return n;
      };
      const scan = $('#dscan');
      scan.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); if (!add(scan.value) && scan.value.trim()) toast('Not a code, or already in the list.'); scan.value = ''; } };
      scan.onpaste = (e) => { const t = e.clipboardData?.getData('text') || ''; if (/\s/.test(t.trim())) { e.preventDefault(); toast(`${add(t)} codes added`); } };
      $('#dcodes').onclick = (e) => { const b = e.target.closest('[data-x]'); if (!b) return; codes.splice(codes.indexOf(b.dataset.x), 1); draw(); };
      $('#dclear').onclick = () => { codes.length = 0; draw(); scan.focus(); };
      const paintPick = () => {
        const p = $('#dpick'); p.classList.toggle('none', !shop);
        p.innerHTML = shop ? `${ic('store')}<span>Going to <b>${esc(shop.ledger)}</b>${shop.firm || shop.town ? ` <span class="small muted">${esc([shop.firm, shop.town].filter(Boolean).join(' · '))}</span>` : ''}</span>` : 'No shop picked yet.';
      };
      let t; $('#dq').oninput = () => { shopKey = null; shop = null; paintPick(); clearTimeout(t); t = setTimeout(async () => {
        const q = $('#dq').value.trim(); if (!q) { $('#dl').innerHTML = ''; return; }
        let r; try { r = await api(`/api/admin/shops?q=${encodeURIComponent(q)}`); } catch (err) { $('#dl').innerHTML = `<p class="note bad">Shop search failed: ${esc(err.message)}</p>`; return; }
        if ($('#dq').value.trim() !== q) return;
        found = r.rows;
        $('#dl').innerHTML = r.rows.length ? `<div class="choices" style="margin-top:8px">${r.rows.map((s) => `<button type="button" data-k="${esc(s.key)}" class="${s.key === shopKey ? 'on' : ''}">${esc(s.ledger)} <span class="small muted">${esc(s.firm)}${s.town ? ` · ${esc(s.town)}` : ''}</span></button>`).join('')}</div>` : '<p class="note">No shop found.</p>';
      }, 250); };
      let found = [];
      $('#dl').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; shopKey = b.dataset.k; shop = found.find((x) => x.key === shopKey) || { key: shopKey, ledger: b.textContent.trim() }; $$('#dl button').forEach((x) => x.classList.toggle('on', x === b)); paintPick(); $('#db').focus(); };
      // Camera: the browser's own QR reader when it has one, else the bundled jsQR.
      let stream = null;
      const stop = () => { stream?.getTracks().forEach((x) => x.stop()); stream = null; $('#camwrap').hidden = true; };
      $('#camstop').onclick = stop;
      $('#cam').onclick = async () => {
        if (stream) { stop(); return; }
        try {
          if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot open the camera. Use the USB scanner.');
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          const v = $('#dv'); v.srcObject = stream; $('#camwrap').hidden = false; await v.play();
          let read;
          if ('BarcodeDetector' in window) { const det = new window.BarcodeDetector({ formats: ['qr_code'] }); read = async () => (await det.detect(v))[0]?.rawValue; }
          else {
            if (!window.jsQR) await new Promise((ok, bad) => { const s = document.createElement('script'); s.src = '/js/vendor/jsQR.js'; s.onload = ok; s.onerror = bad; document.head.appendChild(s); });
            const cv = document.createElement('canvas'), g = cv.getContext('2d', { willReadFrequently: true });
            read = async () => { if (!v.videoWidth) return null; cv.width = Math.min(640, v.videoWidth); cv.height = Math.round((cv.width / v.videoWidth) * v.videoHeight); g.drawImage(v, 0, 0, cv.width, cv.height); const im = g.getImageData(0, 0, cv.width, cv.height); return window.jsQR(im.data, im.width, im.height)?.data; };
          }
          let busy = false;
          const tick = async () => { if (!stream || !document.body.contains(v)) { stop(); return; } if (!busy) { busy = true; try { const raw = await read(); if (raw) add(raw); } catch { /* next frame */ } busy = false; } setTimeout(tick, 180); };
          tick();
        } catch (e) { stop(); showError($('#derr'), e); }
      };
      $('#dgo').onclick = async () => {
        const go = $('#dgo'); if (go.disabled) return;
        try {
          if (!shopKey || !shop) throw new Error('Pick the shop.');
          if (!codes.length) throw new Error('Scan at least one code.');
          const bill = $('#db').value.trim();
          const yes = await confirmDialog(`Dispatch ${N(codes.length)} code${codes.length === 1 ? '' : 's'}?`, `<div class="preview"><span>Shop</span><b>${esc(shop.ledger)}</b></div>${shop.firm || shop.town ? `<p class="small muted" style="margin:4px 0 0">${esc([shop.firm, shop.town].filter(Boolean).join(' · '))}</p>` : ''}
            <div class="preview"><span>Tally bill</span><b class="mono">${esc(bill || 'none')}</b></div><div class="preview"><span>Codes</span><b>${N(codes.length)}</b></div>
            <p class="note warn-note">A saved dispatch cannot be undone from this screen. Check the shop and the bill.</p>`, { okText: `Yes, dispatch ${N(codes.length)}` });
          if (!yes) return;
          go.disabled = true; go.textContent = 'Saving…';
          const r = await api('/api/admin/dispatch', { shopKey, billNo: bill, codes }).finally(() => { go.disabled = false; go.textContent = 'Save dispatch'; });
          $('#dres').innerHTML = `<div class="card ok-card"><h3>Saved</h3><div class="kv"><span>Dispatched now</span><b>${r.done.length}</b></div>
            ${r.already.length ? `<div class="kv"><span>Already dispatched before</span><b>${r.already.length}</b></div><p class="note">${r.already.slice(0, 8).map((x) => `${esc(x.code)} → ${esc(x.shop)} (bill ${esc(x.bill)})`).join('<br>')}</p>` : ''}
            ${r.unknown.length ? `<div class="kv"><span class="bad">Not our codes</span><b>${r.unknown.length}</b></div><p class="note">${r.unknown.slice(0, 8).map(esc).join(', ')}</p>` : ''}</div>`;
          codes.length = 0; draw(); stop(); scan.focus();
        } catch (e) { showError($('#derr'), e); }
      };
      scan.focus();
    },

    // ---------- boosts: extra points for a time, a place, a member or some products ----------
    async boosts(main) {
      const canEdit = isOwner(), canStop = isAdmin();
      const { rows = [], groups = [], places = [] } = await api('/api/admin/boosts');
      main.innerHTML = h('Boosts', 'Extra points for a while: a happy hour, a bonus in one town, for one shop or electrician, or on some products. A scan that matches gets one bonus line on top of its own points, paid the same way. Dates and hours are India time.',
        canEdit ? `<button class="btn" id="bstnew">${ic('plus')}New boost</button>` : '') +
        (canEdit ? `<div class="card bst-start"><h3>Start from</h3><p class="small muted">One click fills the form. Change anything, then make the boost.</p>
          <div class="choices">${Object.entries(BOOST_STARTERS).map(([k, [icon, name, sub]]) => `<button type="button" data-starter="${k}">${ic(icon)}<span><b>${name}</b><small>${sub}</small></span></button>`).join('')}</div></div>`
          : `<p class="lvl-note">${ic('ban')} Only an owner can make or change boosts.${canStop ? ' You can switch a running one off.' : ''}</p>`) +
        table([
          { t: 'Boost', f: (b) => `<b>${esc(b.name)}</b>` },
          { t: 'Gives', f: (b) => `<b class="nw">${boostGives(b)}</b>` },
          { t: 'Who', f: (b) => `${BOOST_FOR[b.roles || ''] || esc(b.roles)}${b.user_id != null ? `<div class="small">${mem(b.user_id, b.member_name)}</div>` : ''}${b.place ? `<div class="small muted">in ${esc(b.place)}</div>` : ''}` },
          { t: 'Products', f: (b) => (b.product_id != null ? prodL(b.product_id, b.product_name) : b.group_id != null ? esc(b.group_name || 'A group') : '<span class="muted">All that pay points</span>') },
          { t: 'When', f: (b) => { const w = boostWhen(b); return `<span class="nw">${esc(w.d)}</span><div class="small muted">${esc(w.hrs)} · ${esc(w.days)}</div>`; } },
          { t: 'Budget used', num: 1, f: (b) => (b.budget > 0 ? `<span class="nw">${rupees(b.paid)} of ${rupees(b.budget)}</span><div class="bst-bar" title="${Math.min(100, Math.round((b.paid / b.budget) * 100))}% used"><i style="width:${Math.min(100, Math.round((b.paid / b.budget) * 100))}%"></i></div>` : `${rupees(b.paid)}<div class="small muted">no limit</div>`) },
          { t: 'Scans', num: 1, f: (b) => N(b.scans) },
          { t: 'State', f: (b) => { const [c, l] = BOOST_STATE[b.state] || ['ghost', b.state]; return `<span class="chip ${c}">${esc(l)}</span>`; } },
          { t: 'On', f: (b) => `<label class="tg" title="${b.active ? 'On: click to switch off' : 'Off: click to switch on'}"><input type="checkbox" data-on="${b.id}" ${b.active ? 'checked' : ''} ${canEdit || (canStop && b.active) ? '' : 'disabled'} aria-label="${esc(b.name)}: on or off"><span></span></label>` },
          { t: '', f: (b) => (canEdit ? `<button class="btn small ghost" data-edit="${b.id}">${ic('pencil')}Edit</button>` : '') },
        ], rows, canEdit ? 'No boosts yet. Start from a happy hour, a town bonus or a weekend above.' : 'No boosts yet.');
      main.onchange = async (e) => {
        const i = e.target.closest('[data-on]'); if (!i || i.disabled) return;
        i.disabled = true;
        try { await api(`/api/admin/boosts/${i.dataset.on}/on`, { on: i.checked }); toast(i.checked ? 'Boost switched on' : 'Boost switched off'); route(); }
        catch (err) { i.checked = !i.checked; i.disabled = false; toast(`Not changed: ${err.message}`, 6000); }
      };
      if (!canEdit) return;
      const openForm = (b, focus) => {
        const el = dialog(b.id ? `Edit boost: ${b.name}` : 'New boost', boostForm(b, groups, places), {
          okText: b.id ? 'Save boost' : 'Make boost',
          wire: (box) => {
            const v = (k) => $(`[data-b="${k}"]`, box);
            const sync = () => {
              $$('[data-when]', box).forEach((x) => { x.hidden = x.dataset.when !== v('scope').value; });
              $('[data-hrs]', box).hidden = v('hours').value !== 'some';
              const pct = v('kind').value === 'pct';
              $('[data-vl]', box).textContent = pct ? 'Extra % of the points' : 'Extra ₹ a unit';
              $('[data-vhint]', box).textContent = pct ? "100% = double points. Paid on top of the scan's own points." : 'Paid on each scan of a product that pays points, or of the group or product picked below.';
            };
            box.addEventListener('change', sync); sync();
            searchPick(v('member'), (q) => `/api/admin/boosts/members?q=${encodeURIComponent(q)}`, (x) => ({ name: x.label, sub: [roleName(x.role), x.town].filter(Boolean).join(' · ') }));
            searchPick(v('product'), (q) => `/api/admin/products/search?q=${encodeURIComponent(q)}`, (x) => ({ name: x.name, sub: [x.item_code, x.category].filter(Boolean).join(' · ') }));
            if (focus) setTimeout(() => v(focus)?.focus(), 60);
          },
          ok: async (box) => {
            const v = (k) => $(`[data-b="${k}"]`, box);
            const scope = v('scope').value, member = v('member'), prod = v('product');
            if (member.value.trim() && !member.dataset.id) throw new Error('Pick the shop or electrician from the list, or empty that box.');
            if (scope === 'group' && !v('groupId').value) throw new Error('Pick the group.');
            if (scope === 'product' && !prod.dataset.id) throw new Error('Pick the product from the list.');
            const some = v('hours').value === 'some';
            await api('/api/admin/boosts', {
              ...(b.id ? { id: b.id } : {}),
              name: v('name').value, kind: v('kind').value, value: v('value').value, roles: v('roles').value, place: v('place').value,
              userId: member.value.trim() ? member.dataset.id : '', groupId: scope === 'group' ? v('groupId').value : '', productId: scope === 'product' ? prod.dataset.id : '',
              startsOn: v('startsOn').value, endsOn: v('endsOn').value, fromHour: some ? v('fromHour').value : '', toHour: some ? v('toHour').value : '',
              days: $$('[data-day]:checked', box).map((x) => x.dataset.day).join(','), budget: v('budget').value || 0, active: v('active').checked,
            });
            toast(b.id ? 'Boost saved' : 'Boost made'); route();
          },
        });
        el.classList.add('bst-dlg');
      };
      main.onclick = (e) => {
        const s = e.target.closest('[data-starter]'); if (s) { const k = s.dataset.starter; openForm(BOOST_STARTERS[k][3](), k === 'town' ? 'place' : null); return; }
        if (e.target.closest('#bstnew')) { openForm({ kind: 'pct', starts_on: istDay(), ends_on: istDay(6), budget: 0, active: 1 }); return; }
        const ed = e.target.closest('[data-edit]'); if (ed) { const b = rows.find((x) => String(x.id) === ed.dataset.edit); if (b) openForm(b); }
      };
    },
  };
}
