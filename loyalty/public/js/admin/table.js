// The admin DataTable: one list component over /api/admin/t/<name>.
// Search, filter chips with a filter popover, click-to-sort, a column picker
// (kept per table in this browser), page sizes, a totals row, row click, and
// Excel / CSV export with the same filters.
import { esc } from '../app.js';
import { ic } from './icons.js';

const SIZES = [25, 50, 100, 500];
const NUM = new Set(['int', 'money', 'points']);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const N = (v, d = 0) => Number(v).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
const day = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s || ''); return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : esc(s); };
const time = (s) => { const m = /\d{2}:\d{2}/.exec(String(s).slice(10)); return m ? m[0] : ''; };
const OK = new Set(['approved', 'paid', 'available', 'dispatched', 'Yes', 'Verified', 'Approved', 'earned', 'cleared', 'answered', 'registered', 'warranty']);
const WARN = new Set(['pending', 'requested', 'waiting', 'held', 'new', 'open', 'Pending', 'sent_to_service', 'gift']);
const BAD = new Set(['rejected', 'blocked', 'void', 'confirmed', 'counterfeit', 'Rejected', 'unknown']);
export const tone = (v) => (OK.has(v) ? 'ok' : WARN.has(v) ? 'warn' : BAD.has(v) ? 'bad' : '');
const labelOf = (c, v) => (c.labels && c.labels[v] !== undefined ? c.labels[v] : v);
const pretty = (s) => String(s).replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());

export function cellHTML(c, v) {
  if (v === null || v === undefined || v === '') return '<span class="nil">—</span>';
  switch (c.type) {
    case 'money': return `₹${N(v, Number(v) % 1 ? 2 : 0)}`;
    case 'points': return Number(v) === 0 ? '<span class="nil">0</span>' : Number(v) < 0 ? `<span class="neg">−${N(-v)}</span>` : N(v);
    case 'int': return N(v);
    case 'date': return day(v);
    case 'datetime': return `${day(v)} <span class="t-time">${time(v)}</span>`;
    case 'chip': return `<span class="chip ${tone(v)}">${esc(pretty(labelOf(c, v)))}</span>`;
    case 'phone': return `<span class="tnum">${esc(v)}</span>`;
    default: return `<span class="clip" title="${esc(v)}">${esc(v)}</span>`;
  }
}

// Circulation: a column with link [page, key] opens that row's own admin page.
export function linked(c, row, html) {
  const id = c.link && row[c.link[1]];
  if (id === null || id === undefined || id === '' || row[c.key] === '' || row[c.key] === null) return html;
  return `<a class="lnk" href="#${c.link[0]}/${encodeURIComponent(id)}">${html}</a>`;
}

// Last n days, this month, this financial year (India: April to March).
function presets() {
  const now = new Date(Date.now() + 5.5 * 3600e3), iso = (d) => d.toISOString().slice(0, 10);
  const back = (n) => iso(new Date(now.getTime() - n * 86400e3));
  const fy = now.getUTCMonth() >= 3 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  return [['Today', iso(now), iso(now)], ['7 days', back(6), iso(now)], ['30 days', back(29), iso(now)],
    ['This month', `${iso(now).slice(0, 8)}01`, iso(now)], ['This FY', `${fy}-04-01`, iso(now)], ['Last FY', `${fy - 1}-04-01`, `${fy}-03-31`]];
}

/**
 * dataTable(el, { name, filters, fixed (always on, no chip), q, onRow(row), cells: {key: row => html}, actions: row => html, empty, compact })
 * Returns { reload(), setFilter(key, value), state }.
 */
// The page's own list keeps its search, filters, sort and page in the link
// (#members?q=ravi&f.status=approved&sort=created&dir=asc&page=2), so Back and
// reload bring the same view. Tables inside a page (fixed filters) do not.
const TABLE_ARGS = (k) => k === 'q' || k === 'sort' || k === 'dir' || k === 'page' || k.startsWith('f.');
const hashBase = () => location.hash.split('?')[0];
const hashArgs = () => new URLSearchParams(location.hash.split('?')[1] || '');

export function dataTable(el, opts) {
  const key = `loy.dt.${opts.storeKey || opts.name}`;
  const saved = store.get(key) || {};
  const inLink = !opts.fixed && opts.link !== false, base = hashBase(), ha = hashArgs();
  if (inLink) {
    if (opts.q === undefined && ha.get('q')) opts = { ...opts, q: ha.get('q') };
    if (!opts.sort && ha.get('sort')) opts = { ...opts, sort: ha.get('sort'), dir: ha.get('dir') === 'asc' ? 'asc' : 'desc' };
    if (opts.filters === undefined) { const fl = {}; for (const [k, v] of ha) if (k.startsWith('f.')) fl[k.slice(2)] = v; opts = { ...opts, filters: fl }; }
  }
  const st = { q: opts.q || '', sort: opts.sort || '', dir: opts.dir || '', page: inLink ? Math.max(1, Math.round(+ha.get('page') || 1)) : 1, size: SIZES.includes(saved.size) ? saved.size : (opts.size || 50), filters: { ...(opts.filters || {}) }, fixed: { ...(opts.fixed || {}) }, cols: saved.cols || opts.cols || null };
  let meta = null, last = null, seq = 0;
  el.classList.add('dt');
  el.innerHTML = `<div class="dt-bar">
      <label class="dt-search">${ic('search')}<input type="search" placeholder="Search ${esc(opts.label || 'this list')}" value="${esc(st.q)}" aria-label="Search"></label>
      <button type="button" class="btn ghost" data-dt="filter">${ic('funnel')}Filter</button>
      <div class="dt-chips"></div><span class="grow"></span>
      <span class="dt-count muted"></span>
      <button type="button" class="btn ghost" data-dt="cols">${ic('columns-3')}Columns</button>
      <button type="button" class="btn ghost" data-dt="export">${ic('download')}Export${ic('chevron-down', 'sm')}</button>
    </div>
    <div class="dt-wrap${opts.compact ? ' compact' : ''}"><table class="dt-t"><thead></thead><tbody></tbody><tfoot></tfoot></table></div>
    <div class="dt-foot"><label class="muted">Rows <select data-dt="size">${SIZES.map((s) => `<option ${s === st.size ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
      <span class="grow"></span><span class="dt-range tnum muted"></span>
      <button type="button" class="btn ghost icon" data-dt="prev" aria-label="Previous page">${ic('chevron-left')}</button>
      <button type="button" class="btn ghost icon" data-dt="next" aria-label="Next page">${ic('chevron-right')}</button></div>
    <div class="pop" hidden></div>`;
  const $ = (s) => el.querySelector(s);
  const pop = $('.pop');

  const visible = () => {
    const all = meta.columns.filter((c) => !c.internal);
    if (st.cols) { const v = st.cols.map((k) => all.find((c) => c.key === k)).filter(Boolean); if (v.length) return v; }
    return all.filter((c) => !c.hidden);
  };
  const params = (extra = {}) => {
    const p = new URLSearchParams();
    if (st.q) p.set('q', st.q);
    if (st.sort) { p.set('sort', st.sort); p.set('dir', st.dir || 'desc'); }
    for (const [k, v] of Object.entries({ ...st.filters, ...st.fixed })) if (v !== '' && v != null) p.set(`f.${k}`, v);
    for (const [k, v] of Object.entries(extra)) p.set(k, v);
    return p;
  };

  function skeleton() {
    const n = meta ? visible().length + (opts.actions ? 1 : 0) : 6;
    $('tbody').innerHTML = Array.from({ length: 8 }, () => `<tr class="sk">${Array.from({ length: n }, (_, i) => `<td><i style="width:${40 + ((i * 37) % 45)}%"></i></td>`).join('')}</tr>`).join('');
  }
  function head() {
    const cols = visible();
    $('thead').innerHTML = `<tr>${cols.map((c) => {
      const on = last && last.sort === c.key;
      return `<th class="${NUM.has(c.type) ? 'num' : ''} ${c.sortable ? 'sort' : ''} ${on ? 'on' : ''}" data-k="${c.key}" ${on ? `aria-sort="${last.dir === 'asc' ? 'ascending' : 'descending'}"` : ''}>
        <span>${esc(c.label)}${c.sortable ? (on ? ic(last.dir === 'asc' ? 'arrow-up' : 'arrow-down', 'sm') : ic('chevrons-up-down', 'sm ghosted')) : ''}</span></th>`;
    }).join('')}${opts.actions ? '<th class="act"></th>' : ''}</tr>`;
  }
  function chips() {
    const by = Object.fromEntries(meta.columns.map((c) => [c.key, c]));
    $('.dt-chips').innerHTML = Object.entries(st.filters).filter(([, v]) => v !== '' && v != null).map(([k, v]) => {
      const c = by[k]; if (!c) return '';
      let shown = String(v);
      if (c.filter === 'select') shown = shown.split(',').map((x) => pretty(labelOf(c, x))).join(', ');
      if (c.filter === 'daterange' || (c.filter === 'number' && shown.includes('..'))) { const [a, b] = shown.split('..'); shown = c.filter === 'daterange' ? `${a ? day(a) : '…'} – ${b ? day(b) : '…'}` : `${a || '…'} – ${b || '…'}`; }
      return `<span class="fchip" data-edit="${k}"><b>${esc(c.label)}</b> ${esc(shown)}<button type="button" data-rm="${k}" aria-label="Remove filter">${ic('x', 'sm')}</button></span>`;
    }).join('') + (Object.values(st.filters).some((v) => v !== '' && v != null) ? '<button type="button" class="linkish" data-dt="clear">Clear all</button>' : '');
  }
  function body(r) {
    const cols = visible(), span = cols.length + (opts.actions ? 1 : 0);
    if (!r.rows.length) {
      const has = st.q || Object.values(st.filters).some((v) => v !== '' && v != null);
      $('tbody').innerHTML = `<tr class="none"><td colspan="${span}"><div class="empty-state">${ic('inbox')}<b>${has ? 'No rows match' : esc(opts.empty || 'Nothing here yet')}</b>${has ? '<span>Try fewer filters or another word.</span><button type="button" class="btn ghost" data-dt="clear">Clear filters</button>' : ''}</div></td></tr>`;
      $('tfoot').innerHTML = '';
      return;
    }
    $('tbody').innerHTML = r.rows.map((row, i) => `<tr data-i="${i}" class="${opts.onRow ? 'click' : ''}">${cols.map((c) => `<td class="${NUM.has(c.type) ? 'num' : ''} ty-${c.type}">${opts.cells?.[c.key] ? opts.cells[c.key](row) : linked(c, row, cellHTML(c, row[c.key]))}</td>`).join('')}${opts.actions ? `<td class="act">${opts.actions(row) || ''}</td>` : ''}</tr>`).join('');
    const tot = cols.some((c) => c.total && r.totals[c.key] !== undefined);
    $('tfoot').innerHTML = tot ? `<tr>${cols.map((c, i) => `<td class="${NUM.has(c.type) ? 'num' : ''}">${c.total && r.totals[c.key] !== undefined ? cellHTML(c, r.totals[c.key]) : i === 0 ? `Total${r.pages > 1 ? ' (all pages)' : ''}` : ''}</td>`).join('')}${opts.actions ? '<td></td>' : ''}</tr>` : '';
  }
  function foot(r) {
    const a = r.total ? (r.page - 1) * r.size + 1 : 0, b = Math.min(r.total, r.page * r.size);
    $('.dt-range').textContent = r.total ? `${N(a)}–${N(b)} of ${N(r.total)}` : '0 rows';
    $('.dt-count').textContent = '';
    $('[data-dt="prev"]').disabled = r.page <= 1;
    $('[data-dt="next"]').disabled = r.page >= r.pages;
  }

  // Write the view back into the link without a new history step. Other args (tab, show ...) stay.
  function toLink() {
    if (hashBase() !== base || !document.body.contains(el)) return;
    const p = new URLSearchParams();
    for (const [k, v] of hashArgs()) if (!TABLE_ARGS(k)) p.append(k, v);
    if (st.q) p.set('q', st.q);
    for (const [k, v] of Object.entries(st.filters)) if (v !== '' && v != null) p.set(`f.${k}`, v);
    if (st.sort) { p.set('sort', st.sort); p.set('dir', st.dir || 'desc'); }
    if (st.page > 1) p.set('page', st.page);
    const next = `${base}${p.toString() ? `?${p}` : ''}`;
    if (next !== location.hash) { try { history.replaceState(history.state, '', next); } catch { /* sandboxed */ } }
  }
  async function load() {
    const my = ++seq;
    el.classList.add('loading');
    if (!last) skeleton();
    try {
      const r = await fetch(`/api/admin/t/${opts.name}?${params({ page: st.page, size: st.size })}`, { credentials: 'same-origin' }).then((x) => x.json());
      if (my !== seq) return;
      if (!r.ok) throw new Error(r.error || 'Could not load');
      meta = r; last = r; st.page = r.page;
      head(); chips(); body(r); foot(r);
      if (inLink) toLink();
      opts.onLoad?.(r, params());
    } catch (e) {
      $('tbody').innerHTML = `<tr class="none"><td colspan="20"><div class="empty-state bad">${ic('x')}<b>${esc(e.message)}</b></div></td></tr>`;
    } finally { if (my === seq) el.classList.remove('loading'); }
  }

  // ---------- popovers ----------
  const close = () => { pop.hidden = true; pop.innerHTML = ''; pop.dataset.kind = ''; };
  const place = (btn) => {
    const b = btn.getBoundingClientRect(), box = el.getBoundingClientRect();
    pop.style.top = `${b.bottom - box.top + 6}px`;
    const left = b.left - box.left, w = pop.offsetWidth || 300;
    pop.style.left = `${Math.max(0, Math.min(left, box.width - w))}px`;
  };
  function editor(c) {
    const v = st.filters[c.key] || '';
    if (c.filter === 'select') {
      const on = new Set(String(v).split(',').filter(Boolean));
      return `<div class="opts">${(c.options || []).map((o) => `<label class="opt"><input type="checkbox" value="${esc(o)}" ${on.has(o) ? 'checked' : ''}><span>${esc(pretty(labelOf(c, o === '(none)' ? o : o)))}</span></label>`).join('') || '<p class="muted">No values yet.</p>'}</div>`;
    }
    if (c.filter === 'daterange') {
      const [a = '', b = ''] = String(v).split('..');
      return `<div class="presets">${presets().map(([l, x, y]) => `<button type="button" class="pchip" data-from="${x}" data-to="${y}">${l}</button>`).join('')}</div>
        <div class="two"><label>From<input type="date" data-f="from" value="${esc(a)}"></label><label>To<input type="date" data-f="to" value="${esc(b)}"></label></div>`;
    }
    if (c.filter === 'number') {
      const [a = '', b = ''] = String(v).includes('..') ? String(v).split('..') : [v, v];
      return `<div class="two"><label>At least<input type="number" data-f="from" value="${esc(a)}"></label><label>At most<input type="number" data-f="to" value="${esc(b)}"></label></div>`;
    }
    return `<input type="text" data-f="text" value="${esc(v)}" placeholder="Contains…">`;
  }
  function openFilter(btn, pick) {
    const fcols = meta.columns.filter((c) => c.filter && !c.internal);
    const cur = fcols.find((c) => c.key === pick) || fcols[0];
    pop.dataset.kind = 'filter';
    pop.innerHTML = `<div class="pop-h"><b>Filter</b><select data-p="col" aria-label="Column">${fcols.map((c) => `<option value="${c.key}" ${c === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
      <div class="pop-b">${editor(cur)}</div>
      <div class="pop-f"><button type="button" class="btn ghost" data-p="cancel">Cancel</button><button type="button" class="btn" data-p="apply">Apply</button></div>`;
    pop.hidden = false; place(btn);
    pop.querySelector('[data-p="col"]').onchange = (e) => { pop.querySelector('.pop-b').innerHTML = editor(fcols.find((c) => c.key === e.target.value)); };
    pop.querySelector('input[type="text"]')?.focus();
  }
  function applyFilter() {
    const c = meta.columns.find((x) => x.key === pop.querySelector('[data-p="col"]').value);
    let v = '';
    if (c.filter === 'select') v = [...pop.querySelectorAll('.opts input:checked')].map((i) => i.value).join(',');
    else if (c.filter === 'text') v = pop.querySelector('[data-f="text"]').value.trim();
    else { const a = pop.querySelector('[data-f="from"]').value, b = pop.querySelector('[data-f="to"]').value; v = a || b ? `${a}..${b}` : ''; }
    st.filters[c.key] = v; st.page = 1; close(); load();
  }
  function openCols(btn) {
    const all = meta.columns.filter((c) => !c.internal), on = new Set(visible().map((c) => c.key));
    pop.dataset.kind = 'cols';
    pop.innerHTML = `<div class="pop-h"><b>Columns</b><button type="button" class="linkish" data-p="reset">Reset</button></div>
      <div class="pop-b opts cols">${all.map((c) => `<label class="opt"><input type="checkbox" value="${c.key}" ${on.has(c.key) ? 'checked' : ''}><span>${esc(c.label)}</span></label>`).join('')}</div>`;
    pop.hidden = false; place(btn);
  }
  function openExport(btn) {
    pop.dataset.kind = 'export';
    const n = last ? N(last.total) : '';
    pop.innerHTML = `<div class="pop-b menu">
      <a href="/api/admin/t/${opts.name}/export.xlsx?${params({ cols: visible().map((c) => c.key).join(',') })}" download>${ic('file-spreadsheet')}<span><b>Excel (.xlsx)</b><small>${n} rows, these filters, formatted with totals</small></span></a>
      <a href="/api/admin/t/${opts.name}/export.csv?${params({ cols: visible().map((c) => c.key).join(',') })}" download>${ic('file-text')}<span><b>CSV</b><small>Plain text, opens in Excel or Tally import</small></span></a></div>`;
    pop.hidden = false; place(btn);
  }

  el.addEventListener('click', (e) => {
    const t = e.target;
    const rm = t.closest('[data-rm]');
    if (rm) { delete st.filters[rm.dataset.rm]; st.page = 1; load(); return; }
    const ed = t.closest('[data-edit]');
    if (ed) { openFilter(ed, ed.dataset.edit); return; }
    const pchip = t.closest('.pchip');
    if (pchip) { pop.querySelector('[data-f="from"]').value = pchip.dataset.from; pop.querySelector('[data-f="to"]').value = pchip.dataset.to; return; }
    const p = t.closest('[data-p]');
    if (p) {
      if (p.dataset.p === 'apply') applyFilter();
      else if (p.dataset.p === 'cancel') close();
      else if (p.dataset.p === 'reset') { st.cols = opts.cols || null; store.set(key, { size: st.size }); close(); head(); body(last); }
      return;
    }
    const b = t.closest('[data-dt]');
    if (b) {
      const k = b.dataset.dt;
      if (k === 'size') return;
      if (!meta && k !== 'clear') return;
      if (['filter', 'cols', 'export'].includes(k)) { if (!pop.hidden && pop.dataset.kind === k) close(); else ({ filter: openFilter, cols: openCols, export: openExport })[k](b); return; }
      if (k === 'clear') { st.filters = {}; st.q = ''; $('.dt-search input').value = ''; st.page = 1; load(); }
      if (k === 'prev' && st.page > 1) { st.page--; load(); }
      if (k === 'next' && last && st.page < last.pages) { st.page++; load(); }
      return;
    }
    const th = t.closest('th.sort');
    if (th) { const k = th.dataset.k; st.dir = last.sort === k && last.dir === 'desc' ? 'asc' : 'desc'; st.sort = k; st.page = 1; load(); return; }
    if (t.closest('.pop a')) { setTimeout(close, 50); return; }
    if (t.closest('a, button, input, select, textarea, label')) return;
    const tr = t.closest('tbody tr[data-i]');
    if (tr && opts.onRow) opts.onRow(last.rows[+tr.dataset.i]);
  });
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-dt="size"]')) { st.size = +e.target.value; st.page = 1; store.set(key, { ...(store.get(key) || {}), size: st.size }); load(); }
    if (e.target.closest('.pop .cols')) {
      const keys = [...pop.querySelectorAll('.cols input:checked')].map((i) => i.value);
      if (!keys.length) { e.target.checked = true; return; }
      st.cols = keys; store.set(key, { ...(store.get(key) || {}), cols: keys }); head(); body(last);
    }
  });
  let tm; $('.dt-search input').addEventListener('input', (e) => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value.trim(); st.page = 1; load(); }, 250); });
  const outside = (e) => { if (!el.isConnected) { document.removeEventListener('mousedown', outside); return; } if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-dt],[data-edit]')) close(); };
  document.addEventListener('mousedown', outside);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) close(); });

  load();
  return { reload: load, setFilter(k, v) { st.filters[k] = v; st.page = 1; load(); }, state: st };
}
