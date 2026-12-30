// Member 360 (#member/<id>): one page for everything about one member, with
// every change audited on the server. Tabs: Profile, KYC, Ledger, Scans,
// Redemptions, Warranties, Referrals, Notes, Activity.
import { $, $$, api, esc, rupees, dateText, toast, roleName } from '../app.js';
import { ic } from './icons.js';
import { dataTable } from './table.js';

const TABS = [['profile', 'Profile'], ['kyc', 'KYC'], ['ledger', 'Ledger'], ['scans', 'Scans'], ['redemptions', 'Redemptions'], ['warranties', 'Warranties'], ['referrals', 'Referrals'], ['notes', 'Notes'], ['activity', 'Activity']];
// Retailers and electricians: what they scanned comes first.
const orderTabs = (m) => (['retailer', 'electrician', 'stockist', 'partner'].includes(m.role) ? ['scans', 'ledger', 'redemptions', 'warranties', 'referrals', 'profile', 'kyc', 'notes', 'activity'] : m.role === 'customer' ? ['warranties', 'scans', 'profile', 'referrals', 'notes', 'activity', 'ledger', 'redemptions', 'kyc'] : TABS.map(([t]) => t)).map((t) => TABS.find(([x]) => x === t));
const ST_CHIP = { approved: 'ok', pending: 'warn', rejected: 'bad', blocked: 'bad' };
const KYC_CHIP = { none: ['ghost', 'KYC not started'], submitted: ['warn', 'KYC under review'], approved: ['ok', 'KYC approved'], rejected: ['bad', 'KYC rejected'] };
const PHOTOS = [['aadhaar_front', 'Aadhaar front'], ['aadhaar_back', 'Aadhaar back'], ['pan_photo', 'PAN card'], ['passbook_photo', 'Passbook / cheque']];
const N = (v) => Number(v || 0).toLocaleString('en-IN');
const when = (t) => { if (!t) return ''; const d = new Date(String(t).replace(' ', 'T') + (String(t).length > 10 ? 'Z' : '')); return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }); };
const ago = (t) => { if (!t) return 'never'; const dd = Math.floor((Date.now() - new Date(String(t).replace(' ', 'T') + 'Z')) / 86400000); return dd <= 0 ? 'today' : dd === 1 ? 'yesterday' : `${dd} days ago`; };
const isMember = (m) => ['retailer', 'electrician', 'stockist', 'partner'].includes(m.role);
const WHAT = { 'member.edit': 'Profile changed', 'points.adjust': 'Points adjusted', 'points.credit_code': 'Code credited', 'points.reopen': 'Scan reopened', 'kyc.submit': 'KYC sent', 'kyc.approve': 'KYC approved', 'kyc.reject': 'KYC rejected', 'kyc.edit': 'KYC edited by staff', 'kyc.photo': 'KYC photo replaced by staff', 'kyc.reveal': 'Account number shown', approve: 'Approved', reject: 'Sign-up rejected', block: 'Blocked', unblock: 'Unblocked', joined: 'Joined', 'deleted own data': 'Deleted own data' };
const PST = { requested: 'asked', approved: 'under process', on_hold: 'on hold', paid: 'transferred', rejected: 'rejected' };
const whoText = (w) => (/^user:/.test(w || '') ? 'the member' : w);
const fileUrl = (n) => `/api/admin/kyc-file/${encodeURIComponent(n)}`;

export function dialog(title, body, { okText = 'Save', danger = false, ok, wire, big = false, onClose } = {}) {
  const el = document.createElement('div');
  el.className = `m-dlg${big ? ' big' : ''}`;
  el.innerHTML = `<div class="box" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header><h3></h3><button class="btn ghost icon" data-x aria-label="Close">${ic('x')}</button></header>
    <div class="b">${body}<div class="dlg-err" data-err></div></div>
    <footer><button class="btn ghost" data-x>Cancel</button><button class="btn ${danger ? 'danger' : ''}" data-ok>${esc(okText)}</button></footer></div>`;
  $('header h3', el).textContent = title;
  document.body.append(el);
  const close = () => { el.remove(); document.removeEventListener('keydown', esc_); onClose?.(); };
  const esc_ = (e) => { if (e.key === 'Escape' && [...document.querySelectorAll('.m-dlg')].pop() === el) close(); }; // only the top one
  document.addEventListener('keydown', esc_);
  el.addEventListener('click', (e) => { if (e.target === el || e.target.closest('[data-x]')) close(); });
  const okBtn = $('[data-ok]', el);
  okBtn.onclick = async () => {
    okBtn.disabled = true; $('[data-err]', el).textContent = '';
    try { await ok(el); close(); } catch (e) { $('[data-err]', el).textContent = e.message; okBtn.disabled = false; }
  };
  wire?.(el);
  setTimeout(() => ($('input:not([type=checkbox]):not([type=file]), select, textarea', el) || (big ? okBtn : null))?.focus(), 30);
  return el;
}
// Ask before something that is hard to undo. Resolves true on the OK button, false on Cancel / Esc.
export function confirmDialog(title, body, { okText = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let yes = false;
    dialog(title, body, { okText, danger, big: true, ok: async () => { yes = true; }, onClose: () => resolve(yes) });
  });
}
export const adjustLimitOf = (s) => {
  if (s && s.adjustApproveAbove != null && Number.isFinite(Number(s.adjustApproveAbove))) return Number(s.adjustApproveAbove);
  const k = Object.keys(s || {}).find((x) => /adjust/i.test(x) && Number.isFinite(Number(s[x])) && Number(s[x]) > 0);
  return k ? Number(s[k]) : null;
};
function lightbox(src, cap) {
  const el = document.createElement('div');
  el.className = 'lbx';
  el.innerHTML = `<img src="${esc(src)}" alt="${esc(cap)}"><div class="cap">${esc(cap)} · click or Esc to close</div>`;
  const close = () => { el.remove(); document.removeEventListener('keydown', k); };
  const k = (e) => { if (e.key === 'Escape') close(); };
  el.onclick = close; document.addEventListener('keydown', k);
  document.body.append(el);
}
const need = (v, n, msg) => { if (String(v || '').trim().length < n) throw new Error(msg); return String(v).trim(); };

export async function memberPage(main, id, { h, dotMap, refreshCounts, crumb, isOwner = () => true }) {
  const trailOf = (label) => (crumb ? crumb(label) : `<a href="#members">Members</a> / ${esc(label)}`);
  let r;
  try { r = await api(`/api/admin/member/${encodeURIComponent(id)}`); } catch (e) {
    if (e.status === 404) { main.innerHTML = h('Member not found', '', '', trailOf('Not found')) + '<div class="card empty">No member with this number.</div>'; return; }
    throw e;
  }
  const { member: m, kyc: k, kpi, dots, reasons, links = {} } = r;
  const scanner = ['retailer', 'electrician', 'stockist', 'partner'].includes(m.role);
  const tab = new URLSearchParams(location.hash.split('?')[1] || '').get('tab') || (scanner ? 'scans' : m.role === 'customer' ? 'warranties' : 'profile');
  const name = m.name || m.shopName || 'Member';
  const initials = name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const kc = KYC_CHIP[k.status] || KYC_CHIP.none;
  const reload = (t = tab) => { const want = `member/${m.id}?tab=${t}`; if (location.hash.slice(1) === want) memberPage(main, id, { h, dotMap, refreshCounts, crumb, isOwner }); else location.hash = want; };

  main.innerHTML = `<div class="crumb m-crumb">${trailOf(name)}</div>
    <section class="m360-h"><span class="av">${esc(initials)}</span><div class="who">
      <h1>${esc(name)} <span class="chip ghost">${esc(roleName(m.role))}</span> <span class="chip ${ST_CHIP[m.status] || 'ghost'}">${esc(m.status)}</span>${isMember(m) ? ` <span class="chip ${kc[0]}">${kc[1]}</span>` : ''}</h1>
      <div class="meta">${m.phone ? `<span>${ic('phone')}<span class="mono">${esc(m.phone)}</span></span>` : ''}${m.town || m.district ? `<span>${ic('map-pin')}${esc([m.town, m.district, m.state].filter(Boolean).join(', '))}</span>` : ''}
        ${m.shop ? `<span>${ic('store')}${esc(m.shop.ledger)}${m.shop.firm ? ` <span class="muted">· ${esc(m.shop.firm)}</span>` : ''}</span>` : m.shopName ? `<span>${ic('store')}${esc(m.shopName)} <span class="chip ghost">not linked to Tally</span></span>` : ''}
        <span>${ic('calendar')}Joined ${dateText(m.createdAt)}</span>${m.oldId ? `<span class="muted">Old #${esc(m.oldId)}</span>` : ''}</div></div>
      <div class="acts">${m.status === 'pending' ? `<button class="btn" data-do="approve">${ic('check')}Approve</button><button class="btn ghost" data-do="reject">Reject</button>` : ''}
        ${isMember(m) && isOwner() ? `<button class="btn ghost" data-do="adjust">${ic('coins')}Adjust points</button>` : ''}
        <details class="more"><summary class="btn ghost">More</summary><div class="more-menu"><button data-do="edit">${ic('pencil')}Edit details</button>
        ${isMember(m) ? `<button data-do="credit">${ic('qr-code')}Credit a code</button>` : ''}
        ${['admin', 'godown'].includes(m.role) ? '' : `<button data-do="role">Change role</button><button data-do="shop">${ic('store')}Change shop</button>`}
        ${m.status === 'approved' && !['admin', 'godown'].includes(m.role) ? `<button class="danger" data-do="block">${ic('ban')}Block</button>` : m.status === 'blocked' ? `<button data-do="unblock">Unblock</button>` : ''}</div></details></div></section>
    <section class="kpis k6">
      <div class="kpi"><span>Ready to cash</span><b>${rupees(kpi.available)}</b><em>${kpi.requested ? `${rupees(kpi.requested)} asked` : 'nothing asked'}</em></div>
      <div class="kpi"><span>On the way</span><b>${rupees(kpi.pending)}</b><em>${kpi.held ? `${rupees(kpi.held)} on hold` : 'in the hold days'}</em></div>
      <div class="kpi"><span>Earned in all</span><b>${rupees(kpi.earned)}</b><em>${rupees(kpi.redeemed)} redeemed</em></div>
      <div class="kpi"><span>Scans</span><b>${N(kpi.scans)}</b><em>last ${ago(kpi.lastScan)}</em></div>
      <div class="kpi"><span>${m.role === 'electrician' ? 'Verified installs' : 'Warranties'}</span><b>${N(kpi.warranties)}</b><em>${N(kpi.referrals)} referrals</em></div>
      <div class="kpi"><span>Last sign-in</span><b style="font-size:16px;padding-top:4px">${kpi.lastLogin ? ago(kpi.lastLogin) : 'never'}</b><em>${kpi.notes ? `${kpi.notes} note${kpi.notes > 1 ? 's' : ''}` : 'no notes'}</em></div>
    </section>
    <nav class="st-tabs m-tabs" id="m-tabs">${orderTabs(m).filter(([t]) => t !== 'kyc' || isMember(m) || k.status !== 'none').map(([t, l]) => { const n = { scans: kpi.scans, ledger: kpi.ledger, redemptions: kpi.redemptions, warranties: kpi.warranties, referrals: kpi.referrals, notes: kpi.notes }[t]; return `<a href="#member/${m.id}?tab=${t}" data-tab="${t}" class="${t === tab ? 'on' : ''}">${l}${t === 'kyc' && k.status === 'submitted' ? ' <em class="warn">review</em>' : n !== undefined ? ` <em>${N(n)}</em>` : ''}</a>`; }).join('')}</nav>
    <div id="m-pane"></div>`;

  const pane = $('#m-pane');
  const edit = async (changes, reason) => { const out = await api(`/api/admin/member/${m.id}/edit`, { changes, reason }); return out; };

  // ---------- header actions ----------
  main.onclick = async (e) => {
    const b = e.target.closest('[data-do]'); if (!b) return;
    const act = b.dataset.do;
    if (act === 'edit') { location.hash = `member/${m.id}?tab=profile`; setTimeout(() => $('.m-form input')?.focus(), 200); return; }
    if (act === 'approve') {
      dialog('Approve member', `<p class="small muted">${esc(name)} can scan and earn. Scans from before approval within the late-scan window are counted.</p>`, { okText: 'Approve', ok: async () => { await api(`/api/admin/people/${m.id}/approve`, {}); toast('Approved'); await refreshCounts(); reload(); } });
    } else if (act === 'reject' || act === 'block' || act === 'unblock') {
      const t = { reject: 'Reject sign-up', block: 'Block member', unblock: 'Unblock member' }[act];
      dialog(t, `<p class="small muted">${act === 'block' ? 'Their points stop and they are signed out on every phone.' : act === 'unblock' ? 'They can sign in and earn again.' : 'They cannot earn. They can ask again later.'}</p><label class="f">Reason (kept in the audit log)</label><input data-r maxlength="200" placeholder="At least 3 letters">`,
        { okText: t.split(' ')[0], danger: act !== 'unblock', ok: async (el) => { const reason = need($('[data-r]', el).value, 3, 'Write a reason.'); await api(`/api/admin/people/${m.id}/${act}`, { note: reason }); toast('Done'); await refreshCounts(); reload(); } });
    } else if (act === 'adjust') {
      if (!isOwner()) { toast('Only the owner can adjust points.', 4000); return; }
      const lim = adjustLimitOf((await api('/api/admin/settings').catch(() => ({}))).settings);
      dialog('Adjust points', `<p class="small muted">Adds or takes away points by hand. Ready to cash now: <b>${rupees(kpi.available)}</b>.${lim != null ? ` Above ${N(lim)} points (added or taken) it waits for a second owner's approval.` : ''}</p>
        <div class="grid2"><div><label class="f">Points (use minus to take away)</label><input data-a type="number" step="1" placeholder="e.g. 250 or -100"></div><div><label class="f">Proof (photo or PDF, optional)</label><input data-p type="file" accept="image/*,application/pdf"></div></div>
        <label class="f">Reason (the member sees it in History)</label><textarea data-r rows="2" maxlength="200" placeholder="At least 5 letters, e.g. Diwali scheme bonus"></textarea>
        <label class="check" style="margin-top:10px"><input type="checkbox" data-n> <span>Allow the balance to go below zero</span></label>
        <div class="preview"><span>Balance after</span><b data-after>${rupees(kpi.available)}</b></div>`,
      { okText: 'Next', wire: (el) => { $('[data-a]', el).oninput = () => { const v = Math.round(Number($('[data-a]', el).value) || 0), after = kpi.available + v; $('[data-after]', el).innerHTML = `<span class="${after < 0 ? 'neg' : ''}">${rupees(after)}</span>`; }; },
        ok: async (el) => {
          const amount = Math.round(Number($('[data-a]', el).value));
          if (!amount) throw new Error('Type the points (not 0).');
          const reason = need($('[data-r]', el).value, 5, 'Write a reason of at least 5 letters.');
          const f = $('[data-p]', el).files[0];
          if (f && f.size > 6 * 1024 * 1024) throw new Error('The proof is over 6 MB.');
          const large = lim != null ? Math.abs(amount) > lim : Math.abs(amount) >= 10000, waitsHere = lim != null && large;
          const after = waitsHere ? kpi.available : kpi.available + amount;
          const yes = await confirmDialog(amount > 0 ? 'Add points?' : 'Take points away?', `<p><b>${amount > 0 ? 'Add' : 'Take away'} ${N(Math.abs(amount))} points</b> ${amount > 0 ? 'to' : 'from'} <b>${esc(name)}</b>.</p>
            <div class="preview"><span>Ready to cash now</span><b>${rupees(kpi.available)}</b></div><div class="preview"><span>${waitsHere ? 'Ready to cash after (until approved)' : 'After this'}</span><b class="${after < 0 ? 'neg' : ''}">${rupees(after)}</b></div>
            <p class="small muted">Reason: ${esc(reason)}</p>
            ${large ? `<p class="note warn-note">Large amount. ${lim != null ? `Above ${N(lim)} points it` : 'If it is over the approval limit, it'} goes to <b>pending</b>: nothing changes in the balance until a second owner approves it.</p>` : ''}`,
          { okText: amount > 0 ? `Yes, add ${N(amount)}` : `Yes, take ${N(-amount)}` });
          if (!yes) throw new Error('Not saved. Check the points and press Next again.');
          let proof = '';
          if (f) proof = (await api(`/api/admin/member/${m.id}/proof`, undefined, { raw: f })).name;
          const out = await api(`/api/admin/member/${m.id}/adjust`, { amount, reason, allowNegative: $('[data-n]', el).checked, proof });
          const waits = out.pending || out.status === 'pending' || out.needsApproval || out.waiting;
          toast(waits ? (out.note || `${N(Math.abs(amount))} points wait for a second owner's approval (pending)`) : `${amount > 0 ? 'Added' : 'Took away'} ${N(Math.abs(amount))} points`, 4000); reload('ledger');
        } });
    } else if (act === 'credit') {
      dialog('Credit a code', `<p class="small muted">For a code the member could not scan (torn label, code from an old system). The points follow today's rules, and the scan is marked "credited by admin".</p>
        <label class="f">Code</label><input data-c class="mono" maxlength="60" placeholder="Code or old number">
        <label class="f">Reason</label><input data-r maxlength="200" placeholder="e.g. Label torn, photo checked on WhatsApp">`,
      { okText: 'Credit', ok: async (el) => { const code = need($('[data-c]', el).value, 4, 'Type the code.'); const reason = need($('[data-r]', el).value, 3, 'Write a reason.'); const out = await api(`/api/admin/member/${m.id}/credit`, { code, reason }); toast(out.message || `Credited ${out.amount ?? ''} points`.trim()); reload('ledger'); } });
    } else if (act === 'role') {
      dialog('Change role', `<label class="f">New role</label><select data-v>${['retailer', 'electrician', 'stockist', 'partner'].map((x) => `<option value="${x}" ${x === m.role ? 'selected' : ''}>${roleName(x)}</option>`).join('')}</select>
        <p class="small muted">Points already earned stay. New scans earn by the new role's rules.</p><label class="f">Reason</label><input data-r maxlength="200">`,
      { ok: async (el) => { const v = $('[data-v]', el).value; if (v === m.role) throw new Error('Pick a different role.'); await edit({ role: v }, need($('[data-r]', el).value, 3, 'Write a reason.')); toast('Role changed'); reload(); } });
    } else if (act === 'shop') {
      let pick = m.shopKey || '';
      dialog('Change shop', `<p class="small muted">Link this member to a shop ledger from Tally (from %APP%). Now: <b>${esc(m.shop?.ledger || 'none')}</b>.</p>
        <label class="f">Find the shop</label><input data-q placeholder="Ledger name, town or mobile"><div data-list class="pop-b" style="padding:6px 0;max-height:220px"></div>
        <label class="check"><input type="checkbox" data-none> <span>Remove the link</span></label><label class="f">Reason</label><input data-r maxlength="200">`,
      { wire: (el) => {
        let t; $('[data-q]', el).oninput = () => { clearTimeout(t); t = setTimeout(async () => { const q = $('[data-q]', el).value.trim(); if (q.length < 2) return; let rows; try { ({ rows } = await api(`/api/admin/shops/search?q=${encodeURIComponent(q)}`)); } catch (e) { $('[data-list]', el).innerHTML = `<p class="small neg">Search failed: ${esc(e.message)}</p>`; return; } $('[data-list]', el).innerHTML = rows.map((s) => `<label class="check" style="margin:4px 0"><input type="radio" name="shp" value="${esc(s.key)}" ${s.key === pick ? 'checked' : ''}> <span><b>${esc(s.ledger)}</b> <span class="small muted">${esc([s.firm, s.town, s.mobile].filter(Boolean).join(' · '))}</span></span></label>`).join('') || '<p class="small muted">No shop found.</p>'; }, 250); };
        $('[data-list]', el).onchange = (e) => { pick = e.target.value; };
      }, ok: async (el) => { const key = $('[data-none]', el).checked ? '' : pick; if (key === (m.shopKey || '')) throw new Error('Pick a different shop.'); await edit({ shop_key: key }, need($('[data-r]', el).value, 3, 'Write a reason.')); toast('Shop changed'); reload(); } });
    }
  };

  function linksCard(L) {
    if (L.parent) return `<div class="card" id="m-links"><h3>Shop staff</h3><p>Staff of <a href="#member/${L.parent.id}">${esc(L.parent.name)}</a> (${esc(roleName(L.parent.role))}). Sales they record go to that shop's wallet.</p></div>`;
    if (!L.canHaveDistributors) return '';
    const staff = L.staff || [];
    return `<div class="card" id="m-links"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Distributors</h3><button class="btn small ghost" id="ml-dist">${ic('pencil')}Change</button></div>
      <p>${(L.distributors || []).length ? L.distributors.map((d) => `<a href="#distributors?id=${d.id}">${esc(d.name)}</a>`).join(', ') : '<span class="muted">None picked.</span>'}</p>
      <h3 style="margin-top:14px">Staff (${staff.filter((s) => !s.removed).length})</h3>
      ${staff.length ? `<table class="t"><thead><tr><th>Name</th><th>Mobile</th><th class="num">Sales</th><th>Last sale</th><th>Added</th><th></th></tr></thead><tbody>${staff.map((s) => `<tr class="${s.removed ? 'off' : ''}">
        <td><a href="#member/${s.id}">${esc(s.name)}</a></td><td class="mono">${esc(s.phone)}</td><td class="num">${s.sales}</td><td>${s.lastSale ? dateText(s.lastSale) : '—'}</td><td>${dateText(s.added)}</td><td>${s.removed ? `<span class="chip ghost">Removed ${dateText(s.removed)}</span>` : ''}</td></tr>`).join('')}</tbody></table>`
        : '<p class="small muted">No staff. The shop owner adds staff in the app (Profile, My staff).</p>'}</div>`;
  }
  async function editDistributors(L) {
    const { rows } = await api('/api/admin/distributors');
    const on = new Set((L.distributors || []).map((d) => d.id));
    dialog('Distributors', `<p class="small muted">Up to 5. The member sees these in the app.</p><div class="dist-pick">${rows.filter((d) => d.active || on.has(d.id)).map((d) => `<label class="check"><input type="checkbox" value="${d.id}" ${on.has(d.id) ? 'checked' : ''}> <span>${esc(d.name)} <span class="small muted">${esc([d.code, d.town].filter(Boolean).join(' · '))}</span></span></label>`).join('') || '<p class="muted">Add distributors first (Setup, Distributors).</p>'}</div>`,
      { ok: async (el) => { const ids = $$('input:checked', el).map((i) => +i.value); await api(`/api/admin/member/${m.id}/distributors`, { ids }); toast('Saved'); reload('profile'); } });
  }

  // ---------- tabs ----------
  const fixed = { user_id: `${m.id}..${m.id}` };
  if (tab === 'profile') {
    const F = [['name', 'Name'], ['phone', 'Mobile'], ['shop_name', 'Shop name'], ['town', 'Town'], ['pin', 'Pin code'], ['district', 'District'], ['state', 'State'], ['email', 'Email'], ['firmMobile', 'Firm mobile'],
      ['dob', 'Date of birth', 'date'], ['anniversary', 'Anniversary', 'date'], ['status', 'Status', 'select'], ...(m.role === 'electrician' || m.role === 'retailer' ? [['upi', 'UPI ID'], ['pan', 'PAN']] : []), ['address', 'Address', 'wide'], ['note', 'Admin note', 'wide']];
    const val = { ...m, shop_name: m.shopName, pan: '' };
    const panField = () => `<div class="pan-f"><input id="mf-pan" data-f="pan" data-v="" value="" maxlength="10" placeholder="${esc(m.hasPan ? `Saved ${m.pan}` : 'Not given')}" ${m.hasPan ? 'readonly' : ''}>${m.hasPan ? `<button type="button" class="btn ghost tall" data-pan-rev>${ic('eye')}Reveal to edit</button>` : ''}</div>`;
    pane.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between;align-items:baseline"><h3 style="margin:0">Profile</h3><span class="small muted">Only changed fields are saved; each change is a line in the audit log.</span></div>
      <div class="m-form">${F.map(([k2, l, t]) => `<div class="${t === 'wide' ? 'wide' : ''}"><label class="f" for="mf-${k2}">${l}</label>${t === 'select'
        ? `<select id="mf-${k2}" data-f="${k2}" data-v="${esc(val[k2])}">${['pending', 'approved', 'rejected', 'blocked'].map((s) => `<option ${s === val[k2] ? 'selected' : ''}>${s}</option>`).join('')}</select>`
        : k2 === 'pan' ? panField() : `<input id="mf-${k2}" data-f="${k2}" data-v="${esc(val[k2] ?? '')}" value="${esc(val[k2] ?? '')}" ${t === 'date' ? 'type="date"' : ''} ${k2 === 'pin' ? 'inputmode="numeric" maxlength="6"' : ''}>`}</div>`).join('')}
        <div class="wide"><label class="f" for="mf-reason">Reason for the change <span class="muted">(needed for status)</span></label><input id="mf-reason" maxlength="200"></div></div>
      <div class="row" style="margin-top:14px;gap:8px"><button class="btn" id="mf-save" disabled>Save changes</button><button class="btn ghost" id="mf-undo">Undo</button><span class="small muted" id="mf-n"></span></div></div>
      <div class="card"><h3>Linked</h3><dl class="dl2"><dt>Shop (Tally)</dt><dd>${m.shop ? `${esc(m.shop.ledger)} <span class="muted small">${esc([m.shop.firm, m.shop.town, m.shop.gstin].filter(Boolean).join(' · '))}</span>` : '—'}</dd>
        <dt>Referred by</dt><dd>${m.referredBy ? `<a href="#member/${m.referredBy.id}">${esc(m.referredBy.name || m.referredBy.shop_name)}</a>` : '—'}</dd><dt>Referral code</dt><dd class="mono">${esc(m.referralCode || '—')}</dd>
        <dt>Approved</dt><dd>${m.approvedAt ? `${dateText(m.approvedAt)} by ${esc(m.approvedBy)}` : '—'}</dd><dt>Offers by SMS</dt><dd>${m.consentOffers ? 'Yes' : 'No'}</dd>${m.importedFrom ? `<dt>Imported from</dt><dd>${esc(m.importedFrom)}${m.oldKyc ? ` · Old KYC: ${esc(m.oldKyc)}` : ''}</dd>` : ''}</dl></div>
      ${linksCard(links)}`;
    $('#ml-dist')?.addEventListener('click', () => editDistributors(links));
    const diff = () => { const c = {}; $$('[data-f]', pane).forEach((i) => { const ch = i.value !== i.dataset.v; i.classList.toggle('changed', ch); if (ch) c[i.dataset.f] = i.value; }); const n = Object.keys(c).length; $('#mf-save').disabled = !n; $('#mf-n').textContent = n ? `${n} change${n > 1 ? 's' : ''}` : ''; return c; };
    pane.oninput = diff; pane.onchange = diff;
    $('#mf-undo').onclick = () => { $$('[data-f]', pane).forEach((i) => { i.value = i.dataset.v; }); diff(); };
    $('[data-pan-rev]', pane)?.addEventListener('click', async (e) => {
      const b = e.currentTarget; b.disabled = true;
      try { const { pan } = await api(`/api/admin/kyc/${m.id}/reveal`, { field: 'pan' }); const i = $('#mf-pan'); i.value = pan; i.dataset.v = pan; i.readOnly = false; i.placeholder = ''; b.remove(); i.focus(); toast('PAN shown. This is in the audit log.'); }
      catch (err) { b.disabled = false; toast(err.message, 4500); }
    });
    $('#mf-save').onclick = async () => { try { const c = diff(); const out = await edit(c, $('#mf-reason').value); toast(`Saved ${out.changed} change${out.changed === 1 ? '' : 's'}`); reload('profile'); } catch (e) { toast(e.message, 4500); } };
  } else if (tab === 'kyc') {
    const rows = [['Status', `<span class="chip ${kc[0]}">${kc[1].replace('KYC ', '')}</span>${k.pendingChange ? ' <span class="chip warn">changed after approval</span>' : ''}`], ...(k.reason ? [['Reason', esc(k.reason)]] : []),
      ['Aadhaar', k.aadhaarLast4 ? `<span class="mono">${esc(k.aadhaar)}</span> <span class="small muted">only the last 4 are kept</span>` : '—'], ['PAN', k.pan ? `<span class="rev-row"><span class="mono" id="k-pan">${esc(k.pan)}</span><button class="btn ghost tall" id="k-prev">${ic('eye')}Reveal</button></span>` : '—'], ['Name on PAN', esc(k.panName || '—')],
      ['Pay by', k.pref === 'bank' ? 'Bank account' : k.pref === 'upi' ? 'UPI' : '—'], ['UPI', k.upi ? `<span class="mono">${esc(k.upi)}</span>` : '—'], ['Account holder', esc(k.bankHolder || '—')], ['Bank', esc(k.bankName || '—')],
      ['Account no.', k.hasAccount ? `<span class="rev-row"><span class="mono" id="k-acc">${esc(k.account)}</span><button class="btn ghost tall" id="k-rev">${ic('eye')}Reveal</button></span>` : '—'], ['IFSC', k.ifsc ? `<span class="mono">${esc(k.ifsc)}</span>` : '—'],
      ['Consent', k.consentAt ? `${when(k.consentAt)} <span class="small muted">${esc(k.consentVer || '')}</span>` : '—'], ['Sent', k.submittedAt ? when(k.submittedAt) : '—'], ['Decided', k.decidedAt ? `${when(k.decidedAt)} by ${esc(k.decidedBy)}` : '—']];
    pane.innerHTML = `<div class="kyc-a"><div>
      <div class="card"><h3>Documents</h3><div class="kyc-photos">${PHOTOS.map(([kind, l]) => { const f = k.files?.[kind]; return `<figure>${f ? `<button class="ph" data-lb="${esc(f)}" data-cap="${l}"><img src="${fileUrl(f)}" alt="${l}" loading="lazy"></button>` : '<div class="none">Not added</div>'}<figcaption><span>${l}</span><label>${f ? 'Replace' : 'Upload'}<input type="file" accept="image/*" data-kp="${kind}" hidden></label></figcaption></figure>`; }).join('')}</div></div>
      <div class="card"><h3>Details</h3><dl class="dl2">${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl></div></div>
      <div><div class="card"><h3>Decision</h3>${k.status === 'none' ? '<p class="small muted">Nothing sent yet. You can fill it in for the member below.</p>' : `
        <p class="small muted">Check the photos match the numbers and the name, then approve. Rejecting tells the member why on their phone.</p>
        <div class="row" style="gap:8px"><button class="btn" id="k-ok" ${k.status === 'approved' && !k.pendingChange ? 'disabled' : ''}>${ic('check')}Approve</button></div>
        <label class="f">Or reject with a reason</label><div class="reasons">${reasons.map((x) => `<button type="button" data-rs="${esc(x)}">${esc(x)}</button>`).join('')}</div>
        <textarea id="k-why" rows="2" maxlength="200" placeholder="What should the member fix?" style="width:100%"></textarea>
        <button class="btn ghost danger" id="k-no" style="margin-top:8px">Reject</button>`}</div>
      <div class="card"><h3>Edit for the member</h3><p class="small muted">Each change is audited. Empty fields are left as they are.</p>
        <label class="f">Aadhaar number (12 digits)</label><input id="ke-aad" inputmode="numeric" maxlength="14" placeholder="${k.aadhaarLast4 ? 'Saved: type only to change' : ''}">
        <div class="grid2"><div><label class="f">PAN</label><input id="ke-pan" maxlength="10" value="" placeholder="${k.pan ? esc(`Saved ${k.pan}`) : ''}" title="Type a new PAN only to change it, or tap Reveal"></div><div><label class="f">Name on PAN</label><input id="ke-pname" maxlength="80" value="${esc(k.panName || '')}"></div></div>
        <label class="f">Pay by</label><select id="ke-pref"><option value="">—</option><option value="upi" ${k.pref === 'upi' ? 'selected' : ''}>UPI</option><option value="bank" ${k.pref === 'bank' ? 'selected' : ''}>Bank account</option></select>
        <label class="f">UPI ID</label><input id="ke-upi" value="${esc(k.upi || '')}">
        <div class="grid2"><div><label class="f">Account holder</label><input id="ke-hold" value="${esc(k.bankHolder || '')}"></div><div><label class="f">Bank</label><input id="ke-bank" value="${esc(k.bankName || '')}"></div></div>
        <div class="grid2"><div><label class="f">Account no.</label><input id="ke-acc" inputmode="numeric" placeholder="${k.hasAccount ? 'Saved: type only to change' : ''}"></div><div><label class="f">IFSC</label><input id="ke-ifsc" maxlength="11" value="${esc(k.ifsc || '')}"></div></div>
        <button class="btn ghost" id="ke-save" style="margin-top:12px">Save KYC details</button></div></div></div>`;
    pane.onclick = async (e) => {
      const lb = e.target.closest('[data-lb]'); if (lb) return lightbox(fileUrl(lb.dataset.lb), lb.dataset.cap);
      const rs = e.target.closest('[data-rs]'); if (rs) { $$('[data-rs]', pane).forEach((x) => x.classList.toggle('on', x === rs)); $('#k-why').value = rs.dataset.rs === 'Other' ? '' : rs.dataset.rs; $('#k-why').focus(); return; }
      try {
        if (e.target.closest('#k-prev')) { const out = await api(`/api/admin/kyc/${m.id}/reveal`, { field: 'pan' }); $('#k-pan').textContent = out.pan; if (!$('#ke-pan').value) $('#ke-pan').value = out.pan; e.target.closest('#k-prev').remove(); toast('Shown. This is in the audit log.'); }
        else if (e.target.closest('#k-rev')) { const out = await api(`/api/admin/kyc/${m.id}/reveal`, {}); $('#k-acc').textContent = out.accountNo; e.target.closest('#k-rev').remove(); toast('Shown. This is in the audit log.'); }
        else if (e.target.closest('#k-ok')) { await api(`/api/admin/kyc/${m.id}/decide`, { status: 'approved' }); toast('KYC approved'); await refreshCounts(); reload('kyc'); }
        else if (e.target.closest('#k-no')) { const why = need($('#k-why').value, 3, 'Pick or write a reason.'); await api(`/api/admin/kyc/${m.id}/decide`, { status: 'rejected', reason: why }); toast('KYC rejected'); await refreshCounts(); reload('kyc'); }
        else if (e.target.closest('#ke-save')) {
          const b = { pan: $('#ke-pan').value.trim(), panName: $('#ke-pname').value.trim(), upi: $('#ke-upi').value.trim(), bankHolder: $('#ke-hold').value.trim(), bankName: $('#ke-bank').value.trim(), ifsc: $('#ke-ifsc').value.trim() };
          if ($('#ke-pref').value) b.pref = $('#ke-pref').value;
          if ($('#ke-aad').value.trim()) b.aadhaar = $('#ke-aad').value;
          if ($('#ke-acc').value.trim()) { b.accountNo = $('#ke-acc').value; b.accountNo2 = $('#ke-acc').value; }
          for (const x of Object.keys(b)) if (b[x] === '' && x !== 'upi') delete b[x];
          await api(`/api/admin/kyc/${m.id}`, b); toast('KYC details saved'); reload('kyc');
        }
      } catch (err) { toast(err.message, 4500); }
    };
    pane.onchange = async (e) => {
      const inp = e.target.closest('[data-kp]'); if (!inp?.files[0]) return;
      try { await api(`/api/admin/kyc/${m.id}/photo?kind=${inp.dataset.kp}`, undefined, { raw: inp.files[0] }); toast('Photo saved'); reload('kyc'); } catch (err) { toast(err.message, 4500); }
    };
  } else if (tab === 'ledger') {
    pane.innerHTML = '<p class="small muted" style="margin:0 0 8px">Every point in and out, oldest balance at the bottom. Proof opens the file attached to a hand adjustment.</p><div id="m-led"></div>';
    dataTable($('#m-led'), { name: 'ledger', storeKey: 'm-ledger', fixed, empty: 'No points yet.', label: 'code, product, remark',
      actions: (x) => (x.proof ? `<a class="btn small ghost" href="${fileUrl(x.proof)}" target="_blank" rel="noopener">${ic('file-text')}Proof</a>` : '') });
  } else if (tab === 'scans') {
    pane.innerHTML = `${dots.length ? `<div class="card"><h3>Where ${esc(name)} scanned</h3><p class="sub small muted">${dots.length} located scans.</p><div class="dotmap-s">${dotMap(dots)}</div></div>` : ''}<div id="m-sc"></div>`;
    dataTable($('#m-sc'), { name: 'scans', storeKey: 'm-scans-v3', cols: ['date', 'product', 'code', 'result', 'points', 'town', 'district', 'pin'], fixed, empty: 'No scans yet.', onRow: (r) => { location.hash = `code/${encodeURIComponent(r.code)}`; } });
  } else if (tab === 'redemptions') {
    pane.innerHTML = '<div id="m-rd"></div>';
    dataTable($('#m-rd'), { name: 'redemptions', storeKey: 'm-redemptions', fixed, empty: 'Nothing cashed out yet.' });
  } else if (tab === 'warranties') {
    pane.innerHTML = '<div id="m-w"></div>';
    dataTable($('#m-w'), { name: 'warranties', storeKey: 'm-warranties', fixed: m.role === 'electrician' ? { electrician_id: `${m.id}..${m.id}` } : fixed, empty: 'No warranties yet.' });
  } else if (tab === 'referrals') {
    const rf = await api(`/api/admin/member/${m.id}/referrals`);
    pane.innerHTML = `<div class="card"><dl class="dl2"><dt>Referral code</dt><dd class="mono">${esc(rf.code || '—')}</dd><dt>Referred by</dt><dd>${rf.by ? `<a href="#member/${rf.by.id}">${esc(rf.by.name || rf.by.shop_name)}</a> <span class="muted small">${esc(roleName(rf.by.role))}</span>` : '—'}</dd></dl></div>
      <div class="card"><h3>${rf.list.length} people referred</h3>${rf.list.length ? `<div class="tw"><table class="t"><thead><tr><th>Name</th><th>Role</th><th>Town</th><th>Status</th><th>Joined</th></tr></thead><tbody>${rf.list.map((x) => `<tr><td><a href="#member/${x.user_id}">${esc(x.name || x.shop_name || '—')}</a></td><td>${esc(roleName(x.role))}</td><td>${esc(x.town || '')}</td><td><span class="chip ${x.status === 'done' ? 'ok' : 'ghost'}">${esc(x.status)}</span></td><td>${dateText(x.created_at)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="small muted">Nobody yet.</p>'}</div>`;
  } else if (tab === 'notes') {
    const { rows } = await api(`/api/admin/member/${m.id}/notes`);
    pane.innerHTML = `<div class="card"><h3>Add a note</h3><p class="small muted">Only staff see notes. Calls, promises, anything the next person should know.</p><textarea id="n-body" rows="3" maxlength="2000" style="width:100%" placeholder="e.g. Called on 21 Nov, will send PAN photo by Monday"></textarea><button class="btn" id="n-add" style="margin-top:8px">${ic('sticky-note')}Add note</button></div>
      ${rows.map((n) => `<div class="note-c"><div class="by">${esc(n.who)} · ${when(n.created_at)}</div>${esc(n.body).replace(/\n/g, '<br>')}</div>`).join('') || '<div class="card empty">No notes yet.</div>'}`;
    $('#n-add').onclick = async () => { try { await api(`/api/admin/member/${m.id}/notes`, { body: $('#n-body').value }); toast('Note added'); reload('notes'); } catch (e) { toast(e.message); } };
  } else if (tab === 'activity') {
    const { rows } = await api(`/api/admin/member/${m.id}/activity`);
    const line = (x) => {
      if (x.kind === 'scan') return ['scan-line', x.result === 'earned' ? 'ok' : /bad|unknown|taken/.test(x.result) ? 'bad' : '', `Scanned <span class="mono">${esc(x.code)}</span> · ${esc(x.result)}`, esc([x.product, x.ua && /credited/.test(x.ua) ? x.ua : ''].filter(Boolean).join(' · '))];
      if (x.kind === 'payout') return ['banknote', x.status === 'paid' ? 'ok' : x.status === 'rejected' ? 'bad' : '', `Cash-out ${rupees(x.amount)} · ${PST[x.status] || esc(x.status)}`, x.pkind === 'bank' ? 'to bank' : x.pkind === 'upi' ? 'to UPI' : 'bill credit'];
      if (x.kind === 'gift') return ['gift', '', `Gift: ${esc(x.gift_name)} (${N(x.points)} points) · ${esc(x.status)}`, ''];
      if (x.kind === 'note') return ['sticky-note', 'acc', `Note by ${esc(x.who)}`, esc(x.body)];
      let d = {}; try { d = JSON.parse(x.detail || '{}'); } catch { /* text */ }
      const det = d.field ? `${esc(d.field)}: ${esc(d.from || '—')} → ${esc(d.to || '—')}` : [d.amount !== undefined ? `${d.amount > 0 ? '+' : ''}${d.amount} points` : '', d.code ? `code ${d.code}` : '', d.reason || d.note || ''].filter(Boolean).map(esc).join(' · ');
      return [/kyc/.test(x.what) ? 'id-card' : /points/.test(x.what) ? 'coins' : /block|reject/.test(x.what) ? 'ban' : 'pencil', /reject|block/.test(x.what) ? 'bad' : /approve/.test(x.what) ? 'ok' : 'acc', `${esc(WHAT[x.what] || x.what)} <span class="muted">by ${esc(whoText(x.who))}</span>`, det];
    };
    const list = rows.filter((x) => x.what !== 'member.note');
    pane.innerHTML = `<div class="card">${list.length ? `<ul class="tl">${list.map((x) => { const [i, c, t, d] = line(x); return `<li><time>${when(x.at)}</time><span class="dot ${c}">${ic(i)}</span><div><div>${t}</div>${d ? `<div class="d">${d}</div>` : ''}</div></li>`; }).join('')}</ul>` : '<p class="small muted">Nothing yet.</p>'}</div>`;
  }
}
