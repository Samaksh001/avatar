// Wallet > More: the quiet list under the wallet for retailers and electricians
// (gifts, badges, the monthly top 30, the points calculator). Every number on
// these screens comes from the server; the phone only says what was picked.
// Later features add their own rows to MORE (id, title, line, icon, page).
import { $, $$, api, esc, dateText, toast, showError, icon, shrink, famHead, once, tapProduct, tapPic } from './app.js';
import { kycPage } from './kyc.js';

const n = (v) => Math.round(Number(v) || 0).toLocaleString('en-IN');
// Electricians get the app-family header (back to where the tile was); shops keep the Wallet link.
let backHref = '#wallet';
const back = (title, sub = '') => (document.body.classList.contains('fam')
  ? famHead({ title, sub, back: backHref })
  : `<a class="back" href="#wallet">${icon('chev', 'flip')}Wallet</a><h2 style="margin:6px 0 2px">${title}</h2>${sub ? `<p class="muted small" style="margin:0 0 6px">${sub}</p>` : ''}`);

export const MORE = [
  { id: 'kyc', title: 'Where we pay you', hi: 'पैसे कहाँ भेजें', line: 'Your UPI ID or bank account', icon: 'shield', page: kycPage },
  { id: 'gifts', title: 'Gifts', hi: 'पॉइंट से गिफ्ट', line: 'Spend points on a gift', icon: 'gift', page: gifts },
  { id: 'badges', title: 'Badges', hi: 'बैज', line: 'What you have earned so far', icon: 'medal', page: badges },
  { id: 'top', title: 'Top 30 this month', hi: 'इस महीने के टॉप 30', line: 'Who earned the most points', icon: 'trophy', page: top },
  { id: 'calc', title: 'Points list', hi: 'पॉइंट लिस्ट', line: 'Every product with its points, and a job total', icon: 'calc', page: calc },
  { id: 'catalogue', title: 'Products & catalogues', hi: 'प्रोडक्ट और कैटलॉग', line: 'Points, how to fit, PDFs and videos', icon: 'book', page: catalogue },
  { id: 'help', title: 'Help', hi: 'मदद', line: 'Common questions, or ask %FIRM%', icon: 'help', page: (pane, ctx) => help(pane, ctx) },
];

export function moreList() {
  return `<section class="more" aria-label="More"><div class="more-h">More</div>${MORE.map((m) =>
    `<a href="#${m.id}" class="more-row">${icon(m.icon)}<span class="grow"><b>${m.title}</b><span class="small muted">${m.line}</span></span>${icon('chev')}</a>`).join('')}</section>`;
}

export async function morePage(id, pane, ctx) {
  const m = MORE.find((x) => x.id === id);
  backHref = ctx?.back || '#wallet';
  pane.innerHTML = `${back(m.title)}<p class="muted">Loading…</p>`;
  try { await m.page(pane, ctx); } catch (e) { pane.innerHTML = back(m.title); const box = document.createElement('div'); pane.append(box); showError(box, e); }
}

// ---------- gifts ----------
export const GIFT_ST = { requested: ['warn', 'Asked', '%FIRM% will check it'], approved: ['warn', 'Approved', 'Being packed'], dispatched: ['ok', 'Sent', ''], rejected: ['bad', 'Not sent', 'Points are back in your wallet'] };
async function gifts(pane, ctx) {
  const g = await api('/api/my/gifts');
  const waiting = g.status !== 'approved';
  pane.innerHTML = `${back('Gifts', `<b>${n(g.available)}</b> points ready · पॉइंट से गिफ्ट लें`)}
    ${waiting ? '<p class="lede">Gifts open once %FIRM% approves your account.</p>' : ''}
    ${g.gifts.map((x) => {
      const short = g.available < x.points;
      return `<div class="card gift"><div class="row top">${x.photo ? `<img src="${esc(x.photo)}" alt="" class="gift-img" loading="lazy">` : `<span class="gift-img none">${icon('gift')}</span>`}
        <div class="grow"><b>${esc(x.name)}</b><div class="money-sm">${n(x.points)} points</div>
        ${short ? `<div class="small muted">${n(x.points - g.available)} more points needed</div>` : ''}${x.note ? `<div class="small note">${esc(x.note)}</div>` : ''}</div></div>
        ${short || waiting ? '' : `<button class="btn small" data-g="${x.id}" style="margin-top:10px">Get this</button>`}</div>`;
    }).join('') || '<div class="card empty">No gifts yet. %FIRM% will add some soon.</div>'}
    <div id="gform"></div>
    ${g.orders.length ? `<details class="fold" ${g.orders.some((o) => o.status !== 'rejected' && o.status !== 'dispatched') ? 'open' : ''}><summary>My gifts (${g.orders.length})</summary><ul class="list">${g.orders.map((o) => {
      const st = GIFT_ST[o.status] || ['ghost', o.status, ''];
      const extra = o.status === 'dispatched' ? `<div class="small">Sent ${dateText(o.dispatchedAt)} by <b>${esc(o.courier)}</b></div><div class="small muted">Tracking <span class="mono">${esc(o.tracking)}</span></div>`
        : o.status === 'rejected' ? `<div class="small muted">${esc(o.note)} · ${st[2]}</div>` : `<div class="small muted">${st[2]}</div>`;
      return `<li class="row top"><div class="grow"><b>${esc(o.gift)}</b> <span class="small muted">${n(o.points)} points</span><div class="small muted"><span class="mono">${o.reference}</span> · ${dateText(o.createdAt)}</div>${extra}</div><span class="chip ${st[0]}">${st[1]}</span></li>`;
    }).join('')}</ul></details>` : ''}`;
  pane.onclick = (e) => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const x = g.gifts.find((y) => String(y.id) === b.dataset.g);
    giftForm($('#gform'), x, g, async () => { await ctx.refresh(); gifts(pane, ctx); });
  };
}

// The address form for one gift (also used by the Rewards screen). Points are kept aside on asking.
export function giftForm(f, x, g, done) {
    f.innerHTML = `<div class="card tint"><h3 style="margin:0 0 4px">Send ${esc(x.name)} to</h3><p class="small muted" style="margin:0">${n(x.points)} points are kept aside now. If we cannot send it, they come back.</p>
      <label class="f">Name</label><input id="gn" value="${esc(g.name)}" maxlength="60">
      <label class="f">Mobile <span class="hi">कूरियर के लिए</span></label><input id="gp" inputmode="numeric" maxlength="10" value="${esc(g.phone)}">
      <label class="f">Address <span class="hi">पूरा पता</span></label><textarea id="ga" rows="3" maxlength="300" placeholder="House, street, area, town"></textarea>
      <label class="f">Pin code</label><input id="gc" inputmode="numeric" maxlength="6" value="${esc(g.pin)}">
      <div id="ge"></div><button class="btn" id="gsend">Ask for this gift</button></div>`;
    f.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#gsend').onclick = once($('#gsend'), async () => {
      try {
        const r = await api('/api/my/gifts', { giftId: x.id, name: $('#gn').value, phone: $('#gp').value, address: $('#ga').value, pin: $('#gc').value });
        toast(`Asked: ${r.reference}. ${n(r.left)} points left.`, 4000);
        await done(r);
      } catch (err) { showError($('#ge'), err); }
    });
}

// ---------- badges ----------
async function badges(pane) {
  const { badges: list } = await api('/api/my/badges');
  const got = list.filter((b) => b.got).length;
  pane.innerHTML = `${back('Badges', `${got} of ${list.length} · असली स्कैन से मिलते हैं`)}
    <div class="badges">${list.map((b) => `<div class="badge ${b.got ? 'got' : ''}"><span class="badge-ic">${icon(b.got ? 'medal' : 'lock')}</span><b>${esc(b.name)}</b><span class="small muted">${esc(b.hi)}</span>
      ${b.got ? `<span class="small">${b.on ? dateText(b.on) : 'Earned'}</span>` : `<div class="split thin"><i class="a" style="flex:${b.have || 0.001}"></i><i style="flex:${b.need - b.have}"></i></div><span class="small muted">${b.have} of ${b.need}</span>`}</div>`).join('')}</div>
    <p class="small muted">Only scans that earned points count. Months use India time.</p>`;
}

// ---------- top 30 ----------
async function top(pane, { user }) {
  const r = await api('/api/my/leaderboard');
  const month = new Date(`${r.month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const who = user.role === 'electrician' ? 'Electricians' : 'Retailers';
  pane.innerHTML = `${back('Top 30 this month', `${who} · points earned in ${month}`)}
    ${r.you.rank ? '' : `<div class="card tint"><div class="kv"><span>You this month</span><b>${n(r.you.points)} points</b></div><p class="small muted" style="margin:4px 0 0">Not in the top 30 yet.</p></div>`}
    <div class="card flat"><ol class="list lb">${r.rows.map((x) => `<li class="row ${x.you ? 'you' : ''}"><span class="lb-rank">${x.rank}</span><div class="grow"><b>${esc(x.name)}${x.you ? ' (you)' : ''}</b><div class="small muted"><span class="mono">${esc(x.phone)}</span>${x.town ? ` · ${esc(x.town)}` : ''}</div></div><b>${n(x.points)}</b></li>`).join('') || '<li class="empty">Nobody has earned points this month yet.</li>'}</ol></div>
    <p class="small muted">Phone numbers are hidden. The list starts again on the 1st.</p>`;
}

async function calc(pane, ctx = {}) {
  const { products } = await api('/api/my/calc');
  const role = ctx.user?.role === 'electrician' ? 'electrician' : 'retailer';
  if (!products.length) {
    pane.innerHTML = `${back('Points list', 'What each product pays you · पॉइंट लिस्ट')}<div class="card empty">No products have points yet. %FIRM% adds them product by product.<span class="hi">अभी किसी प्रोडक्ट पर पॉइंट नहीं हैं।</span></div>`;
    return;
  }
  const fams = [...products.reduce((m, p) => m.set(p.category || 'Other', (m.get(p.category || 'Other') || 0) + 1), new Map())];
  const qty = new Map(); // product id -> how many in this job
  let fam = '';
  pane.innerHTML = `${back('Points list', 'What each product pays you per scan · पॉइंट लिस्ट')}
    <input id="pq" type="search" placeholder="Search name or item code · नाम या कोड" aria-label="Search products" autocomplete="off" enterkeyhint="search" style="margin:6px 0 8px">
    ${fams.length > 1 ? `<div class="choices fam" id="pf"><button type="button" data-f="" class="on" aria-pressed="true">All ${n(products.length)}</button>${fams.map(([f, c]) => `<button type="button" data-f="${esc(f)}" aria-pressed="false">${esc(f)} <span class="muted">${n(c)}</span></button>`).join('')}</div>` : ''}
    <p class="small muted pl-count" id="pc" aria-live="polite"></p>
    <ul class="list pl-list card flat" id="pl"></ul>
    <div class="pl-bar" id="pb" hidden><div class="grow"><b id="pbt"></b><span class="small" id="pbs"></span></div>
      <button type="button" class="btn small ghost" id="pclr">Clear</button><button type="button" class="btn small" id="pgo">Work out</button></div>
    <div id="pres"></div>`;
  const pic = (p) => tapPic(p, p.pic ? `<img src="${esc(p.pic)}" alt="" loading="lazy">` : `<span class="ph">${esc((p.name || 'S').slice(0, 1))}</span>`);
  const step = (p) => {
    const q = qty.get(p.id) || 0;
    return q ? `<span class="pl-step" role="group" aria-label="How many ${esc(p.name)}"><button type="button" data-dec="${p.id}" aria-label="One less">−</button><b>${q}</b><button type="button" data-inc="${p.id}" aria-label="One more">+</button></span>`
      : `<button type="button" class="pl-add" data-inc="${p.id}" aria-label="Add ${esc(p.name)} to the job">+ Add</button>`;
  };
  const row = (p) => `<li class="pl-row" data-id="${p.id}" ${tapProduct(p, true)}>${pic(p)}<span class="pl-t"><b>${esc(p.name)}</b><span class="small muted">${esc([p.family, p.itemCode].filter(Boolean).join(' · '))}</span></span>
      <span class="pl-r"><b class="pl-amt">₹${n(p.rate)}</b><span class="small muted">a scan</span>${step(p)}</span></li>`;
  const draw = () => {
    const words = $('#pq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows = products.filter((p) => (!fam || (p.category || 'Other') === fam) && words.every((w) => `${p.name} ${p.itemCode} ${p.family} ${p.category}`.toLowerCase().includes(w)));
    const shown = Math.min(rows.length, 200);
    $('#pl').innerHTML = rows.slice(0, 200).map(row).join('') || '<li class="empty">No product matches. Try fewer letters.<span class="hi">कोई प्रोडक्ट नहीं मिला</span></li>';
    $('#pc').textContent = rows.length > shown ? `Showing ${n(shown)} of ${n(rows.length)}. Search to narrow it down.` : `${n(rows.length)} product${rows.length === 1 ? '' : 's'}`;
  };
  const bar = () => {
    let items = 0, total = 0;
    for (const [id, q] of qty) { const p = products.find((x) => x.id === id); if (p) { items += q; total += p.rate * q; } }
    $('#pb').hidden = !items;
    $('#pbt').textContent = `₹${n(total)} for this job`;
    $('#pbs').textContent = ` · ${n(items)} unit${items === 1 ? '' : 's'}`;
    $('#pres').innerHTML = '';
  };
  const redrawRow = (id) => { const li = $(`.pl-row[data-id="${id}"]`); const p = products.find((x) => x.id === id); if (li && p) li.outerHTML = row(p); };
  draw();
  let timer = 0;
  $('#pq').oninput = () => { clearTimeout(timer); timer = setTimeout(draw, 120); };
  const pf = $('#pf');
  if (pf) pf.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fam = b.dataset.f; $$('#pf button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); draw(); };
  $('#pl').onclick = (e) => {
    const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]');
    const id = +(inc?.dataset.inc || dec?.dataset.dec || 0); if (!id) return;
    const had = qty.has(id);
    const q = Math.max(0, Math.min(9999, (qty.get(id) || 0) + (inc ? 1 : -1)));
    if (!had && q && qty.size >= 30) { toast('Up to 30 products in one job.'); return; }
    if (q) qty.set(id, q); else qty.delete(id);
    redrawRow(id); bar();
  };
  $('#pclr').onclick = () => { qty.clear(); draw(); bar(); };
  $('#pgo').onclick = async () => {
    const items = [...qty].map(([productId, q]) => ({ productId, qty: q }));
    try {
      const r = await api('/api/my/calc', { items });
      const split = r.claimMode ? 'Paid once %FIRM% approves your bill.' : !r.later ? 'All of it at your scan. Each code pays once.'
        : `₹${n(r.now)} at your scan, ₹${n(r.later)} later (${role === 'retailer' ? 'when an electrician scans the unit' : 'when the shop records the sale'}). Each code pays once.`;
      $('#pres').innerHTML = `<div class="card tint pl-res">${r.lines.map((l) => `<div class="kv"><span>${esc(l.name)} × ${n(l.qty)}</span><span>₹${n(l.points)}</span></div>`).join('')}
        <div class="kv"><b>Total</b><b class="money-sm">₹${n(r.total)}</b></div><p class="small muted" style="margin:6px 0 0">${split}</p></div>`;
      $('#pres').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) { showError($('#pres'), e); }
  };
}


const HELP_ST = { new: 'warn', sent_to_service: 'warn', answered: 'ok', closed: 'ghost' };
const helpHead = (o, title, sub) => (o.tab ? `<h2 style="margin:6px 0 2px">${title}</h2>${sub ? `<p class="muted small" style="margin:0 0 6px">${sub}</p>` : ''}` : back(title, sub));
const tidOf = () => new URLSearchParams(location.hash.split('?')[1] || '').get('t');
export async function help(pane, ctx, o = {}) {
  if (tidOf()) return helpThread(pane, tidOf(), o);
  const r = await api('/api/my/help');
  pane.innerHTML = `${helpHead(o, o.title || 'Help', o.sub || 'Common questions first · मदद')}
    ${r.tickets.length ? `<div class="card flat"><div class="more-h" style="margin-top:0">${o.tab ? 'Your requests' : 'Your questions'}</div><ul class="list">${r.tickets.map((x) => {
      const replied = x.status !== 'closed' && x.lastFromOffice;
      return `<li><a class="row top help-row" href="#help?t=${x.id}"><div class="grow"><b>${esc(x.topicName)}</b><div class="small muted clamp">${esc(x.text)}</div>
        <div class="small muted"><span class="mono">${x.reference}</span> · ${dateText(x.updatedAt)}${x.replies ? ` · ${x.replies} ${x.replies === 1 ? 'reply' : 'replies'}` : ''}</div></div><span class="chip ${replied ? 'ok' : HELP_ST[x.status] || 'ghost'}">${replied ? '%FIRM% replied' : esc(x.statusName)}</span></a></li>`;
    }).join('')}</ul></div>` : ''}
    ${r.faq.length ? `<div class="faq"><div class="more-h">Common questions</div>${r.faq.map((f) => `<details class="fold"><summary><span>${esc(f.q)}${f.qHi ? `<span class="hi">${esc(f.qHi)}</span>` : ''}</span></summary><p class="small" style="margin:4px 0 10px">${esc(f.a)}</p></details>`).join('')}</div>` : ''}
    <div id="hform" style="margin-top:16px"><button class="btn" id="hask">Ask %FIRM% <span class="hi">%FIRM% से पूछें</span></button></div>`;
  $('#hask').onclick = () => {
    $('#hform').innerHTML = `<div class="card tint"><h3 style="margin:0 0 6px">What is it about?</h3><div class="choices" id="htop">${r.topics.map((t) => `<button type="button" data-v="${t.id}">${esc(t.en)}</button>`).join('')}</div>
      <label class="f" for="htext">Tell us <span class="hi">अपनी बात लिखें</span></label><textarea id="htext" rows="4" maxlength="${r.limits.text}" placeholder="What happened? Add the code or product if there is one."></textarea>
      <details class="fold"><summary>Add a photo (optional)</summary><input type="file" id="hph" accept="image/*" style="margin:6px 0 4px"></details>
      <div id="herr"></div><button class="btn" id="hsend" style="margin-top:12px">Send</button></div>`;
    let topic = null;
    $('#htop').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; topic = b.dataset.v; $$('#htop button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); };
    $('#htext').focus();
    $('#hsend').onclick = async () => {
      const btn = $('#hsend'); btn.disabled = true;
      try {
        const t = await api('/api/my/help', { topic, text: $('#htext').value });
        const f = $('#hph').files[0];
        if (f) { try { await api(`/api/my/help/${t.id}/photo`, undefined, { raw: await shrink(f) }); } catch (e) { toast(`Sent, but the photo did not go: ${e.message}`, 4500); } }
        toast(`Sent: ${t.reference}. %FIRM% will answer here.`, 3500);
        location.hash = `help?t=${t.id}`;
      } catch (e) { showError($('#herr'), e); btn.disabled = false; }
    };
  };
}
async function helpThread(pane, id, o) {
  const { ticket: x } = await api(`/api/my/help/${encodeURIComponent(id)}`);
  const msg = (who, at, body, cls) => `<div class="msg ${cls}"><div class="small muted">${who}${at ? ` · ${dateText(at)}` : ''}</div><p>${esc(body)}</p></div>`;
  pane.innerHTML = `<a class="back" href="#help">${icon('chev', 'flip')}${o.tab ? 'Service' : 'Help'}</a><h2 style="margin:6px 0 2px">${esc(x.topicName)}</h2>
    <p class="muted small" style="margin:0 0 10px"><span class="mono">${x.reference}</span>${x.code ? ` · product <span class="mono">${esc(x.code)}</span>` : ''} · <span class="chip ${HELP_ST[x.status] || 'ghost'}">${esc(x.statusName)}</span></p>
    <div class="thread">${msg('You', x.createdAt, x.text, 'you')}${x.hasPhoto ? `<img class="msg-img" src="/api/my/help/${x.id}/photo" alt="Your photo">` : ''}
      ${x.thread.map((m) => msg(m.fromOffice ? '%FIRM%' : 'You', m.at, m.body, m.fromOffice ? 'them' : 'you')).join('')}</div>
    ${x.status === 'closed' ? '<p class="note">Closed. If you still need help, ask a new question.</p>'
      : `${x.thread.some((m) => m.fromOffice) ? '' : '<p class="small muted">%FIRM% will answer here.<span class="hi">जवाब यहीं आएगा</span></p>'}
      <details class="fold" id="hrb"><summary>Write back</summary><textarea id="hrep" rows="3" maxlength="1000" aria-label="Your reply"></textarea><div id="hre"></div><button class="btn small" id="hrs" style="margin-top:8px">Send</button></details>`}`;
  const s = $('#hrs');
  if (s) s.onclick = async () => {
    try { await api(`/api/my/help/${x.id}`, { reply: $('#hrep').value }); toast('Sent'); helpThread(pane, id, o); } catch (e) { showError($('#hre'), e); }
  };
}

const mb = (b) => (!b ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
async function catalogue(pane) {
  const first = await api('/api/my/catalogue');
  const pdfs = first.docs.filter((x) => x.kind === 'pdf'), vids = first.docs.filter((x) => x.kind === 'video');
  pane.innerHTML = `${back('Products & catalogues', 'Points per unit for you · प्रोडक्ट और पॉइंट')}
    <input id="cq" type="search" placeholder="Search products" aria-label="Search products" autocomplete="off" style="margin:6px 0 8px">
    ${first.families.length > 1 ? `<div class="choices fam" id="cf"><button type="button" data-f="" class="on" aria-pressed="true">All</button>${first.families.map((f) => `<button type="button" data-f="${esc(f.name)}" aria-pressed="false">${esc(f.name)}</button>`).join('')}</div>` : ''}
    <div id="clist"></div>
    ${pdfs.length ? `<details class="fold"><summary>PDF catalogues (${pdfs.length})</summary><ul class="list">${pdfs.map((x) => `<li><a class="row doc-row" href="${esc(x.url)}" target="_blank" rel="noopener">${icon('file')}<span class="grow"><b>${esc(x.title)}</b><span class="small muted">${esc([x.family, mb(x.bytes)].filter(Boolean).join(' · '))}</span></span>${icon('out')}</a></li>`).join('')}</ul></details>` : ''}
    ${vids.length ? `<details class="fold"><summary>Videos (${vids.length})</summary><ul class="list">${vids.map((x) => `<li><a class="row doc-row" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${icon('play')}<span class="grow"><b>${esc(x.title)}</b><span class="small muted">${esc([x.family, x.youtube ? 'YouTube' : host(x.url)].filter(Boolean).join(' · '))}</span></span>${icon('out')}</a></li>`).join('')}</ul><p class="small muted">Videos open in a new tab.</p></details>` : ''}`;
  const draw = (r) => {
    $('#clist').innerHTML = `<div class="card flat"><ul class="list">${r.products.map((p) => `<li class="cat-p" ${tapProduct(p, true)}><div class="row top">${tapPic(p, p.pic ? `<img src="${esc(p.pic)}" alt="" loading="lazy">` : `<span class="ph">${esc((p.name || 'S').slice(0, 1))}</span>`)}<div class="grow"><b>${esc(p.name)}</b><div class="small muted">${esc([p.family, p.itemCode].filter(Boolean).join(' · '))}</div></div>
      <div style="text-align:right"><b class="money-sm">${n(p.points)}</b><div class="small muted">points</div></div></div>
      ${p.howTo || p.video ? `<details class="fold slim"><summary>How to fit${p.video ? ' · video' : ''}</summary>${p.howTo ? `<p class="small" style="white-space:pre-line;margin:4px 0 8px">${esc(p.howTo)}</p>` : ''}${p.video ? `<a class="btn small ghost" href="${esc(p.video)}" target="_blank" rel="noopener noreferrer">${icon('play')} Watch the video</a>` : ''}</details>` : ''}</li>`).join('')
      || '<li class="empty">No products match.</li>'}</ul></div>${r.total > r.products.length ? `<p class="small muted">Showing ${r.products.length} of ${r.total}. Search to narrow it down.</p>` : ''}`;
  };
  draw(first);
  let fam = '', timer = 0, seq = 0;
  const load = async () => {
    const my = ++seq;
    try { const r = await api(`/api/my/catalogue?q=${encodeURIComponent($('#cq').value)}&family=${encodeURIComponent(fam)}`); if (my === seq) draw(r); } catch (e) { showError($('#clist'), e); }
  };
  $('#cq').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  const cf = $('#cf');
  if (cf) cf.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; fam = b.dataset.f; $$('#cf button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', x === b); }); load(); };
}
