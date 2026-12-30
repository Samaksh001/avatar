import { $, $$, api, me, esc, rupees, dateText, toast, showError, roleName, logo, LOOKS, shrink } from './app.js';
import { normalize } from './codeText.js';
import { ic } from './admin/icons.js';
import { dataTable, cellHTML, tone } from './admin/table.js';
import { memberPage, dialog, confirmDialog } from './admin/member.js';
import { v3Pages } from './admin/v3.js';
import { gapPages } from './admin/gaps.js';
import { productPages } from './admin/products.js';

const { user } = await me().catch(() => ({ user: null }));
if (!user) location.replace('/login?next=/admin');
else if (!['admin', 'godown'].includes(user.role)) { document.body.innerHTML = '<main class="wrap"><div class="card" style="margin-top:40px"><h2>Admins only</h2><p class="muted">This page is for %FIRM% staff.</p><a class="btn" href="/">Go home</a></div></main>'; }
else queueMicrotask(() => start()); // after the menu and pages below are defined

const isAdmin = () => user.role === 'admin';
const isOwner = () => isAdmin() && String(user.adminLevel || user.admin_level || 'owner') !== 'staff';
const HOME = () => (isAdmin() ? 'today' : 'dispatch');
const GODOWN_PAGES = ['codes', 'dispatch', 'batch'];
const ownerOnly = (what) => `<p class="lvl-note">${ic('ban')} Only the owner can ${what}.</p>`;
// [id, label, icon, waiting-count key]
const NAV = [
  ['Run', [['today', 'Overview', 'layout-dashboard'], ['approvals', 'Approvals', 'user-check', 'approvals'], ['payouts', 'Payouts', 'banknote', 'payouts'], ['gifts', 'Gifts', 'gift', 'gifts'], ['flags', 'Checks', 'shield-x', 'flags'], ['complaints', 'Help desk', 'life-buoy', 'complaints']]],
  ['Members', [['members', 'Members', 'users'], ['distributors', 'Distributors', 'store'], ['kyc', 'KYC queue', 'id-card', 'kyc'], ['transactions', 'Transactions', 'arrow-left-right'], ['redemptions', 'Redemptions', 'wallet']]],
  ['Reports', [['scans', 'Scans', 'scan-line'], ['warranties', 'Sales & warranty', 'shield-check'], ['data', 'What we learn', 'lightbulb'], ['audit', 'Audit log', 'scroll-text']]],
  ['Products', [['codes', 'Codes & labels', 'package'], ['codelist', 'Codes', 'qr-code'], ['dispatch', 'Dispatch scan', 'truck'], ['products', 'Products', 'boxes'], ['groups', 'Groups', 'layers'], ['catalogue', 'Catalogue & videos', 'book-open']]],
  ['Talk', [['notices', 'Announcements', 'megaphone'], ['banners', 'Banners', 'image']]],
  ['Setup', [['settings', 'Rules', 'sliders-horizontal'], ['boosts', 'Boosts', 'zap'], ['sms', 'Sign-in codes', 'smartphone']]],
];
const ALIAS = { people: 'members', claims: 'today', claimlist: 'today' };
let counts = {};

function start() {
  $('#app').innerHTML = `<div class="admin-shell"><div class="mbar" id="mbar"></div><div class="side-dim" id="sideDim"></div><aside class="side" id="side"></aside><main class="main" id="main"></main></div>`;
  window.onhashchange = route;
  $('#sideDim').onclick = () => menu(false);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.on) menu(false); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { const i = $('#sideq'); if (i) { e.preventDefault(); i.focus(); i.select(); } } });
  refreshCounts().then(route);
}
async function refreshCounts() {
  if (!isAdmin()) return;
  try { const o = await api('/api/admin/overview'); counts = o.waiting; } catch { }
}
// The slide-in menu on a phone or tablet (a wide screen always shows it).
function menu(open) {
  menu.on = open;
  $('.admin-shell').classList.toggle('menu-open', open);
  const b = $('#mbar button'); if (b) { b.setAttribute('aria-expanded', String(open)); if (!open && document.activeElement?.closest('#side')) b.focus(); }
  if (open) setTimeout(() => $('#side button.on')?.focus(), 60);
}
function side(active) {
  const waiting = Object.values(counts || {}).reduce((s, n) => s + (Number(n) || 0), 0);
  $('#mbar').innerHTML = `<button type="button" aria-label="Menu${waiting ? `, ${waiting} waiting` : ''}" aria-expanded="false" aria-controls="side">${ic('menu')}${waiting ? `<em>${waiting > 99 ? '99+' : waiting}</em>` : ''}</button><b>%APP% Loyalty</b>`;
  $('#mbar button').onclick = () => menu(!menu.on);
  menu(false);
  const allowed = isAdmin() ? null : GODOWN_PAGES;
  const initials = (user.name || roleName(user.role)).split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  $('#side').innerHTML = `<a class="brand" href="/">${logo()}<small class="lbl">Loyalty admin</small></a>` +
    (isAdmin() ? `<label class="side-search">${ic('search')}<input id="sideq" type="search" placeholder="Find a member" aria-label="Find a member"><kbd>Ctrl K</kbd></label>` : '') +
    NAV.map(([g, items]) => {
      const vis = items.filter(([id]) => !allowed || allowed.includes(id));
      return vis.length ? `<div class="group">${g}</div>` + vis.map(([id, label, icon, c]) => `<button data-go="${id}" class="${id === active ? 'on' : ''}" ${id === active ? 'aria-current="page"' : ''}>${ic(icon)}<span>${label}</span>${c && counts[c] ? `<span class="count">${counts[c]}</span>` : ''}</button>`).join('') : '';
    }).join('') + `<div class="who"><span class="av">${esc(initials)}</span><span class="nm">${esc(user.name || roleName(user.role))}<small>${esc(roleName(user.role))}${isAdmin() && !isOwner() ? ' · staff' : ''}</small></span><button data-out title="Sign out" aria-label="Sign out">${ic('log-out')}</button></div>`;
  $('#side').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.out !== undefined) { await api('/api/logout', {}); location.href = '/'; return; }
    menu(false);
    location.hash = b.dataset.go;
  };
  const sq = $('#sideq');
  if (sq) sq.onkeydown = (e) => { if (e.key === 'Enter') { location.hash = `members?q=${encodeURIComponent(sq.value.trim())}`; sq.blur(); } };
}
// Pages that open one thing (a member, a code ...) and where their trail starts
// when opened straight from a link.
const DETAIL = { member: ['members', 'Members'], code: ['codelist', 'Codes'], product: ['products', 'Products'], batch: ['codes', 'Codes & labels'], shop: ['members', 'Members'] };
const FLAG_KINDS = {
  counterfeit: ['Code we never made', 'The code is not in any batch we printed: possibly a copied label.'],
  two_cities: ['Same code far apart', 'One code was scanned more than 100 km apart: possibly a copied label.'],
  cap: ['Too many scans in a day', 'More scans in one day than the daily limit in Rules. The extra points wait here.'],
  inside_shop: ['Electrician scan inside a shop', 'The electrician scanned at a shop, not at a site. Paid when the shop records the sale.'],
  no_location: ['Scan with no clear location', 'The phone sent no location, or one too rough to tell a shop from a site (Rules: GPS accuracy).'],
  many_fast: ['Many scans fast', 'Many scans in a few minutes from one member.'],
  same_person: ['Shop and electrician look like one person', "Same mobile or PAN on the shop and the electrician, or the sale went to the electrician's own number."],
  same_pan: ['Same PAN on a shop and an electrician', 'A shop account and an electrician account carry one PAN. Their points wait here.'],
  customer_limit: ['Too many units to one customer', 'A shop tried to sell more units to one customer number in a day than Rules allow. The sale was refused.'],
  sold_twice: ['Same unit sold again', 'A shop tried to record a sale for a unit that was already sold.'],
  not_dispatched: ['Not billed to any shop yet', 'Tally does not show this unit billed to any shop yet. The points wait until it is.'],
  shop_unmatched: ['Shop not matched to Tally', 'The shop is not linked to its Tally ledger yet, so the bill cannot be checked. Link it on the member page.'],
  other_firm: ['Billed in the other firm', "The unit was billed to this shop's ledger in the other firm."],
  via_distributor: ['Billed to a distributor', 'The unit was billed to a distributor, not to this shop.'],
};
const NAV_LABEL = Object.fromEntries(NAV.flatMap(([, items]) => items.map(([id, l]) => [id, l])));
let trail = []; try { trail = JSON.parse(sessionStorage.getItem('adm-trail') || '[]'); } catch { /* none */ }
const keep = () => { try { sessionStorage.setItem('adm-trail', JSON.stringify(trail)); } catch { /* private mode */ } };
function track(page, key) {
  if (!DETAIL[page]) { trail = [{ k: key.split('?')[0] === page ? key : page, l: NAV_LABEL[page] || page }]; keep(); return; }
  const at = trail.findIndex((t) => t.k.split('?')[0] === key.split('?')[0]);
  if (at >= 0) trail = trail.slice(0, at + 1); else trail.push({ k: key, l: '…' });
  if (trail.length === 1 || !trail.length) trail.unshift({ k: DETAIL[page][0], l: DETAIL[page][1] });
  if (trail.length > 7) trail = [trail[0], ...trail.slice(-6)];
  keep();
}
// "Members › Ramesh › Code ABC123": the pages you came through, then this one.
function crumb(label) {
  if (trail.length) trail[trail.length - 1].l = String(label).slice(0, 60);
  keep();
  return trail.slice(0, -1).map((t) => `<a href="#${esc(t.k)}">${esc(t.l)}</a>`).join(' › ') + (trail.length > 1 ? ' › ' : '') + `<span>${esc(label)}</span>`;
}
let routeSeq = 0;
async function route() {
  let full = location.hash.slice(1) || HOME();
  let [id, ...rest] = full.split('?')[0].split('/');
  let page = ALIAS[id] || id;
  if (!PAGES[page] || (!isAdmin() && !GODOWN_PAGES.includes(page))) { full = HOME(); id = page = full; rest = []; history.replaceState(null, '', `#${full}`); }
  const arg = rest.join('/');
  const navId = DETAIL[page] ? (trail.find((t) => NAV_LABEL[t.k.split('?')[0]])?.k.split('?')[0] || DETAIL[page][0]) : page;
  track(page, full);
  side(navId);
  // A fresh <main> each time: a slow page that finishes late writes into the old,
  // detached one and never over the page the user is on now.
  const my = ++routeSeq;
  const old = $('#main'); const main = old.cloneNode(false); old.replaceWith(main);
  main.innerHTML = '<p class="loading-page">Loading…</p>';
  window.scrollTo(0, 0);
  try { await PAGES[page](main, arg); } catch (e) { if (my === routeSeq) showError(main, e); }
}
// The page header bar: title, what the page is for, actions on the right.
const h = (title, sub = '', actions = '', crumb = '') => `<header class="ph"><div>${crumb ? `<div class="crumb">${crumb}</div>` : ''}<h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div>${actions ? `<div class="ph-act">${actions}</div>` : ''}</header>`;
const hashArgs = () => new URLSearchParams(location.hash.split('?')[1] || '');
// Filters handed in the link (#transactions?f.role=retailer&q=ravi).
const linkFilters = () => { const f = {}; for (const [k, v] of hashArgs()) if (k.startsWith('f.')) f[k.slice(2)] = v; return f; };
const table = (cols, rows, empty = 'Nothing here yet.') => rows.length
  ? `<div class="tw${cols.length > 3 ? ' stk' : ''}"><table class="t"><thead><tr>${cols.map((c) => `<th class="${c.num ? 'num' : ''}">${c.t}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${cols.map((c) => `<td class="${c.num ? 'num' : ''}" data-l="${esc(String(c.t).replace(/<[^>]*>/g, ''))}"><div>${c.f(r) ?? ''}</div></td>`).join('')}</tr>`).join('')}</tbody></table></div>`
  : `<div class="card empty">${empty}</div>`;

const testLine = (t) => (!t ? 'Not run yet' : `${esc({ processed: 'Paid', processing: 'Being processed', queued: 'Waiting for test balance', reversed: 'Sent back', failed: 'Failed', sending: 'Sending', unknown: 'No clear answer' }[t.status] || t.status)}${t.message ? `: ${esc(t.message)}` : ''} · webhook ${t.hookAt ? 'arrived' : 'not arrived yet'}`);
let rzpOpen = false; // stays open while the page redraws
async function rzpCard(box) {
  let c; try { c = await api('/api/admin/razorpayx'); } catch { box.innerHTML = ''; return; }
  const chip = !c.on ? '<span class="chip ghost">Off</span>' : c.mode === 'live' ? '<span class="chip ok">Live</span>' : '<span class="chip warn">Test</span>';
  box.innerHTML = `<details class="card"${rzpOpen ? ' open' : ''}><summary><b>RazorpayX payouts</b> ${chip} <span class="small muted">${c.on ? (c.mode === 'live' ? 'Pay goes straight from your RazorpayX account' : 'No real money moves') : 'Pay from the app once you add your RazorpayX keys'}</span></summary>
    <div class="grid2" style="margin-top:12px"><div><label class="f" for="hm">Key ID</label><input id="hm" maxlength="40" autocomplete="off" placeholder="rzp_test_..." value="${esc(c.keyId)}"></div>
    <div><label class="f" for="hk">Key Secret ${c.hasSecret ? '<span class="chip ok">saved</span>' : ''}</label><input id="hk" type="password" maxlength="100" autocomplete="new-password" placeholder="${c.hasSecret ? 'Type only to change' : ''}"></div>
    <div><label class="f" for="ha">RazorpayX account number</label><input id="ha" inputmode="numeric" maxlength="30" autocomplete="off" value="${esc(c.accountNumber)}"></div>
    <div><label class="f" for="hx">Most to pay in one day (₹)</label><input id="hx" inputmode="numeric" value="${esc(c.dailyMax)}"></div></div>
    <label class="f">Mode</label><div class="choices" id="hmode">${[['test', 'Test'], ['live', 'Live']].map(([v, l]) => `<button type="button" data-m="${v}" class="${c.mode === v ? 'on' : ''}">${l}</button>`).join('')}</div>
    <p class="small muted" style="margin-top:6px">Test needs rzp_test_ keys and your test account number; Live needs rzp_live_ keys. Changing the mode turns payouts off.</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn" id="hsave">Save</button><button class="btn ghost" id="hcheck">Check the connection</button><button class="btn ${c.on ? 'danger' : 'ghost'}" id="hon">${c.on ? 'Turn off' : 'Turn on'}</button></div>
    ${c.mode === 'test' && c.hasSecret && c.accountNumber ? `<div class="preview" style="margin-top:12px"><span>Test payment (₹1, no real money): </span><b>${testLine(c.test)}</b></div><div class="row" style="gap:8px;flex-wrap:wrap;margin-top:8px"><button class="btn small" id="htest">Run a ₹1 test payment</button>${c.test ? '<button class="btn small ghost" id="hlook">Check it again</button>' : ''}</div>` : ''}
    <div id="hout" class="small" style="margin-top:8px" aria-live="polite"></div>
    ${c.hookSecret ? `<details class="fold inner" style="margin-top:10px"><summary>For RazorpayX's dashboard (webhook)</summary><p class="small">Webhook URL <span class="mono">${esc(c.hookUrl)}</span><br>Secret <span class="mono">${esc(c.hookSecret)}</span><br>Events: payout.initiated, payout.processed, payout.reversed, payout.failed, payout.rejected, payout.updated</p></details>` : ''}</details>`;
  box.querySelector('details').addEventListener('toggle', (e) => { rzpOpen = e.target.open; });
  const out = $('#hout', box);
  const again = async (fn, msg) => { try { await fn(); toast(msg, 4000); rzpOpen = true; route(); } catch (e) { out.textContent = e.message; } };
  $('#hmode', box).onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) $$('[data-m]', box).forEach((x) => x.classList.toggle('on', x === b)); };
  $('#hsave', box).onclick = () => again(() => api('/api/admin/razorpayx', { keyId: $('#hm', box).value, keySecret: $('#hk', box).value, accountNumber: $('#ha', box).value, dailyMax: $('#hx', box).value, mode: $('[data-m].on', box).dataset.m }), 'Saved');
  $('#hcheck', box).onclick = async () => { out.textContent = 'Asking RazorpayX…'; try { const r = await api('/api/admin/razorpayx/check', {}); out.textContent = `Connected (${r.mode}).${r.keyMatches ? '' : ' The Key ID does not match the mode.'}`; } catch (e) { out.textContent = e.message; } };
  for (const [id, body, msg] of [['#htest', {}, 'Test payment sent'], ['#hlook', { look: 1 }, 'Checked']]) { const b = $(id, box); if (b) b.onclick = () => { b.disabled = true; again(() => api('/api/admin/razorpayx/test', body), msg).finally(() => { b.disabled = false; }); }; }
  $('#hon', box).onclick = async () => {
    if (!c.on && c.mode === 'live' && !(await confirmDialog('Turn on live payouts?', '<p>Owners can then pay cash-outs from your RazorpayX account with one tap, and shops can ask for money in UPI or bank.</p>', { okText: 'Yes, turn on' }))) return;
    again(() => api('/api/admin/razorpayx', { on: !c.on }), c.on ? 'Turned off' : 'Turned on');
  };
}

const PAGES = {
  async members(main) {
    main.innerHTML = h('Members', 'Every retailer, electrician and staff login. Click a row to open the member. Filter, sort and pick columns, then export exactly what you see.',
      `<a class="btn ghost" href="/api/admin/sleeping.csv">${ic('download')}Never scanned (call list)</a>${isOwner() ? `<button class="btn" id="addt">${ic('plus')}Add staff</button>` : ''}`) +
      `<div class="card" id="addbox" hidden><h3>Add staff</h3><p class="small muted">They sign in with an OTP on this mobile. Godown staff see Codes & labels and Dispatch only. An office admin starts as <b>staff</b>: he cannot pay, change the Rules or add admins until you make him an owner below.</p>
        <div class="tools"><select id="nrole" aria-label="Kind of staff"><option value="godown">Godown staff</option><option value="admin">Office admin</option></select><input id="nphone" inputmode="numeric" maxlength="10" placeholder="10-digit mobile" style="width:170px"><input id="nname" placeholder="Name" style="width:200px"><button class="btn" id="add">Add</button></div></div>
      <div id="team"></div><nav class="st-tabs" id="mst"></nav><div id="mt"></div>`;
    const lf = linkFilters();
    const TABS_ST = [['', 'All', 'all'], ['pending', 'Pending', 'pending'], ['approved', 'Approved', 'approved'], ['rejected', 'Rejected', 'rejected'], ['blocked', 'Blocked', 'blocked'], ['kyc', 'KYC to check', null]];
    let cur = lf['kyc_status'] === 'Under review' ? 'kyc' : lf.status || '';
    const paintTabs = (c) => { $('#mst').innerHTML = TABS_ST.map(([v, l, k]) => `<a href="javascript:void 0" data-st="${v}" class="${v === cur ? 'on' : ''}">${l} <em>${(k ? c.status[k] : c.kyc.submitted) ?? 0}</em></a>`).join(''); };
    const cnt = await api('/api/admin/members/counts'); paintTabs(cnt);
    const tbl = dataTable($('#mt'), {
      name: 'members', label: 'name, phone, shop, town', q: hashArgs().get('q') || '', filters: lf,
      onRow: (r) => { location.hash = `member/${r.id}`; },
      cells: { name: (u) => `<b>${esc(u.name || '—')}</b>` },
      actions: (u) => (u.id === user.id || (['admin', 'godown'].includes(u.role) && !isOwner()) ? '' : u.status === 'pending' ? '<a class="btn small" href="#approvals">Review</a>' : u.status === 'blocked' ? `<button class="btn small ghost" data-u="${u.id}" data-a="unblock">Unblock</button>` : u.status === 'approved' && u.role !== 'customer' ? `<button class="btn small ghost" data-u="${u.id}" data-a="block">Block</button>` : ''),
    });
    if ($('#addt')) $('#addt').onclick = () => { const b = $('#addbox'); b.hidden = !b.hidden; if (!b.hidden) $('#nphone').focus(); };
    const paintTeam = async () => {
      const box = $('#team'); if (!box || !isOwner()) return;
      let rows;
      try { rows = (await api('/api/admin/people?role=admin')).rows || []; } catch (err) { box.innerHTML = `<div class="card"><p class="note bad">Could not load the office admins: ${esc(err.message)}</p></div>`; return; }
      box.innerHTML = `<div class="card"><h3>Office admins</h3><p class="small muted">An <b>owner</b> approves and pays payouts, changes the Rules and the KYC switch, makes hand adjustments, pairs the SMS phone and adds admins. <b>Staff</b> admins do the rest.</p>
        ${rows.map((u) => { const lv = u.adminLevel === 'owner' ? 'owner' : 'staff'; const nm = u.name || u.phone || 'Admin'; return `<div class="kv"><span><b>${esc(nm)}</b> <span class="small muted mono">${esc(u.phone || '')}</span>${u.status !== 'approved' ? ` <span class="chip ghost">${esc(u.status)}</span>` : ''}</span><span class="row" style="gap:8px;align-items:center"><span class="chip ${lv === 'owner' ? 'ok' : 'ghost'}">${lv === 'owner' ? 'Owner' : 'Staff'}</span>${u.id === user.id ? '<span class="small muted">you</span>' : `<button class="btn ghost tall" data-lv="${esc(u.id)}" data-to="${lv === 'owner' ? 'staff' : 'owner'}" data-nm="${esc(nm)}">${lv === 'owner' ? 'Make staff' : 'Make owner'}</button>`}</span></div>`; }).join('') || '<p class="muted">No office admins yet.</p>'}</div>`;
    };
    paintTeam();
    $('#add').onclick = async () => {
      const b = $('#add'); if (b.disabled) return; b.disabled = true;
      const role = $('#nrole').value === 'admin' ? 'admin' : 'godown';
      try { await api('/api/admin/people', { phone: $('#nphone').value, name: $('#nname').value, role }); toast(role === 'admin' ? 'Added as a staff admin. He signs in with OTP.' : 'Added. They sign in with OTP.'); $('#addbox').hidden = true; tbl.reload(); paintTeam(); }
      catch (e) { toast(`Not added: ${e.message}`, 6000); }
      finally { b.disabled = false; }
    };
    main.onclick = async (e) => {
      const t = e.target.closest('[data-st]');
      if (t) { cur = t.dataset.st; paintTabs(cnt); tbl.state.filters.status = ''; tbl.state.filters.kyc_status = ''; if (cur === 'kyc') tbl.setFilter('kyc_status', 'Under review'); else tbl.setFilter('status', cur); return; }
      const lv = e.target.closest('[data-lv]');
      if (lv) {
        if (lv.disabled) return;
        const toOwner = lv.dataset.to === 'owner';
        const yes = await confirmDialog(toOwner ? `Make ${lv.dataset.nm} an owner?` : `Make ${lv.dataset.nm} staff?`, toOwner
          ? '<p>An owner can approve and pay payouts, change the Rules, make hand adjustments and add or remove admins.</p>'
          : '<p>They keep their login but can no longer pay, change the Rules, adjust points or change admins.</p>', { okText: toOwner ? 'Yes, make owner' : 'Yes, make staff', danger: !toOwner });
        if (!yes) return;
        lv.disabled = true;
        try { await api(`/api/admin/people/${lv.dataset.lv}/level`, { level: lv.dataset.to }); toast(toOwner ? 'Now an owner' : 'Now staff'); paintTeam(); }
        catch (err) { lv.disabled = false; toast(`Not changed: ${err.message}`, 6000); }
        return;
      }
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'block' && !(await confirmDialog('Block this person?', '<p>Their points stop and they are signed out.</p>', { okText: 'Yes, block', danger: true }))) return;
      try { await api(`/api/admin/people/${b.dataset.u}/${b.dataset.a}`, {}); toast(b.dataset.a === 'block' ? 'Blocked' : 'Unblocked'); tbl.reload(); } catch (err) { toast(err.message, 4000); }
    };
  },

  async member(main, id) { return memberPage(main, id, { h, dotMap, refreshCounts, crumb, isOwner }); },
  // The KYC queue: submitted first (oldest first), then rejected, then approved.
  async kyc(main) {
    main.innerHTML = h('KYC queue', 'Members who sent Aadhaar, PAN and bank or UPI. Open one to see the photos and approve or reject. Cash-outs wait until KYC is approved (Rules > Money).', `<a class="btn ghost" href="#members?f.kyc_status=Under%20review">${ic('users')}In Members</a>`) + '<div id="kq"></div>';
    dataTable($('#kq'), { name: 'kyc', label: 'name, phone, PAN', filters: linkFilters(), onRow: (r) => { location.hash = `member/${r.user_id}?tab=kyc`; },
      actions: (r) => `<a class="btn small ${r.status === 'Under review' || r.status === 'submitted' ? '' : 'ghost'}" href="#member/${r.user_id}?tab=kyc">Open</a>` });
  },


  async transactions(main) {
    main.innerHTML = h('Transactions', 'Every points line for every member. Credit is points earned; debit is points taken off (also before this app). Void lines show but count 0. Cash-outs and gifts are under Redemptions.',
      `<a class="btn ghost" href="#redemptions">${ic('wallet')}Redemptions</a>`) + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'transactions', label: 'member, code, product, reason', q: hashArgs().get('q') || '', filters: linkFilters(), onRow: (r) => { location.hash = `member/${r.user_id}`; } });
  },
  async redemptions(main) {
    main.innerHTML = h('Redemptions', 'Cash-outs to UPI, bill credits and gifts in one list. Approve and pay them under Payouts and Gifts.',
      `<a class="btn ghost" href="#payouts">${ic('banknote')}Payouts</a><a class="btn ghost" href="#gifts">${ic('gift')}Gifts</a>`) + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'redemptions', label: 'member, UTR, gift', filters: linkFilters(), onRow: (r) => { location.hash = `member/${r.user_id}`; } });
  },
  async warranties(main) {
    main.innerHTML = h('Sales & warranty', 'Every sale a shop recorded with the customer\'s mobile: when the warranty starts and ends, replacements, and the electrician who fitted it.') +
      `<div class="card"><h3>Warranty check</h3><div class="tools"><input id="wq" placeholder="Code (7Q2K 9RTM X) or customer's 10-digit mobile" style="min-width:320px"><button class="btn small" id="wgo">Check</button></div><div id="wout"></div></div><div id="tt"></div>`;
    const ST = { active: ['ok', 'Active'], expiring: ['warn', 'Expiring'], expired: ['bad', 'Expired'], claimed: ['ghost', 'Claimed'], none: ['ghost', 'No warranty'] };
    const dm = (x) => (x ? x.split('-').reverse().join('-') : '');
    const one = (w) => { const [c, t] = ST[w.status] || ['ghost', w.status]; return `<tr><td class="mono"><a href="#code/${encodeURIComponent(w.code)}">${esc(w.code)}</a></td><td>${esc(w.product?.name || '')}</td><td><span class="chip ${c}">${t}</span></td><td>${dm(w.soldOn)}</td><td>${w.months ? dm(w.endsOn) : '—'}</td><td>${esc(w.remaining || '')}</td><td>${esc(w.shop || '')}</td><td class="mono">${esc(w.phone || '')}</td><td>${esc(w.customerName || '')}</td><td>${w.replaces ? `replaces <span class="mono">${esc(w.replaces)}</span>` : w.replacedBy ? `replaced by <span class="mono">${esc(w.replacedBy)}</span>` : ''}</td></tr>`; };
    const look = async () => {
      const v = $('#wq').value.trim(); if (!v) return;
      const digits = v.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
      try {
        const r = await api(`/api/warranty-check?${/^[6-9]\d{9}$/.test(digits) && digits.length === v.replace(/[\s-]/g, '').replace(/^\+?91/, '').length ? `phone=${digits}` : `code=${encodeURIComponent(v)}`}`);
        const rows = r.items || (r.sold ? [r.sale, ...(r.others || [])] : []);
        $('#wout').innerHTML = rows.length ? `<table class="t"><thead><tr><th>Code</th><th>Product</th><th>Status</th><th>Sold on</th><th>Warranty till</th><th>Left</th><th>Shop</th><th>Customer</th><th>Name</th><th></th></tr></thead><tbody>${rows.map(one).join('')}</tbody></table>`
          : `<p class="muted">${r.product ? `${esc(r.product.name)}: genuine, no sale recorded yet.` : 'No sale recorded on this number.'}</p>`;
      } catch (e) { $('#wout').innerHTML = `<p class="note">${esc(e.message)}</p>`; }
    };
    $('#wgo').onclick = look; $('#wq').onkeydown = (e) => { if (e.key === 'Enter') look(); };
    dataTable($('#tt'), { name: 'warranties', label: 'mobile, code, product, shop', filters: linkFilters(), onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; } });
  },
  async codelist(main) {
    main.innerHTML = h('Codes', 'Every code printed: its product and batch, which shop it was billed to, who scanned it, and whether a customer registered it.',
      `<a class="btn ghost" href="#codes">${ic('package')}Codes & labels</a><a class="btn ghost" href="#batchlist">${ic('layers')}Batches</a>`) + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'codes', label: 'code, product, shop, bill', filters: linkFilters(), actions: (r) => (isAdmin() ? `<button class="btn small ghost" data-reopen="${esc(r.code)}">Reopen</button>` : '') });
    main.onclick = async (e) => {
      const b = e.target.closest('[data-reopen]'); if (!b) return; e.stopPropagation();
      const { code, rows, sale } = await api(`/api/admin/codes/${encodeURIComponent(b.dataset.reopen)}/earners`).catch((err) => { toast(err.message, 4000); return {}; });
      if (!rows) return;
      if (!rows.length) { toast('Nobody has earned on this code: it can already be scanned.'); return; }
      const killsSale = (role, uid) => role === 'retailer' && (sale === undefined || (sale && (sale.retailerId == null || String(sale.retailerId) === String(uid))));
      const warnTxt = '<b>This also deletes the customer\'s warranty on this code</b> (the sale recorded at this shop), so the right shop can record it again. The audit log keeps a copy.';
      dialog('Reopen a scan', `<p class="small muted">Code <b class="mono">${esc(code)}</b>. Reopening takes the points back (marked "Reopened" in the ledger) so the code can be scanned again. Points already cashed or spent on a gift cannot be reopened.</p>
        ${rows.map((x, i) => `<label class="check"><input type="radio" name="ro" value="${esc(x.role)}" data-uid="${esc(x.user_id)}" ${i ? '' : 'checked'}> <span><b>${esc(x.name || '—')}</b> · ${esc(roleName(x.role))} · ${esc(x.amount)} points · ${esc(x.statuses)}</span></label>`).join('')}
        <p class="note warn-note" data-wwarn hidden>${warnTxt}</p>
        <label class="f">Reason (at least 5 letters)</label><input data-r maxlength="200" minlength="5" placeholder="e.g. Scanned by the wrong electrician">`,
      { okText: 'Reopen', danger: true,
        wire: (el) => { const paint = () => { const r = $('input[name=ro]:checked', el); $('[data-wwarn]', el).hidden = !(r && killsSale(r.value, r.dataset.uid)); }; el.addEventListener('change', paint); paint(); },
        ok: async (el) => {
          const r = $('input[name=ro]:checked', el); const role = r?.value; const reason = $('[data-r]', el).value.trim();
          if (reason.length < 5) throw new Error('Write a reason of at least 5 letters.');
          const kills = killsSale(role, r?.dataset.uid);
          const yes = await confirmDialog('Reopen this code?', `<p>Take back the <b>${esc(roleName(role))}</b> points on code <b class="mono">${esc(code)}</b>?</p>${kills ? `<p class="note warn-note">${warnTxt}</p>` : ''}<p class="small muted">Reason: ${esc(reason)}</p>`,
            { okText: kills ? 'Yes, reopen and delete warranty' : 'Yes, reopen', danger: true });
          if (!yes) throw new Error('Not reopened.');
          await api('/api/admin/codes/reopen', { code, role, reason }); toast(kills ? 'Reopened. The warranty on this code was deleted.' : 'Reopened. The code can be scanned again.', 4000); route();
        } });
    };
  },
  async batchlist(main) {
    main.innerHTML = h('Batches', 'Every batch of codes, with how many went out to shops and how many customers registered.', '', '<a href="#codes">Codes & labels</a> / Batches') + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'batches', label: 'product, supplier, batch no.', filters: linkFilters(),
      actions: (b) => `<a class="btn small ghost" href="/admin/labels/${b.id}" target="_blank">Labels</a> <a class="btn small ghost" href="/api/admin/batches/${b.id}/codes.csv">CSV</a>` });
  },
  async productlist(main) {
    main.innerHTML = h('Product list', 'All products with their points, warranty and how many codes were made. Edit points under Products & points.', '', '<a href="#products">Products</a> / List') + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'products', label: 'product, item code, family', filters: linkFilters() });
  },
  async tickets(main) {
    main.innerHTML = h('All requests', 'Every help question and service request. Open one to reply from the Help desk.', '', '<a href="#complaints">Help desk</a> / All') + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'tickets', label: 'ref, name, message', filters: linkFilters(), onRow: (r) => { location.hash = `complaints?all=1&t=${r.id}`; } });
  },
  async audit(main) {
    main.innerHTML = h('Audit log', 'Who changed what, and when. Every approval, payout, rule change and sync is written here.') + '<div id="tt"></div>';
    dataTable($('#tt'), { name: 'audit', label: 'who, what, detail', filters: linkFilters() });
  },

  async productpoints(main) {
    const { rows, groups = [] } = await api('/api/admin/products');
    const tops = groups.filter((g) => !g.parent_id), subsOf = (id) => groups.filter((g) => g.parent_id === id);
    main.innerHTML = h('Products & points', 'The detailed page. Points are rupees per unit. Leave blank to use the group. No points on the product or its group means it pays nothing (the % of RLP rule under Rules is off at 0). Guarantee (piece-to-piece replacement) and warranty (repair): blank follows the sub-group, then the group, then the standard months. Products come from the price list in %APP%.', `<a class="btn ghost" href="#productlist">${ic('file-spreadsheet')}List and export</a>`) +
      `<div class="tools"><input id="pf" placeholder="Search products"><select id="pt" aria-label="Which products" style="min-width:150px"><option value="">All products</option><option value="tally">Tally items</option><option value="new">New from Tally (${rows.filter((p) => p.needs_review).length})</option><option value="notally">Not in Tally</option></select><span class="grow"></span><input id="nn" placeholder="New product name"><input id="nr" placeholder="RLP ₹" style="min-width:90px"><button class="btn small" id="padd">Add product</button></div>
      <div id="plist"></div><p class="small muted">Showing up to 400 products; search to find others.</p>`;
    const draw = () => {
      const q = $('#pf').value.toLowerCase(), t = $('#pt').value;
      $('#plist').innerHTML = table([
        { t: 'Product', f: (p) => `<b>${esc(p.name)}</b>${p.needs_review ? ' <span class="chip warn" title="Added from Tally, switched off. Check it, then switch it on.">New from Tally</span>' : ''}<div class="small muted">${esc([p.category, p.item_code, p.tally_key ? 'Tally' : ''].filter(Boolean).join(' · '))}</div>` },
        { t: 'RLP', num: 1, f: (p) => (p.rlp ? rupees(p.rlp) : '—') },
        { t: 'Retailer ₹', num: 1, f: (p) => `<input data-p="${p.id}" data-k="retailerPts" value="${p.retailer_pts ?? ''}" placeholder="${p.points.retailer}" style="width:70px;padding:6px">` },
        { t: 'Electrician ₹', num: 1, f: (p) => `<input data-p="${p.id}" data-k="electricianPts" value="${p.electrician_pts ?? ''}" placeholder="${p.points.electrician}" style="width:70px;padding:6px">` },
        { t: 'Group', f: (p) => `<select data-p="${p.id}" data-k="groupId" style="padding:6px;max-width:150px"><option value="">—</option>${tops.map((g) => `<option value="${g.id}" ${g.id === p.group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` },
        { t: 'Sub-group', f: (p) => `<select data-p="${p.id}" data-k="subGroupId" style="padding:6px;max-width:150px"><option value="">—</option>${subsOf(p.group_id).map((g) => `<option value="${g.id}" ${g.id === p.sub_group_id ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>` },
        { t: 'Guarantee (months)', num: 1, f: (p) => `<input data-p="${p.id}" data-k="guaranteeMonths" value="${p.guaranteeOwn ?? ''}" placeholder="${p.guarantee ?? 0}" title="${p.guaranteeOwn == null ? `Follows the group: ${p.guarantee ?? 0} months` : 'Set on this product'} (piece-to-piece replacement)" style="width:60px;padding:6px">` },
        { t: 'Warranty (months)', num: 1, f: (p) => `<input data-p="${p.id}" data-k="warrantyMonths" value="${p.warrantyOwn ?? ''}" placeholder="${p.warranty}" title="${p.warrantyOwn == null ? `Follows the group: ${p.warranty} months` : 'Set on this product'} (repair)" style="width:60px;padding:6px">` },
        { t: 'Codes', num: 1, f: (p) => p.codes }, { t: 'Sold', num: 1, f: (p) => p.registered },
        { t: 'On', f: (p) => `<input type="checkbox" data-p="${p.id}" data-k="active" ${p.active ? 'checked' : ''} style="width:20px;height:20px">` },
      ], rows.filter((p) => (!q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q) || (p.item_code || '').toLowerCase().includes(q))
        && (!t || (t === 'tally' ? p.tally_key : t === 'new' ? p.needs_review : !p.tally_key))).slice(0, 400), t ? 'None here.' : 'No products yet. Get them from %APP% on the Today page, or add one above.');
    };
    const pre = new URLSearchParams(location.hash.split('?')[1] || '').get('show'); if (['tally', 'new', 'notally'].includes(pre)) $('#pt').value = pre;
    $('#pf').oninput = draw; $('#pt').onchange = draw; draw();
    $('#plist').onchange = async (e) => {
      const i = e.target.closest('[data-p]'); if (!i) return;
      try {
        await api(`/api/admin/products/${i.dataset.p}`, { [i.dataset.k]: i.type === 'checkbox' ? i.checked : i.value }); toast('Saved');
        const own = { retailerPts: 'retailer_pts', electricianPts: 'electrician_pts', warrantyMonths: 'warrantyOwn', guaranteeMonths: 'guaranteeOwn' }[i.dataset.k];
        if (own) { const p = rows.find((x) => String(x.id) === i.dataset.p); if (p) p[own] = i.value.trim() === '' ? null : Math.round(+i.value); }
        if (i.dataset.k === 'groupId' || i.dataset.k === 'subGroupId') { const p = rows.find((x) => String(x.id) === i.dataset.p); if (p) { if (i.dataset.k === 'groupId') { p.group_id = +i.value || null; p.sub_group_id = null; } else p.sub_group_id = +i.value || null; } draw(); }
      } catch (err) { toast(err.message); }
    };
    $('#padd').onclick = async () => { try { await api('/api/admin/products', { name: $('#nn').value, rlp: $('#nr').value }); toast('Added'); route(); } catch (e) { toast(e.message); } };
  },

  // Groups and sub-groups (from the Price Book families): default warranty and points for their products.
  async groups(main) {
    const { rows, defaultWarrantyMonths: std, defaultGuaranteeMonths: stdG = 0 } = await api('/api/admin/groups');
    const tops = rows.filter((g) => !g.parent_id);
    main.innerHTML = h('Groups', `Each product takes its guarantee, warranty and points from itself, else its sub-group, else its group, else the rule (standard: ${stdG} months guarantee, ${std} months warranty). Guarantee = piece-to-piece replacement; warranty = repair. Set a group's guarantee or warranty for every product in it in one go.`, '', '<a href="#products">Products</a> / Groups') +
      `<div class="tools"><input id="gn" placeholder="New group name"><select id="gp"><option value="">As a group</option>${tops.map((g) => `<option value="${g.id}">Sub-group of ${esc(g.name)}</option>`).join('')}</select><button class="btn small" id="gadd">Add</button></div>
      <table class="t gtree"><thead><tr><th>Group</th><th class="num">Products</th><th class="num">Guarantee (months)</th><th class="num">Warranty (months)</th><th class="num">Retailer ₹</th><th class="num">Electrician ₹</th><th>Move to</th><th>On</th><th></th></tr></thead><tbody>
      ${tops.map((g) => [g, ...rows.filter((s) => s.parent_id === g.id)].map((x) => `<tr class="${x.parent_id ? 'sub' : 'top'} ${x.active ? '' : 'off'}">
        <td>${x.parent_id ? '<span class="muted">└ </span>' : ''}<input data-g="${x.id}" data-k="name" value="${esc(x.name)}" style="padding:6px;min-width:${x.parent_id ? 170 : 190}px;font-weight:${x.parent_id ? 400 : 700}"></td>
        <td class="num">${x.products}${x.own_guarantee ? `<div class="small muted">${x.own_guarantee} own guarantee</div>` : ''}${x.own ? `<div class="small muted">${x.own} own warranty</div>` : ''}</td>
        <td class="num"><input data-g="${x.id}" data-k="guaranteeMonths" value="${x.guarantee_months ?? ''}" placeholder="${x.parent_id ? 'group' : stdG}" title="Piece-to-piece replacement" style="width:60px;padding:6px"></td>
        <td class="num"><input data-g="${x.id}" data-k="warrantyMonths" value="${x.warranty_months ?? ''}" placeholder="${x.parent_id ? 'group' : std}" title="Repair" style="width:60px;padding:6px"></td>
        <td class="num"><input data-g="${x.id}" data-k="retailerPts" value="${x.retailer_pts ?? ''}" placeholder="rule" style="width:64px;padding:6px"></td>
        <td class="num"><input data-g="${x.id}" data-k="electricianPts" value="${x.electrician_pts ?? ''}" placeholder="rule" style="width:64px;padding:6px"></td>
        <td>${x.parent_id ? `<select data-g="${x.id}" data-k="parentId" style="padding:6px">${tops.map((t) => `<option value="${t.id}" ${t.id === x.parent_id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}</td>
        <td><input type="checkbox" data-g="${x.id}" data-k="active" ${x.active ? 'checked' : ''} style="width:20px;height:20px"></td>
        <td><button class="btn small ghost" data-bulk="${x.id}" data-n="${esc(x.name)}" data-c="${x.products}">Set for all</button></td></tr>`).join('')).join('')}
      </tbody></table>${rows.length ? '' : '<p class="muted">No groups yet. They are made from the product families when products come from %APP%.</p>'}`;
    main.querySelector('.gtree').onchange = async (e) => {
      const i = e.target.closest('[data-g]'); if (!i) return;
      try { await api(`/api/admin/groups/${i.dataset.g}`, { [i.dataset.k]: i.type === 'checkbox' ? i.checked : i.value }); toast('Saved'); if (i.dataset.k === 'parentId' || i.dataset.k === 'active') route(); } catch (err) { toast(err.message); }
    };
    main.querySelector('.gtree').onclick = (e) => {
      const b = e.target.closest('[data-bulk]'); if (!b) return;
      dialog(`Cover for all of ${b.dataset.n}`, `<p>Sets the guarantee or the warranty on all ${b.dataset.c} products in this group. Leave the months blank to make them follow the group again.</p>
        <label class="f">Which cover</label><select data-kind><option value="guarantee">Guarantee: piece-to-piece replacement</option><option value="warranty">Warranty: repair</option></select>
        <label class="f">Months</label><input data-v inputmode="numeric" placeholder="e.g. 24 (0 = none)">`, { okText: 'Set for all', ok: async (box) => {
        const kind = box.querySelector('[data-kind]').value;
        const r = await api(`/api/admin/groups/${b.dataset.bulk}/warranty`, { months: box.querySelector('[data-v]').value, kind });
        toast(`${kind === 'guarantee' ? 'Guarantee' : 'Warranty'} set on ${r.products} products`); route();
      } });
    };
    $('#gadd').onclick = async () => { try { await api('/api/admin/groups', { name: $('#gn').value, parentId: $('#gp').value || null }); toast('Added'); route(); } catch (e) { toast(e.message); } };
  },

  async payouts(main) {
    const LIMIT = 100; let rows = [], total = null, more = false, page = 0;
    const fetchPage = async () => {
      const r = await api(`/api/admin/payouts?limit=${LIMIT}&page=${page + 1}`);
      const seen = new Set(rows.map((p) => p.id)); const fresh = (r.rows || []).filter((p) => !seen.has(p.id));
      rows = rows.concat(fresh); page = Number(r.page) || page + 1;
      fetchPage.rzp = r.payouts;
      total = Number.isFinite(Number(r.total)) && r.total !== null ? Number(r.total) : null;
      more = r.pages != null ? page < Number(r.pages) : (r.rows || []).length >= LIMIT;
    };
    const [, adj, rules] = await Promise.all([fetchPage(), api('/api/admin/adjustments').catch(() => null), api('/api/admin/settings').catch(() => null)]);
    const adjRows = adj?.rows || [];
    const adjLim = rules?.settings?.adjustApproveAbove;
    const signed = (n) => `${Number(n) < 0 ? '−' : '+'}${rupees(Math.abs(Number(n) || 0))}`;
    const tdsOf = (p) => {
      const tds = Number(p.tds) || 0, carry = Number(p.tds_carry) || 0;
      const due = p.tds_due != null ? Number(p.tds_due) || 0 : Math.max(0, tds - carry);
      return { tds, carry, due, next: Math.max(0, due + carry - tds) };
    };
    const tdsCell = (p) => {
      const t = tdsOf(p); if (!t.tds && !t.due && !t.carry) return '';
      return `<div class="tds-l"><span>TDS this payout</span><b>${rupees(t.due)}</b></div>${t.carry ? `<div class="tds-l"><span>TDS carried from earlier</span><b>${rupees(t.carry)}</b></div>` : ''}` +
        `<div class="tds-l"><span>Taken now</span><b class="warn">${rupees(t.tds)}</b></div><div class="tds-l pay"><span>Pay</span><b>${rupees(p.amount - t.tds)}</b></div>` +
        (t.next ? `<div class="tds-l"><span>Moves to the next payout</span><b>${rupees(t.next)}</b></div>` : '');
    };
    const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
    const KC = { approved: ['ok', 'KYC ok'], submitted: ['warn', 'KYC review'], rejected: ['bad', 'KYC rejected'] };
    let hd = null; // RazorpayX payouts: on or off, test or live (lib/razorpayx.mjs)
    const bankable = (p) => hd?.on && ['upi', 'bank'].includes(p.kind);
    const SEND = { sending: ['warn', 'Sending to RazorpayX'], unknown: ['warn', 'Asking RazorpayX'], pending: ['wire', 'With RazorpayX'], review: ['warn', 'Waiting in RazorpayX'], success: ['ok', 'Paid by RazorpayX'], failed: ['bad', 'RazorpayX could not pay'], reversed: ['bad', 'Money came back'] };
    const sendLine = (x, test) => (x ? `<div class="small" style="margin-top:4px"><span class="chip ${(SEND[x.status] || ['ghost'])[0]}">${test ? 'Test: ' : ''}${esc((SEND[x.status] || [0, x.status])[1])}</span>${x.message ? `<div class="muted">${esc(x.message)}</div>` : ''}</div>` : '');
    const withBank = (p) => ['sending', 'pending', 'review'].includes(p.send?.status);
    const payBtn = (p) => (bankable(p) && !withBank(p) ? `<button class="btn small" data-rzp="${esc(p.id)}">${hd.mode === 'test' ? 'Test pay' : p.send?.status === 'unknown' ? 'Ask RazorpayX' : 'Pay'} ${rupees(p.amount - (p.tds || 0))} by RazorpayX</button> ` : '');
    const kchip = (p) => { const c = KC[p.kyc_status] || ['ghost', 'No KYC']; return `<a class="chip ${c[0]}" href="#member/${esc(p.user_id)}?tab=kyc">${c[1]}</a>`; };
    const ST = { requested: ['warn', 'Asked'], approved: ['wire', 'Under process'], on_hold: ['warn', 'On hold'], paid: ['ok', 'Transferred'], rejected: ['bad', 'Rejected'] };
    const holdWhy = (p) => p.hold_reason || p.holdReason || (p.status === 'on_hold' ? p.ref : '');
    const upiOf = (p) => p.upi || p.kyc_upi || p.member_upi || '';
    const to = (p) => (p.kind === 'bill_credit' ? 'Bill credit' : p.kind === 'bank' ? `<span class="small">${esc(p.bank_holder || '')}</span><div class="mono small">${esc(p.bank_name || '')} ${esc(p.account || '')} · ${esc(p.ifsc || '')}</div>` : `<span class="mono">${esc(upiOf(p))}</span>`);
    const toText = (p) => (p.kind === 'bill_credit' ? 'a credit on the next Tally bill' : p.kind === 'bank' ? `bank ${esc(p.bank_name || '')} ${esc(p.account || '')}` : `UPI ${esc(upiOf(p))}`);
    const owner = isOwner();
    const acts = (p) => {
      if (!owner) return '';
      const id = esc(p.id);
      if (withBank(p)) return '<span class="small muted">Waiting for RazorpayX</span>';
      if (p.status === 'requested' || p.status === 'on_hold') return `<div class="row" style="gap:6px;flex-wrap:nowrap">${payBtn(p)}<button class="btn small${bankable(p) ? ' ghost' : ''}" data-id="${id}" data-s="approved">Approve</button>${p.status === 'requested' ? ` <button class="btn small ghost" data-id="${id}" data-s="on_hold">${ic('pause')}Hold</button>` : ''} <button class="btn small ghost" data-id="${id}" data-s="rejected">Reject</button></div>`;
      if (p.status === 'approved') return `<div class="row" style="gap:6px;flex-wrap:wrap">${payBtn(p)}<input data-ref="${id}" aria-label="${p.kind === 'bill_credit' ? 'Bill number' : 'UTR'}" placeholder="${p.kind === 'bill_credit' ? 'Bill no.' : 'UTR (transaction ID)'}" class="mono" maxlength="30" style="width:170px;padding:6px"> <input type="date" data-day="${id}" aria-label="Transfer date" value="${today}" max="${today}" style="width:150px;padding:6px"> <button class="btn small" data-id="${id}" data-s="paid">Mark paid</button> <button class="btn small ghost" data-id="${id}" data-s="on_hold">Hold</button> <button class="btn small ghost" data-id="${id}" data-s="rejected">Reject</button></div>`;
      return '';
    };
    function adjCard() {
      if (!adjRows.length) return '';
      const mine = (a) => a.made_by != null && String(a.made_by) === String(user.id);
      return `<div class="card second-ok" id="secondok"><h3>Adjustments waiting for a second owner <span class="chip warn">${adjRows.length}</span></h3>
        <p class="small muted">A hand adjustment ${adjLim != null ? `above ${Number(adjLim).toLocaleString('en-IN')} points ` : ''}waits here before it reaches the member's wallet. Another owner checks the reason and the proof, then approves or rejects it. With only one owner, he can approve his own.</p>` +
        table([
          { t: 'Asked by', f: (a) => `<b>${esc(a.made_by_name || a.made_by || '—')}</b>${mine(a) ? ' <span class="chip ghost">you</span>' : ''}<div class="small muted">${dateText(a.created_at)}</div>` },
          { t: 'Member', f: (a) => `<a href="#member/${esc(a.user_id)}"><b>${esc(a.shop_name || a.name)}</b></a><div class="small muted">${esc(roleName(a.role))}</div>` },
          { t: 'Amount', num: 1, f: (a) => `<b class="${Number(a.amount) < 0 ? 'neg' : ''}">${signed(a.amount)}</b>` },
          { t: 'Reason', f: (a) => esc(a.reason || '—') },
          { t: 'Proof', f: (a) => (a.proof ? `<a class="btn ghost tall" href="/api/admin/kyc-file/${encodeURIComponent(a.proof)}" target="_blank" rel="noopener">${ic('file-text')}Open proof</a>` : '<span class="small muted">None added</span>') },
          { t: '', f: (a) => (owner ? `<div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn tall" data-wait="${esc(a.id)}" data-to="approved">${ic('check')}Approve</button><button class="btn ghost tall" data-wait="${esc(a.id)}" data-to="rejected">Reject</button></div>` : '') },
        ], adjRows, '') + (owner ? '' : ownerOnly('approve or reject an adjustment')) + '</div>';
    }
    main.innerHTML = h('Payouts', 'Approve a cash-out to mark it Under process, pay it from your bank app, then type the UTR and the date: the member sees both in Wallet. Put it On hold (with a reason) while you check something. Retailers get a credit on their next Tally bill.', `<a class="btn ghost" href="#redemptions">${ic('wallet')}All redemptions</a>`) +
      (owner ? '' : ownerOnly('approve, hold, reject or mark a cash-out paid')) + adjCard() + '<div id="rzp"></div><div id="pt"></div><div id="pmore" class="row" style="justify-content:center;margin:12px 0"></div>';
    hd = fetchPage.rzp || null;
    if (owner) rzpCard($('#rzp'));
    const paint = () => {
      $('#pt').innerHTML = table([
        { t: 'Who', f: (p) => `<a href="#member/${esc(p.user_id)}"><b>${esc(p.shop_name || p.name)}</b></a><div class="small muted">${esc(roleName(p.role))} · ${esc(p.phone)}</div>` },
        ...(Number(rules?.settings?.kycForPayout) === 1 ? [{ t: 'KYC', f: kchip }] : []),
        { t: 'Amount', num: 1, f: (p) => `<b>${rupees(p.amount)}</b>${tdsCell(p)}${sendLine(p.send)}${sendLine(p.test, true)}` },
        { t: 'To', f: (p) => `${to(p)}${p.tds && !p.hasPan ? ' <span class="chip bad">no PAN</span>' : ''}` },
        { t: 'Asked', f: (p) => dateText(p.created_at) },
        { t: 'Status', f: (p) => `<span class="chip ${(ST[p.status] || ['ghost'])[0]}">${esc((ST[p.status] || [0, p.status])[1])}</span>${p.status === 'paid' ? `<div class="small muted">${p.paid_on ? `${dateText(p.paid_on)} · ` : ''}${p.kind === 'bill_credit' ? 'Bill' : 'UTR'} <span class="mono">${esc(p.utr || p.ref)}</span></div>` : holdWhy(p) ? `<div class="small muted">${p.status === 'on_hold' ? 'Hold: ' : ''}${esc(holdWhy(p))}</div>` : p.ref ? `<div class="small muted">${esc(p.ref)}</div>` : ''}` },
        { t: '', f: acts },
      ], rows, 'No payouts asked yet.');
      $('#pmore').innerHTML = more ? `<button class="btn ghost tall" id="pmoreb">Load more${total != null ? ` (${rows.length} of ${total})` : ''}</button>` : rows.length >= LIMIT ? `<span class="small muted">All ${rows.length} shown.</span>` : '';
    };
    paint();
    const save = async (btn, id, body, msg) => {
      const tr = btn.closest('tr'); const ctl = tr ? $$('button, input', tr) : [btn];
      ctl.forEach((x) => { x.disabled = true; }); const was = btn.textContent; btn.textContent = 'Saving…';
      try { await api(`/api/admin/payouts/${id}`, body); toast(msg); await refreshCounts(); route(); }
      catch (err) { ctl.forEach((x) => { x.disabled = false; }); btn.textContent = was; toast(`Not saved: ${err.message}`, 6000); }
    };
    main.onclick = async (e) => {
      const ab = e.target.closest('[data-wait]');
      if (ab) {
        const a = adjRows.find((x) => String(x.id) === ab.dataset.wait); if (!a) return;
        const yes = ab.dataset.to === 'approved', neg = Number(a.amount) < 0;
        dialog(yes ? 'Approve adjustment?' : 'Reject adjustment?', `<p>${yes ? 'Approve' : 'Reject'} <b>${signed(a.amount)}</b> for <b>${esc(a.shop_name || a.name || 'the member')}</b>?</p>
          <div class="preview"><span>Reason</span><b>${esc(a.reason || '—')}</b></div><div class="preview"><span>Asked by</span><b>${esc(a.made_by_name || a.made_by || '—')}</b></div>
          <p class="small muted">${yes ? (neg ? "The points come off the member's ready balance now." : "The points go into the member's ready balance now.") : "It is cancelled. The member's balance does not change."}</p>
          ${yes && neg ? '<label class="check"><input type="checkbox" data-neg> <span>Allow the ready balance to go below zero</span></label>' : ''}`,
        { okText: yes ? `Yes, approve ${signed(a.amount)}` : 'Yes, reject', danger: !yes, big: true, ok: async (el) => {
          await api(`/api/admin/adjustments/${a.id}`, { status: ab.dataset.to, ...(yes && $('[data-neg]', el)?.checked ? { allowNegative: true } : {}) });
          toast(yes ? "Approved: it is in the member's wallet" : 'Rejected'); await refreshCounts(); route();
        } });
        return;
      }
      const hb = e.target.closest('[data-rzp]');
      if (hb && !hb.disabled) {
        const p = rows.find((x) => String(x.id) === hb.dataset.rzp); if (!p) return;
        const amt = rupees(p.amount - (p.tds || 0)), test = hd.mode === 'test';
        if (!(await confirmDialog(test ? 'Send a test payment?' : 'Pay by RazorpayX?', `<p>${test ? 'Test' : 'Pay'} <b>${amt}</b>${p.tds ? ` (after TDS ${rupees(p.tds)})` : ''} to <b>${esc(p.shop_name || p.name)}</b>${test ? '? No real money moves.' : '?'}</p><div class="preview"><span>To</span><b>${toText(p)}</b></div>${p.name_at_bank ? `<div class="preview"><span>Name at the bank</span><b>${esc(p.name_at_bank)}</b></div>` : ''}${test ? '' : '<p class="small muted">The money leaves your RazorpayX account. It cannot be called back.</p>'}`, { okText: `Yes, ${test ? 'test' : 'pay'} ${amt}` }))) return;
        hb.disabled = true; hb.textContent = 'Sending…';
        try { const r = await api(`/api/admin/payouts/${p.id}/razorpayx`, {}); toast(`${(SEND[r.send.status] || [0, r.send.status])[1]}${r.send.message ? `: ${r.send.message}` : ''}`, 6000); }
        catch (err) { toast(`Not sent: ${err.message}`, 7000); }
        await refreshCounts(); route(); return;
      }
      if (e.target.closest('#pmoreb')) {
        const mb = $('#pmoreb'); mb.disabled = true; mb.textContent = 'Loading…';
        try { await fetchPage(); paint(); } catch (err) { mb.disabled = false; mb.textContent = 'Load more'; toast(`Could not load more: ${err.message}`, 5000); }
        return;
      }
      const b = e.target.closest('[data-s]'); if (!b || b.disabled) return;
      const p = rows.find((x) => String(x.id) === b.dataset.id); if (!p) return;
      const who = esc(p.shop_name || p.name || 'the member');
      const kycNote = p.kyc_status === 'approved' || Number(rules?.settings?.kycForPayout) !== 1 ? '' : `<p class="note warn-note">KYC is <b>${esc((KC[p.kyc_status] || [0, 'not done'])[1].replace(/^KYC /, ''))}</b>. Check the member's KYC before you send money.</p>`;
      const pay = p.tds ? `${rupees(p.amount - p.tds)} (after TDS ${rupees(p.tds)})` : rupees(p.amount);
      const s = b.dataset.s;
      if (s === 'on_hold') {
        dialog('Put cash-out on hold', `<p class="small muted">${rupees(p.amount)} for <b>${who}</b>. The member sees "On hold" with this reason. Approve or reject it later.</p><label class="f">Reason for the hold</label><input data-r maxlength="120" placeholder="e.g. Checking the bank name with the member">`,
          { okText: 'Hold', big: true, ok: async (el) => {
            const why = $('[data-r]', el).value.trim(); if (why.length < 3) throw new Error('Write a reason of at least 3 letters.');
            await api(`/api/admin/payouts/${p.id}`, { status: 'on_hold', ref: why, reason: why, holdReason: why }); toast('On hold'); await refreshCounts(); route();
          } });
        return;
      }
      let body = { status: s }, q = '', okText = 'Yes';
      if (s === 'approved') { q = `<p>Approve <b>${rupees(p.amount)}</b> for <b>${who}</b>?</p><p class="small muted">It shows as Under process. Next you pay ${pay} to ${toText(p)} and type the UTR.</p>${kycNote}`; okText = `Yes, approve ${rupees(p.amount)}`; }
      if (s === 'rejected') { q = `<p>Reject the cash-out of <b>${rupees(p.amount)}</b> for <b>${who}</b>?</p><p class="small muted">The points go back to the member's wallet.</p>`; okText = 'Yes, reject'; }
      if (s === 'paid') {
        const ref = $(`[data-ref="${p.id}"]`);
        const utr = String(ref?.value || '').trim().replace(/\s+/g, ''), day = $(`[data-day="${p.id}"]`)?.value || '';
        if (!/^[A-Za-z0-9/-]{4,30}$/.test(utr)) { toast(p.kind !== 'bill_credit' ? 'Type the UTR (4 to 30 letters or numbers) first.' : 'Type the bill number first.', 5000); ref?.focus(); return; }
        body = { status: s, utr, paidOn: day };
        q = `<p>Mark <b>${pay}</b> to <b>${who}</b> as paid?</p><div class="preview"><span>${p.kind === 'bill_credit' ? 'Bill no.' : 'UTR'}</span><b class="mono">${esc(utr)}</b></div><div class="preview"><span>Date</span><b>${esc(day ? dateText(day) : 'today')}</b></div><p class="small muted">The member sees this UTR and date in Wallet. Check it against your bank app.</p>${kycNote}`;
        okText = 'Yes, mark paid';
      }
      if (!q) return;
      if (!(await confirmDialog(s === 'paid' ? 'Check the payment' : s === 'approved' ? 'Approve cash-out?' : 'Reject cash-out?', q, { okText, danger: s === 'rejected' }))) return;
      await save(b, p.id, body, s === 'paid' ? 'Marked paid' : s === 'approved' ? 'Approved' : 'Rejected');
    };
  },

  async flags(main) {
    main.innerHTML = h('Checks', '"Release" puts the held points back on the usual wait: they pay out when the hold days are over. "Stop" cancels them. Nobody is cut off automatically.') + '<div id="tt"></div>';
    const tbl = dataTable($('#tt'), {
      name: 'flags', label: 'member, code, reason', filters: Object.keys(linkFilters()).length ? linkFilters() : {}, empty: 'No checks. All clean.',
      onRow: (f) => { if (f.user_id) location.hash = `member/${f.user_id}`; },
      cells: { kind: (f) => { const k = FLAG_KINDS[f.kind]; return `<span class="chip kind-c ${tone(f.kind)}">${esc(k ? k[0] : String(f.kind || '').replace(/_/g, ' '))}</span>${k ? `<div class="small muted flag-why">${esc(k[1])}</div>` : ''}`; } },
      actions: (f) => (f.status === 'open' ? (f.user_id
        ? `<div class="row" style="gap:6px;flex-wrap:nowrap"><button class="btn tall two-l" data-id="${f.id}" data-s="cleared" aria-label="Release (pays after the usual wait)"><span>Release</span><small>(pays after the usual wait)</small></button><button class="btn ghost tall" data-id="${f.id}" data-s="confirmed" data-nm="${esc(f.member || '')}">Stop</button></div>`
        : `<button class="btn ghost tall" data-id="${f.id}" data-s="cleared">Noted</button>`) : ''),
    });
    main.onclick = async (e) => {
      const b = e.target.closest('[data-s]'); if (!b || b.disabled) return;
      e.stopPropagation();
      if (b.dataset.s === 'confirmed' && !(await confirmDialog('Stop these points?', `<p>The held points on this check are cancelled${b.dataset.nm ? ` for <b>${esc(b.dataset.nm)}</b>` : ''}. The member does not get them.</p><p class="small muted">Use Release instead if the scan or sale was real.</p>`, { okText: 'Yes, stop them', danger: true }))) return;
      b.disabled = true;
      try {
        const r = await api(`/api/admin/flags/${b.dataset.id}`, { status: b.dataset.s });
        toast(b.dataset.s === 'confirmed' ? 'Stopped' : r?.moved ? `Released: ${r.moved} line${r.moved === 1 ? '' : 's'} back on the usual wait` : 'Released', 4000);
        await refreshCounts(); side('flags'); tbl.reload();
      } catch (err) { b.disabled = false; toast(err.message, 4000); }
    };
  },
  async catalogue(main) {
    const [{ docs, maxMb }, { rows: products }] = await Promise.all([api('/api/admin/catalogue'), api('/api/admin/products')]);
    const fams = [...new Set(products.map((p) => p.category).filter(Boolean))].sort();
    const size = (b) => (!b ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
    main.innerHTML = h('Catalogue & videos', 'For retailers and electricians, under Wallet › More › Products & catalogues. Videos open in a new tab on the phone; nothing is embedded.') +
      `<datalist id="famlist">${fams.map((f) => `<option value="${esc(f)}">`).join('')}</datalist>
      <div class="grid2"><div class="card"><h3>Upload a PDF catalogue</h3><label class="f">Title</label><input id="ptitle" maxlength="80" placeholder="Our catalogue 2026">
        <label class="f">Family (optional)</label><input id="pfam" list="famlist" maxlength="60"><label class="f">PDF file, up to ${maxMb} MB</label><input id="pfile" type="file" accept="application/pdf,.pdf">
        <div id="perr"></div><button class="btn small" id="pup" style="margin-top:10px">Upload</button></div>
      <div class="card"><h3>Add a video link</h3><label class="f">Title</label><input id="vtitle" maxlength="80" placeholder="How to fit a 2-way switch">
        <label class="f">Family (optional)</label><input id="vfam" list="famlist" maxlength="60"><label class="f">Link (YouTube or any https:// page)</label><input id="vurl" maxlength="300" placeholder="https://youtu.be/..." autocapitalize="off">
        <div id="verr"></div><button class="btn small" id="vadd" style="margin-top:10px">Add video</button></div></div>` +
      table([
        { t: '', f: (x) => `<span class="chip ${x.kind === 'pdf' ? '' : 'wire'}">${x.kind === 'pdf' ? 'PDF' : 'Video'}</span>` },
        { t: 'Title', f: (x) => `<b>${esc(x.title)}</b><div class="small muted">${esc([x.family, x.kind === 'pdf' ? size(x.bytes) : x.url].filter(Boolean).join(' · '))}</div>` },
        { t: 'Added', f: (x) => dateText(x.createdAt) },
        { t: 'Shown', f: (x) => (x.active ? '<span class="chip ok">yes</span>' : '<span class="chip ghost">hidden</span>') },
        { t: '', f: (x) => `<a class="btn small ghost" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">Open</a> <button class="btn small ghost" data-doc="${x.id}" data-act="${x.active ? 'hide' : 'show'}">${x.active ? 'Hide' : 'Show'}</button> <button class="btn small ghost" data-doc="${x.id}" data-act="remove">Remove</button>` },
      ], docs, 'No catalogues or videos yet. Add the first one above.') +
      `<details class="fold card" id="howbox"><summary>How to fit and video, per product</summary><p class="small muted">Shown under each product in the member catalogue. Saved when you leave the box.</p>
        <input id="hq" placeholder="Search products" style="margin:6px 0 8px"><div id="howlist"></div></details>`;
    const draw = () => {
      const q = $('#hq').value.toLowerCase();
      $('#howlist').innerHTML = table([
        { t: 'Product', f: (p) => `<b>${esc(p.name)}</b><div class="small muted">${esc(p.category || '')}</div>` },
        { t: 'How to fit', f: (p) => `<textarea data-p="${p.id}" data-k="howTo" rows="2" maxlength="600" style="min-width:260px">${esc(p.how_to || '')}</textarea>` },
        { t: 'Video link', f: (p) => `<input data-p="${p.id}" data-k="video" maxlength="300" value="${esc(p.video_url || '')}" placeholder="https://" style="min-width:200px">` },
      ], products.filter((p) => p.active && (!q || p.name.toLowerCase().includes(q) || (p.category || '').toLowerCase().includes(q))).slice(0, 60), 'No products match.');
    };
    $('#hq').oninput = draw; draw();
    $('#howlist').onchange = async (e) => {
      const i = e.target.closest('[data-p]'); if (!i) return;
      try { await api(`/api/admin/products/${i.dataset.p}`, { [i.dataset.k]: i.value }); const p = products.find((x) => String(x.id) === i.dataset.p); if (p) p[i.dataset.k === 'howTo' ? 'how_to' : 'video_url'] = i.value; toast('Saved'); } catch (err) { toast(err.message, 4000); }
    };
    $('#pup').onclick = async () => {
      const f = $('#pfile').files[0];
      if (!f) return showError($('#perr'), new Error('Choose a PDF file.'));
      if (f.size > maxMb * 1048576) return showError($('#perr'), new Error(`The PDF is too big. Up to ${maxMb} MB.`));
      const b = $('#pup'); b.disabled = true; b.textContent = 'Uploading…';
      try { await api(`/api/admin/catalogue/pdf?title=${encodeURIComponent($('#ptitle').value)}&family=${encodeURIComponent($('#pfam').value)}`, undefined, { raw: new Blob([f], { type: 'application/pdf' }) }); toast('Catalogue uploaded'); route(); }
      catch (e) { showError($('#perr'), e); b.disabled = false; b.textContent = 'Upload'; }
    };
    $('#vadd').onclick = async () => {
      try { await api('/api/admin/catalogue/video', { title: $('#vtitle').value, family: $('#vfam').value, url: $('#vurl').value }); toast('Video added'); route(); } catch (e) { showError($('#verr'), e); }
    };
    main.onclick = async (e) => {
      const b = e.target.closest('[data-doc]'); if (!b) return;
      if (b.dataset.act === 'remove' && !confirm('Remove this from the catalogue? A PDF file is deleted from the server.')) return;
      try { await api(`/api/admin/catalogue/${b.dataset.doc}`, b.dataset.act === 'remove' ? { remove: true } : { active: b.dataset.act === 'show' }); toast('Saved'); route(); } catch (err) { toast(err.message, 4000); }
    };
  },

  async sms(main) {
    const o = await api('/api/admin/sms');
    const owner = isOwner();
    const N0 = (n) => Number(n || 0).toLocaleString('en-IN');
    const ago = (t) => { if (!t) return 'never'; const s = Math.round((Date.now() - new Date(String(t).replace(' ', 'T') + 'Z')) / 1000); return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : dateText(t); };
    const phones = o.phones || [];
    const live = phones.find((p) => p.online && !p.expired);
    const soon = phones.find((p) => !p.expired && p.days_left != null && p.days_left <= 14);
    const STATUS = { sent: 'Sent', failed: 'Failed', queued: 'Waiting', sending: 'Sending', expired: 'Too late, dropped' };
    const today = o.today || {}, codes = o.codes || {}, notices = o.notices || {};
    // Sign-in codes and other messages have separate budgets, so a big notice run never blocks sign-in.
    const budget = (title, sub, b, hourMax, dayMax) => {
      const pct = (n, m) => (m ? Math.min(100, Math.round((Number(n || 0) / m) * 100)) : 0);
      const tone = (n, m) => (m && n >= m ? 'bad' : m && n >= m * 0.8 ? 'warn' : '');
      return `<div class="card"><h3>${title}</h3><p class="small muted">${sub}</p>
        <div class="kv"><span>This hour</span><span><b class="${tone(b.lastHour, hourMax)}">${N0(b.lastHour)}</b> <span class="small muted">of ${N0(hourMax)}</span> <span class="rate"><i style="width:${pct(b.lastHour, hourMax)}%"></i></span></span></div>
        <div class="kv"><span>Last 24 hours</span><span><b class="${tone(b.lastDay, dayMax)}">${N0(b.lastDay)}</b> <span class="small muted">of ${N0(dayMax)}</span> <span class="rate"><i style="width:${pct(b.lastDay, dayMax)}%"></i></span></span></div>
        <div class="kv"><span>Waiting to go</span><b>${N0(b.waiting)}</b></div></div>`;
    };
    const phoneMode = o.mode === 'phone';
    const WAYS = [
      ['', 'Not yet', 'You can already set up products, points and labels: you sign in from %APP%, without a code. But electricians, shops and customers cannot sign in.'],
      ['httpsms', 'Your own Android phone, with the httpSMS app', 'Easiest to start. Make an account on httpsms.com, put its app on an Android phone with a SIM, and paste the key here. The SMS goes out from your own number and your SIM plan pays for it. The text passes through httpSMS.'],
      ['sms', 'An SMS company', 'Best for many members. Take a plan with any Indian SMS company, get your SMS text approved there (called DLT), and paste the web address they give you. Put {phone} and {otp} where the number and the code go.'],
      ['phone', 'Your own phone app', 'Only if you have an Android app made for this server. No outside company sees the codes. This also sends the warranty SMS to customers.'],
    ];
    const lock = owner && !o.fixed ? '' : ' disabled';
    const top = h('Sign-in codes', 'Members sign in with a 6-digit code that comes by SMS. Pick how it is sent.') + `
      ${o.modeProblem ? `<div class="err" role="alert" style="margin:0 0 14px;font-size:13px">${esc(o.modeProblem)}</div>` : ''}
      ${o.mode === 'dev' ? '<div class="card tint"><b>This is a demo.</b> <span class="muted">Codes show on the screen and no SMS goes out.</span></div>' : ''}
      <form class="card" id="smsway">${o.fixed ? '<p class="small muted">This is fixed in the server settings.</p>' : ''}${WAYS.map(([id, name, note]) => `<label class="way"><input type="radio" name="way" value="${id}"${o.choice === id ? ' checked' : ''}${lock}><span><b>${name}</b><span class="muted small">${note}</span></span></label>`).join('')}
        <div data-way="httpsms" hidden><label class="f" for="skey">Key${o.hasKey ? ' (saved; empty keeps it)' : ''}</label><input id="skey" type="password" autocomplete="off" maxlength="200"${lock}>
          <label class="f" for="sfrom">10-digit number of that phone</label><input id="sfrom" inputmode="numeric" maxlength="10" value="${esc(o.from || '')}"${lock}></div>
        <div data-way="sms" hidden><label class="f" for="surl">Web address${o.hasUrl ? ` (saved: ${esc(o.urlHost)}; empty keeps it)` : ''}</label><input id="surl" autocomplete="off" maxlength="600" placeholder="https://…{phone}…{otp}…"${lock}></div>
        ${lock ? (o.fixed ? '' : ownerOnly('change this')) : '<div class="tools" style="margin-top:14px"><button class="btn tall" id="ssms">Save</button></div>'}</form>`;
    const phonePart = !phoneMode ? '' : `
      ${soon ? `<div class="card tint"><b>${esc(soon.name)}: pairing ends ${soon.days_left ? `in ${N0(soon.days_left)} day${soon.days_left === 1 ? '' : 's'}` : 'today'}.</b> <span class="muted">A pairing lasts 180 days. ${owner ? 'Make a new pairing code and type it in the app before then.' : 'Ask the owner to pair it again.'}</span></div>` : ''}
      <div class="stats">
        <div class="stat"><div class="n ${live ? '' : 'bad'}" style="${live ? 'color:var(--ok)' : ''}">${live ? 'Online' : 'Offline'}</div><div class="l">${live ? `${esc(live.name)}${live.battery != null ? ` · battery ${esc(live.battery)}%` : ''}` : phones.length ? 'No paired phone has checked in for over 90 seconds. Customers cannot sign in by SMS.' : 'No phone paired yet.'}</div></div>
        <div class="stat"><div class="n">${N0(today.sent)}</div><div class="l">Sent in 24 hours${today.failed ? ` · ${N0(today.failed)} failed` : ''}${today.expired ? ` · ${N0(today.expired)} dropped` : ''}</div></div>
        <div class="stat"><div class="n">${N0(o.lastHour)}<small class="muted" style="font-size:.5em"> / ${N0(o.hourMax)}</small></div><div class="l">All messages this hour (the limit protects your SIM)</div></div>
      </div>
      <div class="grid2" style="align-items:start">
        ${budget('Sign-in codes', 'OTP codes for members signing in.', codes, o.hourMax, o.dayMax)}
        ${budget('Notices', 'Other messages the phone sends, such as reminders.', notices, notices.hourMax, notices.dayMax)}
      </div>
      <div class="card"><h3>Paired phones</h3>${table([
        { t: 'Phone', f: (p) => `<b>${esc(p.name || 'Phone')}</b>${p.app_version ? `<div class="small muted">app ${esc(p.app_version)}</div>` : ''}` },
        { t: 'Status', f: (p) => (p.expired ? '<span class="chip bad">Pairing ended</span>' : p.online ? '<span class="chip ok">Online</span>' : '<span class="chip ghost">Offline</span>') },
        { t: 'Last seen', f: (p) => esc(ago(p.last_seen)) },
        { t: 'Battery', num: 1, f: (p) => (p.battery == null ? '<span class="muted">—</span>' : `<span class="${p.battery < 20 ? 'bad' : ''}">${esc(p.battery)}%</span>`) },
        { t: 'Pairing ends', f: (p) => (p.expired ? '<span class="bad">Ended, pair again</span>' : `<span class="${p.days_left <= 14 ? 'warn' : ''}">in ${N0(p.days_left)} day${p.days_left === 1 ? '' : 's'}</span><div class="small muted">${esc(dateText(p.expires_at))}</div>`) },
        { t: '', f: (p) => (owner ? `<button class="btn ghost tall danger" data-rm="${esc(p.id)}" data-nm="${esc(p.name || 'this phone')}">Remove</button>` : '') },
      ], phones, 'No phone paired yet.')}${owner ? '' : ownerOnly('pair or remove an SMS phone')}</div>
      <div class="grid2" style="align-items:start">
        ${owner ? `<div class="card"><h3>Pair a phone</h3>
          <ol class="small" style="padding-left:18px;line-height:1.7">
            <li>Install <b>%APP% SMS</b> on the Android phone whose SIM will send the codes.</li>
            <li>Open it, allow SMS and notifications, and let it run in the background.</li>
            <li>Make a pairing code here and type it in the app. The pairing lasts 180 days.</li>
          </ol>
          <button class="btn tall" id="mkpair">Make pairing code</button>
          <div id="pairout" style="margin-top:12px"></div>
        </div>` : ''}
        <div class="card"><h3>Send a test SMS</h3><p class="muted small">Goes from the paired phone to the number you type.</p>
          <div class="row"><input id="tphone" inputmode="numeric" maxlength="10" placeholder="10-digit mobile" style="flex:1"><button class="btn tall" id="tsend">Send test</button></div>
        </div>
      </div>
      <div class="card"><h3>Last 30 messages</h3>${table([
        { t: 'To', f: (r) => esc(r.to_phone) },
        { t: 'What', f: (r) => (r.kind === 'otp' ? 'Sign-in code' : esc(r.kind)) },
        { t: 'Status', f: (r) => esc(STATUS[r.status] || r.status) + (r.error ? ` <span class="muted small">${esc(r.error)}</span>` : '') },
        { t: 'Asked', f: (r) => esc(ago(r.created_at)) },
      ], o.recent || [], 'No messages yet.')}</div>`;
    main.innerHTML = top + phonePart;
    const showWay = () => { const w = $('#smsway input[name=way]:checked')?.value || ''; $$('#smsway [data-way]').forEach((x) => { x.hidden = x.dataset.way !== w; }); };
    showWay(); $('#smsway').onchange = showWay;
    $('#smsway').onsubmit = async (e) => {
      e.preventDefault(); const b = $('#ssms'); if (!b || b.disabled) return; b.disabled = true;
      try { await api('/api/admin/sms/choice', { mode: $('#smsway input[name=way]:checked')?.value || '', key: $('#skey').value, from: $('#sfrom').value, url: $('#surl').value }); toast('Saved'); PAGES.sms(main); }
      catch (er) { toast(`Not saved: ${er.message}`, 6000); b.disabled = false; }
    };
    if ($('#mkpair')) $('#mkpair').onclick = async () => {
      const b = $('#mkpair'); if (b.disabled) return; b.disabled = true;
      try { const r = await api('/api/admin/sms/pair-code', {}); $('#pairout').innerHTML = `<div class="pair-code" style="font:700 34px/1.1 var(--mono, monospace);letter-spacing:.12em">${esc(r.code)}</div><p class="muted small">Type this in the app within ${esc(r.minutes)} minutes. Server: <b>${esc(r.server)}</b></p>`; }
      catch (e) { toast(`No pairing code: ${e.message}`, 6000); }
      finally { b.disabled = false; }
    };
    if ($('#tsend')) $('#tsend').onclick = async () => {
      const b = $('#tsend'); if (b.disabled) return; b.disabled = true;
      try { await api('/api/admin/sms/test', { phone: $('#tphone').value }); toast('Test SMS queued'); setTimeout(() => { if (document.body.contains(main) && location.hash.startsWith('#sms')) PAGES.sms(main); }, 4000); }
      catch (e) { toast(`Not sent: ${e.message}`, 6000); }
      finally { b.disabled = false; }
    };
    main.onclick = async (e) => {
      const b = e.target.closest('[data-rm]'); if (!b || b.disabled) return;
      const yes = await confirmDialog(`Remove ${b.dataset.nm}?`, '<p>It stops sending sign-in codes at once. Members cannot get a code by SMS until a phone is paired again.</p>', { okText: 'Yes, remove', danger: true });
      if (!yes) return;
      b.disabled = true;
      try { const r = await api(`/api/admin/sms/${b.dataset.rm}/remove`, {}); toast(r.removed ? 'Phone removed' : 'It was already removed'); PAGES.sms(main); }
      catch (er) { b.disabled = false; toast(`Not removed: ${er.message}`, 6000); }
    };
  },
  async settings(main) {
    const { settings: s, defaults: dflt = {}, ranges = {} } = await api('/api/admin/settings');
    const F = [
      ['Points split', [['retailerNowPct', 'Retailer: % paid at their scan (rest when fitted)'], ['electricianNowPct', 'Electrician: % paid at their scan (100 = all at once; below 100 the rest waits for the shop to record the sale)'], ['retailerPctOfRlp', 'Retailer points for products with none set, % of RLP (0 = off: only points you set are paid)'], ['electricianPctOfRlp', 'Electrician points for products with none set, % of RLP (0 = off: only points you set are paid)']]],
      ['Safety', [['holdPoints', 'Hold points on a check (in a shop, no location, over the daily limit, not billed) until an admin releases them — off: they are paid at once and only flagged', 'yesno'], ['holdDays', 'Days before points can be cashed'], ['heldAutoReleaseDays', 'Days before an inside-shop scan is released'], ['shopRadiusM', '"Inside a shop" distance (metres)'], ['retailerDailyCap', 'Retailer scans a day before hold'], ['electricianDailyCap', 'Electrician scans a day before hold'], ['approveLateScanDays', 'Scans before approval that still count (days)'],
        ['gpsAccuracyM', 'A scan whose phone location is rougher than this (metres) waits like an inside-shop scan'], ['customerDailySales', 'Units one customer number can get in a day (all shops together)']]],
      ['Guarantee & warranty', [['defaultGuaranteeMonths', 'Standard guarantee (months), piece-to-piece, when the product and its group set none'], ['defaultWarrantyMonths', 'Standard warranty (months), repair, when the product and its group set none'], ['saleBackdateDays', 'A shop can record a sale up to this many days back']]],
      ['Money', [['minPayout', 'Smallest cash-out (₹)'], ['tdsThreshold', 'TDS above this a year (₹, sec. 194R: confirm with CA)'], ['adjustApproveAbove', "A hand adjustment above this many points waits for a second owner's approval"]]],
      ['Stockists and channel partners', [['partnerPointsPct', 'Channel partner: % of the retailer points on each sale (100 = same as a retailer). His scan is a sale like a retailer\'s: the warranty starts.'],
        ['stockistPointsPct', 'Stockist: % of the retailer points when they receive a unit (0 = none). Their scan is a stock receipt: no warranty starts, the shop that sells it still earns in full.']]],
      ['Joining', [['officePhone', 'Office mobile on the waiting-for-approval screen (Call and WhatsApp buttons). Empty: the phone in Company settings', 'text'], ['approvalTime', 'How long approval takes, as new members see it', 'text'], ['showJoinedShops', 'Show approved shops that gave their place on the "Where to buy" page (name, town and phone)', 'yesno']]],
    ];
    // A hand-adjustment approval limit, once the server has one (its name is not fixed yet).
    const known = new Set(F.flatMap(([, f]) => f.map(([k]) => k)));
    Object.keys(s).filter((k) => /adjust/i.test(k) && !known.has(k)).forEach((k) => F.find(([g]) => g === 'Money')[1].push([k, 'Hand adjustments above this many points wait for a second owner\'s approval']));
    // The allowed range and the default under each rule (the server refuses anything outside it).
    const hint = (k) => { const r = ranges[k], d = dflt[k]; const n = (v) => Number(v).toLocaleString('en-IN'); const hasD = d != null && d !== ''; return r || hasD ? `<small class="rng">${r ? `Allowed ${n(r[0])} to ${n(r[1])}` : ''}${r && hasD ? ' · ' : ''}${hasD ? `default ${esc(typeof d === 'number' ? n(d) : d)}` : ''}</small>` : ''; };
    const owner = isOwner();
    const lookRow = `<div class="card"><h3>Look</h3><p class="muted small">Every member phone opens in this look. Anyone can still pick another from the round button at the top; their pick stays on their phone. This admin always uses its own light look.</p>
      <div class="choices" id="lookDef">${LOOKS.map(([k, n, d], i) => `<button type="button" data-n="${i + 1}" class="${Number(s.look) === i + 1 ? 'on' : ''}" title="${d}">${n}</button>`).join('')}</div></div>`;
    const kycRow = `<div class="card"><h3>KYC before cash-out</h3><p class="muted small">Not needed: a UPI ID or a bank account is enough, and a PAN is asked only when rewards pass ₹20,000 in a year. Needed: Aadhaar, PAN, photos and your approval first.</p>
      <div class="choices" id="kycDef">${[['1', 'Needed'], ['0', 'Not needed']].map(([n, l]) => `<button type="button" data-n="${n}" class="${String(Number(s.kycForPayout ?? 0)) === n ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    // A yes/no rule (holdPoints): two buttons like the KYC switch, saved as 1 or 0. Not data-k: a button has no value.
    const yesNo = (k) => { const v = String(Number(s[k] ?? dflt[k] ?? 0) ? 1 : 0); return `<div class="choices" data-yn="${k}" role="group">${[['1', 'On'], ['0', 'Off']].map(([n, l]) => `<button type="button" data-n="${n}" class="${v === n ? 'on' : ''}" aria-pressed="${v === n}">${l}</button>`).join('')}</div>`; };
    const ynHint = (k) => (dflt[k] != null && dflt[k] !== '' ? `<small class="rng">default ${Number(dflt[k]) ? 'on' : 'off'}</small>` : '');
    main.innerHTML = h('Rules', 'Changes apply to new scans from now on.', owner ? '<button class="btn" id="ssave2">Save rules</button>' : '') + (owner ? '' : ownerOnly('change the rules or the KYC switch')) + kycRow + lookRow +F.map(([g, fields]) => `<div class="card"><h3>${esc(g)}</h3>${fields.map(([k, l, t]) => (t === 'yesno' ? `<div class="kv"><span>${l}${ynHint(k)}</span>${yesNo(k)}</div>` : `<div class="kv"><span>${l}${hint(k)}</span><input data-k="${k}" value="${esc(s[k] ?? '')}" ${t === 'text' ? 'style="width:190px;padding:7px"' : 'inputmode="decimal" style="width:110px;padding:7px;text-align:right"'}></div>`)).join('')}</div>`).join('') +
      (owner ? '<div class="tools"><button class="btn" id="ssave">Save rules</button></div>' : '');
    if (!owner) { $$('[data-k], #kycDef button, #lookDef button, [data-yn] button', main).forEach((x) => { x.disabled = true; }); return; }
    $$('[data-yn]', main).forEach((c) => { c.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $$('button', c).forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); }; });
    $('#kycDef').onclick =(e) => { const b = e.target.closest('button'); if (!b) return; $$('#kycDef button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('#lookDef').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $$('#lookDef button').forEach((x) => x.classList.toggle('on', x === b)); };
    $('#ssave2').onclick = () => $('#ssave').click();
    $('#ssave').onclick = async () => { const body = {}; $$('[data-k]', main).forEach((i) => { body[i.dataset.k] = i.value; });
      const lk = $('#lookDef button.on'); if (lk) body.look = lk.dataset.n; const kd = $('#kycDef button.on'); if (kd) body.kycForPayout = kd.dataset.n;
      $$('[data-yn]', main).forEach((c) => { const on = $('button.on', c); if (on) body[c.dataset.yn] = on.dataset.n; });
      const btns = $$('#ssave, #ssave2'); btns.forEach((x) => { x.disabled = true; });
      try { await api('/api/admin/settings', body); toast('Saved'); } catch (e) { toast(`Not saved: ${e.message}`, 6000); } finally { btns.forEach((x) => { x.disabled = false; }); } };
  },
};

Object.assign(PAGES, v3Pages({ h, table, dotMap, refreshCounts, isAdmin, isOwner, crumb, route, side }));
Object.assign(PAGES, gapPages({ h, table, route }));
Object.assign(PAGES, productPages({ h, route, isOwner }));

// A plain dot map from the scan locations (no map tiles, nothing loaded from outside).
function dotMap(dots) {
  if (!dots.length) return '<div class="empty">No located installs yet.</div>';
  const lats = dots.map((d) => d.lat), lngs = dots.map((d) => d.lng);
  const [a, b, c, e] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const pad = 0.02, W = 520, H = 360;
  const x = (lng) => ((lng - c + pad) / (e - c + 2 * pad || 1)) * W, y = (lat) => H - ((lat - a + pad) / (b - a + 2 * pad || 1)) * H;
  return `<svg class="dots" viewBox="0 0 ${W} ${H}" role="img" aria-label="Map of installs">${dots.map((d) => `<circle cx="${x(d.lng).toFixed(1)}" cy="${y(d.lat).toFixed(1)}" r="4" fill="${d.kind === 'sale' || d.kind === 'customer' ? 'var(--accent)' : '#ffb020'}" fill-opacity=".75"/>`).join('')}</svg>`;
}
