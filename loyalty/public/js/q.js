import { $, api, esc, session, bar, icon, geoNow, mountHero, rupees, showError, roleName, isElec, art, dayText, tr, once, toast } from './app.js';
import { saleForm, saleDone, dmy, smsNote, coverText, saleWord, cap } from './sale.js';

const code = decodeURIComponent(location.pathname.split('/q/')[1] || '');
const body = $('#body');
let state = { user: null, rules: {}, scan: null };
const pretty = code.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^(.{4})(.{4})(.?)$/, '$1 $2 $3');

// The verdict, drawn in the chosen look (Showroom / Poster / Passbook).
function setHero(kind, title, sub, { product = state.scan?.product, amount } = {}) {
  mountHero($('#ticket'), { kind, title, sub: [sub, product ? `Code ${pretty}` : ''].filter(Boolean).join(' · '), product, amount });
}
setHero('wait', 'Checking…', 'जाँच हो रही है');

async function run() {
  const m = await session();
  state.user = m.user; state.rules = m.rules || {};
  const fam = isElec(state.user);
  if (fam) famStart(); else bar(state.user);
  const geo = state.user && ['retailer', 'electrician', 'partner', 'stockist', 'godown'].includes(state.user.role) ? await geoNow(4000) : null;
  let r;
  try { r = await api('/api/scan', { code, ...(geo || {}) }); }
  catch (e) {
    if (fam) return famError(e);
    setHero('bad', 'Could not check', 'जाँच नहीं हो पाई'); showError(body, e, () => location.reload()); return;
  }
  if (r.result === 'earned' && !r.total) r = { ...r, result: 'genuine', noPoints: true };
  state.scan = r;
  if (fam && FAM.includes(r.result)) return famResult(r);
  if (fam) famLeave();
  render(r);
}

const again = (label = 'Scan another', hi = 'अगला स्कैन करें', cls = 'btn', href = '/scan') => `<a class="${cls} withic" href="${href}">${icon('scan')}<span>${label} <span class="hi">${hi}</span></span></a>`;
const STATUS = { active: ['ok', 'In'], expiring: ['warn', 'In'], expired: ['bad', 'Expired'], claimed: ['ghost', 'Claimed (replaced)'], none: ['ghost', 'Points only'] };
const statusChip = (w) => { const [c, t] = STATUS[w.status] || ['ghost', w.status]; return `<span class="chip ${c}">${t === 'In' ? `In ${w.kind === 'guarantee' ? 'guarantee' : 'warranty'}` : t}${w.inWarranty ? ` · ${w.daysLeft} days left` : ''}</span>`; };
// The product's cover in a few words (guarantee = piece to piece, warranty = repair).
const coverOfP = (p) => p?.cover || { guarantee: 0, warranty: p?.warrantyMonths || 0, months: p?.warrantyMonths || 0 };

function render(r) {
  const p = r.product;
  const codeLine = `Code ${esc(r.pretty || r.code)}`;
  switch (r.result) {
    case 'bad_code':
      setHero('bad', 'Not a %BRAND% code', 'यह %BRAND% कोड नहीं है');
      body.innerHTML = `<p class="lede">Check each letter. Codes look like <span class="mono">7Q2K 9RTM X</span>.</p>${again('Scan again', 'फिर से स्कैन करें')}`;
      return;
    case 'unknown':
      setHero('bad', 'Not genuine', `${codeLine} · we never made this code`);
      body.innerHTML = `<div class="card wire"><h3>Possible fake</h3><p>We have noted this scan. If a shop sold you this, call us.<span class="hi">नकली हो सकता है। हमें बताएं।</span></p></div>${again('Scan another', 'अगला स्कैन करें', 'btn ghost')}`;
      return;
    case 'blocked':
      setHero('bad', 'Account on hold', 'Please call %FIRM%'); body.innerHTML = more(p); return;
    case 'needs_approval':
      setHero('wait', 'Genuine %BRAND%', ['retailer', 'partner'].includes(state.user?.role) ? 'Waiting for %FIRM% to approve your shop' : 'Scan saved · waiting for approval');
      body.innerHTML = `<p class="lede">${['retailer', 'partner'].includes(state.user?.role) ? 'Once %FIRM% approves your shop, scan the product again to record the sale.' : `Points are added once %FIRM% approves you. Scans from the last ${state.rules.holdDays || 7} days count.`}<span class="hi">मंज़ूरी के बाद पॉइंट जुड़ जाएंगे।</span></p>
        ${again('Scan the next one')}${more(p)}`;
      return;
    case 'earned': case 'held': return earned(r);
    case 'already':
      setHero('ok', 'Genuine %BRAND%', r.mine ? 'Already in your wallet' : 'Points already taken');
      body.innerHTML = `<p class="lede">${r.mine ? 'You scanned this one before.' : `Another ${roleName(state.user.role).toLowerCase()} took the points for this unit.`}<span class="hi">पॉइंट पहले ही लिए जा चुके हैं</span></p>
        ${again('Scan the next one')}${more(p)}`;
      return;
    case 'claim_mode':
      if (r.canSell) return sell(r, true);
      setHero('ok', 'Genuine %BRAND%', r.registered ? 'Sale recorded' : '');
      body.innerHTML = `<p class="lede">This is a real %BRAND% product.<span class="hi">यह असली %BRAND% प्रोडक्ट है</span></p>${r.sale ? saleCard(r.sale) : ''}${again('Scan the next one')}${more(p)}`;
      return;
    case 'sale_ready': return sell(r);
    case 'sold': return sold(r);
    case 'genuine': default: return genuine(r);
  }
}

// The product is already in the hero; its details stay one tap away.
function more(p) {
  if (!p) return '';
  const facts = [esc(coverText(coverOfP(p))), p.rlp ? `List ₹${Math.round(p.rlp).toLocaleString('en-IN')}` : '', p.itemCode ? `Item ${esc(p.itemCode)}` : ''].filter(Boolean).join(' · ');
  return `<button type="button" class="btn ghost withic pd-open-btn" data-product="${p.id}" data-name="${esc(p.name || '')}">${icon('tag')}<span>Photos, 3D and details</span></button><details class="fold"><summary>How to fit, cover and code</summary><p class="muted small">${esc([p.category, p.section].filter(Boolean).join(' · '))}${facts ? ` · ${facts}` : ''}</p>
    ${p.howTo ? `<p><b>How to fit and use</b><br><span class="muted">${esc(p.howTo)}</span></p>` : ''}${p.video ? `<a class="btn ghost small" href="${esc(p.video)}" target="_blank" rel="noopener">Watch the video</a>` : ''}</details>`;
}

function saleCard(w, { shop = true } = {}) {
  return `<div class="card warranty-card ${w.status}"><div class="row top" style="flex-wrap:wrap"><div class="grow"><div class="muted small">${cap(saleWord(w))} till · ${w.kind === 'guarantee' ? 'गारंटी' : 'वारंटी'}</div>
      <div class="money" style="font-size:26px">${w.months ? dmy(w.endsOn) : '—'}</div></div>${statusChip(w)}</div>
    <div class="kv"><span>Sold on</span><b>${dmy(w.soldOn)}</b></div>
    ${shop && w.shop ? `<div class="kv"><span>Shop</span><b>${esc(w.shop)}</b></div>` : ''}
    ${w.phone ? `<div class="kv"><span>Customer</span><b class="mono">${esc(w.phone)}</b></div>` : ''}
    ${w.remaining ? `<div class="kv"><span>Left</span><b>${esc(w.remaining)}</b></div>` : ''}</div>`;
}

// A plain phone camera: no login, no sign-up.
function genuine(r) {
  const p = r.product, w = r.sale;
  setHero('ok', 'Genuine %BRAND%', w ? (w.inWarranty ? `In ${saleWord(w)} till ${dmy(w.endsOn)}` : w.status === 'claimed' ? 'Replaced by the shop' : w.months ? `${cap(saleWord(w))} over` : 'Sold') : coverText(coverOfP(p)));
  const next = encodeURIComponent(location.pathname);
  body.innerHTML = (w
    ? `<p class="lede">This is a real %BRAND% product. Its sale is recorded.<span class="hi">असली %BRAND% प्रोडक्ट · बिक्री दर्ज है</span></p>${saleCard(w)}`
    : `<p class="lede">This is a real %BRAND% product.${coverOfP(p).months ? ` It has a <b>${esc(coverText(coverOfP(p)))}</b> from the day you buy it.` : ''}<span class="hi">यह असली %BRAND% प्रोडक्ट है</span></p>
      ${p?.cover?.months ?? p?.warrantyMonths ? `<div class="card tint ask-shop">${icon('shop')}<div><b>Ask your shop to register the sale</b><span class="muted small">This product has a ${esc(coverText(p.cover || { warranty: p.warrantyMonths, months: p.warrantyMonths }))}. The shop scans this code and types your mobile number; you get an SMS with the end date.<span class="hi">दुकानदार से बिक्री दर्ज कराएं · गारंटी / वारंटी का SMS आएगा</span></span></div></div>` : ''}`)
    + more(p)
    + (state.user ? '' : `<details class="fold"><summary>Electrician or shop? Earn on every product</summary>
      <div class="grid2" style="margin-top:10px"><a class="btn ghost" href="/join?as=electrician&next=${next}">Electrician</a><a class="btn ghost" href="/join?as=retailer&next=${next}">Retailer</a></div>
      <p class="small muted" style="margin-top:8px">Already joined? <a href="/login?next=${next}">Sign in</a> and scan again.</p></details>`);
}

function sell(r, claimMode = false) {
  const p = r.product;
  setHero('ok', 'Genuine %BRAND%', 'Record the sale · बिक्री दर्ज करें');
  const cover = p.cover || { guarantee: 0, warranty: p.warrantyMonths || 0, months: p.warrantyMonths || 0 };
  const units = [{ code: r.code, name: p.name, months: cover.months, cover, points: claimMode ? 0 : r.points }];
  body.innerHTML = `<div id="sale"></div>${more(p)}`;
  saleForm($('#sale'), units, {
    backdateDays: r.backdateDays ?? state.rules.saleBackdateDays ?? 30,
    addMore: `/scan?mode=sell&codes=${encodeURIComponent(r.code)}`,
    onDone: (out) => {
      setHero('ok', 'Sale recorded', out.sms ? smsNote(out.sms) : 'Sale recorded', { amount: out.total });
      saleDone(body, out);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
  });
}

function sold(r) {
  const w = r.sale;
  setHero(w.inWarranty ? 'ok' : 'wait', 'Genuine %BRAND%', w.status === 'claimed' ? 'Replaced by the shop' : r.mine ? 'You sold this one' : 'Already sold');
  body.innerHTML = `<p class="lede">${r.mine ? 'You recorded this sale.' : `This unit was sold${w.shop ? ` by <b>${esc(w.shop)}</b>` : ''} on ${dmy(w.soldOn)}.`}<span class="hi">यह यूनिट बिक चुकी है</span></p>
    ${saleCard(w)}
    <a class="btn withic" href="/check?code=${encodeURIComponent(r.code)}">${icon('shield')}<span>Open in Warranty check <span class="hi">वारंटी जाँच</span></span></a>
    ${again('Scan another', 'अगला स्कैन करें', 'btn ghost', '/scan?mode=sell')}${more(r.product)}`;
}

function earned(r) {
  const nowPart = r.points.find((x) => x.part === 'now') || { amount: 0 };
  const later = { amount: r.points.filter((x) => x.part !== 'now' && x.part !== 'bonus').reduce((n, x) => n + x.amount, 0) };
  const bonus = r.points.filter((x) => x.part === 'bonus').reduce((n, x) => n + x.amount, 0);
  const held = r.result === 'held';
  const wait = Number(state.rules.holdDays) || 0;
  setHero(held ? 'wait' : 'ok', held ? 'Saved, on hold' : 'Genuine %BRAND%', held ? 'Points on hold for a check' : 'Added to your wallet', { amount: held ? 0 : r.total });
  // Poster and Passbook already print "+₹N added" in the hero; Showroom shows the number here.
  body.innerHTML = `<div class="card earned">
      <div class="money pop amt-big ${held ? '' : 'plus'}">+${rupees(r.total)}</div>
      <div class="split" aria-hidden="true"><i class="${held ? 'b' : 'a'}" style="flex:${nowPart.amount}"></i><i class="c" style="flex:${later.amount}"></i></div>
      <div class="legend"><span><b style="background:${held ? 'var(--wire)' : 'var(--ok)'}"></b>${rupees(nowPart.amount)} ${held ? 'on hold' : wait ? `ready in ${wait} days` : 'ready now'}</span>
      ${later.amount ? `<span><b style="background:#cfc6e6"></b>${rupees(later.amount)} when the shop records the sale</span>` : ''}${bonus ? `<span><b style="background:var(--accent)"></b>+${rupees(bonus)} bonus${r.boosts?.length ? `: ${esc(r.boosts.map((b) => b?.name || b).join(', '))}` : ''}</span>` : ''}</div>
      ${held ? `<p class="note" style="margin-top:10px">${esc(r.why || 'On hold for a check.')}</p>` : ''}
    </div>
    ${again('Scan the next one')}
    ${more(r.product)}`;
}

const FT = {
  en: {
    back: 'Back to scanning', checking: 'Checking the code…', checkingHi: 'कोड जाँच रहे हैं',
    next: 'Scan the next product', home: 'Back to home', report: 'Report this product to %FIRM%', again: 'Try again',
    reported: (ref) => `Reported${ref ? ` (${ref})` : ''}. %FIRM% will call you. Keep the box.`,
    call: 'Call %FIRM%', noName: 'Unknown product', code: (c) => `Code ${c}`, warranty: (m) => `${m} months warranty`, guarantee: (m) => `${m} months guarantee`,
    stamp: { ok: 'Genuine %BRAND%', again: 'Already scanned', fake: 'Not a %BRAND% code', check: 'Check the code', hold: 'Account on hold' },
    today: 'today', bonus: (a, n) => `Includes +${a} bonus${n ? ` (${n})` : ''}.`,
    earned: { kick: 'Fitted just now', head: 'Added to your wallet', now: (a) => `${a} ready to cash out now.`, one: (a, d) => `${a} ready on ${d}.`, two: (a, d, b) => `${a} ready on ${d}. ${b} more when the shop records the sale.` },
    held: { kick: 'On hold', head: 'Held for now', why: 'Held for a check.', frees: (d) => `Frees by itself on ${d}.` },
    already: { kick: 'Genuine · scanned before', head: 'Points were paid once', mine: (d) => `You scanned this ${d ? `on ${d}` : 'before'}. Each product pays one electrician.`, taken: 'Another electrician scanned this one first. Each product pays one electrician.', cover: (on, to, ok) => `Sold on ${on}. ${ok ? `Covered till ${to}.` : `Cover ended on ${to}.`}` },
    unknown: { kick: 'Warning', head: 'Do not fit this product', text: '%FIRM% did not make this code. It may be a copy. Tell us and keep the box.' },
    bad: { kick: 'Check the code', head: 'This code is not complete', text: 'Check each letter. Codes look like 7Q2K 9RTM X.' },
    wait: { kick: 'Saved', head: 'Waiting for approval', text: (n) => `Points are added once %FIRM% approves you. Scans from the last ${n} days count.` },
    blocked: { kick: 'Genuine %BRAND%', head: 'Your account is on hold', text: 'No points for now. Please call %FIRM%.' },
    real: { kick: 'Genuine %BRAND%', head: 'This is a real %BRAND% product', sold: 'Its sale is recorded.' },
    fail: { kick: 'Could not check', head: 'The code was not checked' },
  },
  hi: {
    back: 'स्कैन पर वापस', checking: 'कोड जाँच रहे हैं…', checkingHi: 'Checking the code',
    next: 'अगला प्रोडक्ट स्कैन करें', home: 'होम पर वापस', report: '%FIRM% को इस प्रोडक्ट की शिकायत करें', again: 'फिर से कोशिश करें',
    reported: (ref) => `शिकायत दर्ज${ref ? ` (${ref})` : ''}। %FIRM% आपको कॉल करेगा। डिब्बा संभाल कर रखें।`,
    call: '%FIRM% को कॉल करें', noName: 'अनजान प्रोडक्ट', code: (c) => `कोड ${c}`, guarantee: (m) => `${m} महीने की गारंटी`, warranty: (m) => `${m} महीने की वारंटी`,
    stamp: { ok: 'असली %BRAND%', again: 'पहले स्कैन हुआ', fake: '%BRAND% कोड नहीं', check: 'कोड जाँचें', hold: 'खाता रुका है' },
    today: 'आज', bonus: (a, n) => `इसमें +${a} बोनस है${n ? ` (${n})` : ''}।`,
    earned: { kick: 'अभी लगाया', head: 'वॉलेट में जुड़ गया', now: (a) => `${a} अभी निकाल सकते हैं।`, one: (a, d) => `${a} ${d} को मिलेंगे।`, two: (a, d, b) => `${a} ${d} को मिलेंगे। ${b} और, जब दुकान बिक्री दर्ज करेगी।` },
    held: { kick: 'रुका हुआ', head: 'अभी रोका गया', why: 'जाँच के लिए रोका गया।', frees: (d) => `${d} को अपने आप खुल जाएगा।` },
    already: { kick: 'असली · पहले स्कैन हुआ', head: 'पॉइंट एक बार ही मिलते हैं', mine: (d) => `आपने इसे ${d ? `${d} को` : 'पहले'} स्कैन किया था। हर प्रोडक्ट पर एक ही इलेक्ट्रीशियन को पॉइंट मिलते हैं।`, taken: 'यह प्रोडक्ट किसी और इलेक्ट्रीशियन ने पहले स्कैन किया। हर प्रोडक्ट पर एक ही इलेक्ट्रीशियन को पॉइंट मिलते हैं।', cover: (on, to, ok) => `${on} को बिका। ${ok ? `${to} तक गारंटी/वारंटी है।` : `गारंटी/वारंटी ${to} को खत्म हुई।`}` },
    unknown: { kick: 'सावधान', head: 'यह प्रोडक्ट न लगाएं', text: 'यह कोड %FIRM% ने नहीं बनाया। यह नकली हो सकता है। हमें बताएं और डिब्बा रखें।' },
    bad: { kick: 'कोड जाँचें', head: 'यह कोड पूरा नहीं है', text: 'हर अक्षर जाँचें। कोड ऐसा होता है: 7Q2K 9RTM X' },
    wait: { kick: 'सेव हुआ', head: 'मंज़ूरी का इंतज़ार', text: (n) => `%FIRM% की मंज़ूरी के बाद पॉइंट जुड़ेंगे। पिछले ${n} दिन के स्कैन गिने जाएंगे।` },
    blocked: { kick: 'असली %BRAND%', head: 'आपका खाता रुका है', text: 'अभी पॉइंट नहीं मिलेंगे। %FIRM% को कॉल करें।' },
    real: { kick: 'असली %BRAND%', head: 'यह असली %BRAND% प्रोडक्ट है', sold: 'इसकी बिक्री दर्ज है।' },
    fail: { kick: 'जाँच नहीं हो पाई', head: 'कोड की जाँच नहीं हुई' },
  },
};
const FAM = ['earned', 'held', 'already', 'unknown', 'bad_code', 'needs_approval', 'blocked', 'claim_mode', 'genuine'];

function famStart() {
  bar(state.user, { fam: true, tabs: false });
  document.body.classList.remove('has-hero');
  document.body.classList.add('f-respage');
  $('#ticket').hidden = true; body.hidden = true;
  $('main').insertAdjacentHTML('afterbegin', '<div class="f-res" id="fres"></div>');
  const t = tr(FT);
  $('#fres').innerHTML = `${stage({ tone: 'wait' })}<div class="f-rbody"><p class="f-kick" role="status">${esc(t.checking)}</p><h1>${esc(t.checkingHi)}</h1></div>`;
}

// Leave the board for a result only the classic page knows (a shop's or a guest's).
function famLeave() {
  $('#fres')?.remove();
  document.body.classList.remove('fam', 'f-respage');
  $('#ticket').hidden = false; body.hidden = false;
  bar(state.user);
}

function stage({ tone, stamp = '', stampCls = '', pic = '' }) {
  const mark = stampCls === 'fake' || stampCls === 'check' ? icon('x') : stampCls === 'hold' ? '' : icon('check');
  return `<div class="f-rstage ${tone}">
      <div class="f-rtop"><a class="f-sq" href="/scan" aria-label="${esc(tr(FT).back)}">${icon('back')}</a></div>
      <div class="f-rpic" id="fpic">${pic}</div>
      <div class="f-laser" aria-hidden="true"><i></i><b></b><i></i></div>
      ${stamp ? `<div class="f-stamp ${stampCls}">${mark}<span>${esc(stamp)}</span></div>` : '<div class="f-stamp f-stamp-wait" aria-hidden="true"></div>'}
    </div>`;
}

async function famResult(r) {
  const t = tr(FT), p = r.product, s = state.rules;
  const nowPart = (r.points || []).find((x) => x.part === 'now')?.amount || 0;
  const later = (r.points || []).filter((x) => x.part !== 'now' && x.part !== 'bonus').reduce((n, x) => n + x.amount, 0);
  const bonus = (r.points || []).filter((x) => x.part === 'bonus').reduce((n, x) => n + x.amount, 0);
  const holdDays = Number(s.holdDays) || 7;  // the approval wait text
  const wait = Number(s.holdDays) || 0;      // points: ready at once unless Rules set a wait
  const readyDay = wait ? dayText(new Date(Date.now() + wait * 864e5).toISOString(), true) : '';
  const plusBonus = bonus ? ` ${t.bonus(rupees(bonus), (r.boosts || []).map((b) => b?.name || b).join(', '))}` : '';
  const cap = (x) => { const v = String(x || '').trim(); return v ? v[0].toUpperCase() + v.slice(1) + (/[.!?]$/.test(v) ? '' : '.') : ''; };
  // tone: stage colour; st: stamp style; amt: the big number; cls: its colour
  let v;
  switch (r.result) {
    case 'earned': v = { tone: 'ok', st: 'ok', stamp: t.stamp.ok, kick: t.earned.kick, amt: `+${rupees(r.total)}`, cls: 'ok', head: t.earned.head, text: (later ? t.earned.two(rupees(nowPart), readyDay || t.today, rupees(later)) : readyDay ? t.earned.one(rupees(nowPart || r.total), readyDay) : t.earned.now(rupees(nowPart || r.total))) + plusBonus }; break;
    case 'held': v = { tone: 'ok', st: 'held', stamp: t.stamp.ok, kick: t.held.kick, amt: rupees(r.total), cls: 'held', head: t.held.head, text: cap(r.why) || t.held.why, look: 'held' }; break;
    case 'already': v = { tone: 'again', st: 'again', stamp: t.stamp.again, kick: t.already.kick, amt: rupees(0), cls: 'again', head: t.already.head, text: (r.mine ? t.already.mine('') : t.already.taken) + (r.sale?.endsOn ? ` ${t.already.cover(dayText(r.sale.soldOn, true), dayText(r.sale.endsOn, true), r.sale.inWarranty)}` : ''), look: r.mine ? 'mine' : '' }; break;
    case 'unknown': v = { tone: 'fake', st: 'fake', stamp: t.stamp.fake, kick: t.unknown.kick, amt: '!', cls: 'fake', head: t.unknown.head, text: t.unknown.text, report: true }; break;
    case 'bad_code': v = { tone: 'again', st: 'check', stamp: t.stamp.check, kick: t.bad.kick, amt: '?', cls: 'again', head: t.bad.head, text: t.bad.text }; break;
    case 'needs_approval': v = { tone: 'ok', st: 'held', stamp: t.stamp.ok, kick: t.wait.kick, amt: '', head: t.wait.head, text: t.wait.text(holdDays) }; break;
    case 'blocked': v = { tone: 'again', st: 'hold', stamp: t.stamp.hold, kick: t.blocked.kick, amt: '', head: t.blocked.head, text: t.blocked.text, call: true }; break;
    default: v = { tone: 'ok', st: 'ok', stamp: t.stamp.ok, kick: t.real.kick, amt: '', head: t.real.head, text: r.registered || r.sale ? t.real.sold : '' };
  }
  const name = p?.name || t.noName;
  const cv = coverOfP(p);
  const line = [t.code(r.pretty || pretty), cv.guarantee ? t.guarantee(cv.guarantee) : '', cv.warranty ? t.warranty(cv.warranty) : ''].filter(Boolean).join(' · ');
  const phone = /^\d{10}$/.test(String(s.officePhone || '')) ? s.officePhone : '';
  const ph = p ? `<span class="f-rph">${esc(name.slice(0, 1))}</span>` : `<span class="f-rph">${icon(v.tone === 'fake' || v.st === 'check' ? 'x' : 'shield')}</span>`;
  $('#fres').innerHTML = `${stage({ tone: v.tone, stamp: v.stamp, stampCls: v.st, pic: p?.photo ? `<img src="${esc(p.photo)}" alt="">` : ph })}
    <div class="f-rbody">
      <p class="f-kick">${esc(v.kick)}</p>
      <h1>${esc(name)}</h1>
      <p class="f-rcode">${esc(line)}</p>
      <div class="f-rcard" role="status">${v.amt ? `<span class="f-ramt ${v.cls}">${esc(v.amt)}</span>` : ''}<span><b>${esc(v.head)}</b><span id="fdetail">${esc(v.text)}</span></span></div>
    </div>
    <div class="f-ract">
      ${v.report ? `<button type="button" class="f-btn bad" id="freport">${esc(t.report)}</button>` : ''}
      ${v.call && phone ? `<a class="f-btn line" href="tel:${esc(phone)}">${icon('phone')}<span>${esc(t.call)}</span></a>` : ''}
      <a class="f-btn" href="/scan">${icon('scan')}<span>${esc(t.next)}</span></a>
      <a class="f-btn text" href="/">${esc(t.home)}</a>
    </div>`;
  if (r.result === 'unknown' && navigator.vibrate) navigator.vibrate([60, 60, 60]);
  if (p && !p.photo) art(p).then((a) => { if (a?.cut && $('#fpic')) $('#fpic').innerHTML = `<img src="${esc(a.cut)}" alt="">`; }).catch(() => {});
  const rep = $('#freport');
  if (rep) {
    rep.onclick = once(rep, async () => {
      try {
        const out = await api('/api/my/help', { topic: 'product', text: `Fake code reported from the scan page: ${r.pretty || pretty}. The scan said %FIRM% never made this code.` });
        rep.outerHTML = `<p class="f-rdone" role="status">${icon('check')}<span>${esc(t.reported(out.reference || ''))}</span></p>`;
      } catch (e) { toast(e.message || String(e)); }
    });
  }
  if (v.look) {
    try {
      const w = await api('/api/my/wallet');
      const rows = (w.history || []).filter((h) => h.code === r.code && h.part === 'now');
      const el = $('#fdetail'); if (!el || !rows.length) return;
      if (v.look === 'held' && rows[0].release_at && rows[0].status === 'held') el.textContent = `${v.text} ${t.held.frees(dayText(rows[0].release_at, true))}`;
      if (v.look === 'mine') el.textContent = t.already.mine(dayText(rows[rows.length - 1].created_at, true));
    } catch { /* the plain words stay */ }
  }
}

function famError(e) {
  const t = tr(FT);
  $('#fres').innerHTML = `${stage({ tone: 'again' })}
    <div class="f-rbody"><p class="f-kick">${esc(t.fail.kick)}</p><h1>${esc(t.fail.head)}</h1><p class="f-rcode">${esc(t.code(pretty))}</p>
      <div class="f-rcard" role="alert"><span><span>${esc(e?.message || String(e))}</span></span></div></div>
    <div class="f-ract"><button type="button" class="f-btn" id="fretry">${esc(t.again)}</button><a class="f-btn text" href="/">${esc(t.home)}</a></div>`;
  $('#fretry').onclick = () => location.reload();
}

run();
