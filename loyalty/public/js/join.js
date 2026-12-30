import { $, session, bar, esc, locate, showError, icon, api, tr, once, famHead, SHOP_APP } from './app.js';
import { mountOtp, prettyPhone } from './auth.js';

const { user } = await session();
const qs = new URLSearchParams(location.search);
const next = qs.get('next');
const as = qs.get('as') || 'electrician';
const ref = (qs.get('ref') || '').replace(/[^\w-]/g, '').slice(0, 20).toUpperCase();
const app = $('#app');

const T = {
  en: { title: 'Join %APP% Loyalty', sub: 'Three things about you, then you can start scanning.', checkFirst: 'First we check your mobile number by SMS.', checked: 'checked by SMS',
    name: 'Your name', town: 'Town or city where you work', pin: 'PIN code', invite: 'Invite code', inviteWhy: '(if a friend gave you one)', invitePh: 'For example LOY-4Q2',
    later: 'Aadhaar, PAN and UPI are asked only when you first cash out.', agree: 'I agree %FIRM% may keep my details for warranty and payments.', what: 'What we keep',
    offers: 'Send me offers and new products (optional)', go: 'Join and start scanning', needName: 'Type your name.', needTown: 'Type your town or city.', badPin: 'A PIN code has 6 digits.',
    mustAgree: 'Please tick that you agree, so %FIRM% can keep your warranty and pay you.', shop: 'Shop owner?', shopApp: 'Use the %APP% shop app', expired: 'The code has expired. Check your number again.' },
  hi: { title: '%APP% Loyalty से जुड़ें', sub: 'अपने बारे में तीन बातें, फिर स्कैन शुरू।', checkFirst: 'पहले SMS से आपका मोबाइल नंबर पक्का करेंगे।', checked: 'SMS से पक्का',
    name: 'आपका नाम', town: 'शहर या कस्बा जहाँ आप काम करते हैं', pin: 'पिन कोड', invite: 'इनवाइट कोड', inviteWhy: '(अगर किसी दोस्त ने दिया हो)', invitePh: 'जैसे LOY-4Q2',
    later: 'आधार, PAN और UPI सिर्फ़ पहली बार पैसे निकालते समय पूछे जाते हैं।', agree: 'मैं सहमत हूँ कि %FIRM% वारंटी और भुगतान के लिए मेरी जानकारी रखे।', what: 'हम क्या रखते हैं',
    offers: 'ऑफ़र और नए प्रोडक्ट भेजें (मर्ज़ी से)', go: 'जुड़ें और स्कैन शुरू करें', needName: 'अपना नाम लिखें।', needTown: 'अपना शहर लिखें।', badPin: 'पिन कोड 6 अंकों का होता है।',
    mustAgree: 'सहमति पर टिक करें, ताकि %FIRM% वारंटी रख सके और पैसे दे सके।', shop: 'दुकानदार?', shopApp: '%APP% shop ऐप खोलें', expired: 'कोड पुराना हो गया। नंबर फिर से पक्का करें।' },
};

// ---------- electrician ----------
function stash() {
  try { const s = JSON.parse(sessionStorage.getItem('loy.join') || 'null'); if (s && s.phone && s.otp && Date.now() - s.at < 9 * 60e3) return s; } catch { /* private mode */ }
  return null;
}
function famShell(inner) {
  document.body.classList.add('fam');
  app.classList.remove('wrap');
  app.innerHTML = `${famHead({ title: '', back: '/login', plain: true })}<div class="f-page f-form">${inner}</div>`;
}
function verifyFirst() {
  const t = tr(T);
  famShell(`<h1 class="f-h1">${t.title}</h1><p class="f-sub">${t.checkFirst}</p><div class="f-card f-pad" id="box"></div>
    <p class="f-shopline">${t.shop} <a href="${esc(SHOP_APP)}">${t.shopApp}</a></p>`);
  mountOtp($('#box'), { onDone: done, onNoAccount: (phone, otp) => famForm({ phone, otp }) });
}
function famForm(s) {
  const t = tr(T);
  const masked = `+91 ${s.phone.slice(0, 2)}•••• ${s.phone.slice(6)}`;
  famShell(`<h1 class="f-h1">${t.title}</h1><p class="f-sub">${t.sub}</p>
    <div class="f-verified"><span class="f-vtick">${icon('f-check')}</span><span><b class="f-num">${masked}</b> ${t.checked}</span></div>
    <label class="f-lbl" for="jn">${t.name}</label><input class="f-in" id="jn" autocomplete="name" maxlength="60" enterkeyhint="next" required>
    <label class="f-lbl" for="jt">${t.town}</label><input class="f-in" id="jt" autocomplete="address-level2" maxlength="40" enterkeyhint="next" required>
    <label class="f-lbl" for="jp">${t.pin}</label><input class="f-in f-pin" id="jp" inputmode="numeric" pattern="[0-9]*" autocomplete="postal-code" maxlength="6" enterkeyhint="next" required>
    <label class="f-lbl" for="jr">${t.invite} <span class="f-opt">${t.inviteWhy}</span></label><input class="f-in f-ref" id="jr" maxlength="20" autocapitalize="characters" autocomplete="off" placeholder="${t.invitePh}" value="${esc(ref)}">
    <p class="f-note f-later">${icon('f-lock')}<span>${t.later}</span></p>
    <label class="f-check"><input type="checkbox" id="agree"><span>${t.agree} <a href="/privacy" target="_blank">${t.what}</a></span></label>
    <label class="f-check"><input type="checkbox" id="offers"><span>${t.offers}</span></label>
    <div id="je" aria-live="polite"></div>
    <button class="f-btn" id="jgo" type="button">${t.go}</button>`);
  const pin = $('#jp');
  pin.addEventListener('input', () => { const v = pin.value.replace(/\D/g, '').slice(0, 6); if (v !== pin.value) pin.value = v; });
  setTimeout(() => $('#jn').focus(), 50);
  const b = $('#jgo');
  b.onclick = once(b, async () => {
    const name = $('#jn').value.trim(), town = $('#jt').value.trim(), p = pin.value.trim();
    const bad = !name ? [t.needName, '#jn'] : !town ? [t.needTown, '#jt'] : !/^[1-9]\d{5}$/.test(p) ? [t.badPin, '#jp'] : !$('#agree').checked ? [t.mustAgree, '#agree'] : null;
    if (bad) { showError($('#je'), new Error(bad[0])); $(bad[1]).focus(); return; }
    try {
      const r = await api('/api/login', { phone: s.phone, otp: s.otp, role: 'electrician', join: { name, town, pin: p, ref: $('#jr').value.trim().toUpperCase(), consent: true, offers: $('#offers').checked } });
      try { sessionStorage.removeItem('loy.join'); } catch { /* fine */ }
      done(r.user);
    } catch (e) {
      if (/code/i.test(e.message) && e.status !== 403) { try { sessionStorage.removeItem('loy.join'); } catch { /* fine */ } showError($('#je'), new Error(t.expired)); setTimeout(verifyFirst, 1800); return; }
      showError($('#je'), e);
    }
  });
}

// ---------- shops, stockists and partners (their own form) ----------
function pick() {
  bar(user);
  app.innerHTML = `<div class="hero"><div class="eyebrow">Join %FIRM%</div><h1>Who are you?</h1><p>आप कौन हैं?</p></div>
  <div class="roles">
    <a class="role" href="?as=electrician${next ? `&next=${encodeURIComponent(next)}` : ''}"><span class="ico copper">${icon('bolt')}</span><div><b>Electrician <span class="hi">इलेक्ट्रीशियन</span></b><span class="muted small">Rupees on every product you fit, paid to UPI.</span></div></a>
    <a class="role" href="${esc(SHOP_APP)}"><span class="ico">${icon('shop')}</span><div><b>Retailer <span class="hi">दुकानदार</span></b><span class="muted small">Use the %APP% shop app: points on every %BRAND% product you sell.</span></div></a>
    <a class="role" href="?as=stockist${next ? `&next=${encodeURIComponent(next)}` : ''}"><span class="ico">${icon('box')}</span><div><b>Stockist <span class="hi">स्टॉकिस्ट</span></b><span class="muted small">You stock %BRAND% for shops in your area.</span></div><span class="chev">${icon('chev')}</span></a>
    <a class="role" href="?as=partner${next ? `&next=${encodeURIComponent(next)}` : ''}"><span class="ico">${icon('users')}</span><div><b>Channel partner <span class="hi">चैनल पार्टनर</span></b><span class="muted small">You sell %BRAND% to customers and projects.</span></div><span class="chev">${icon('chev')}</span></a>
  </div>`;
}

function shopForm() {
  bar(user);
  const ROLE = { retailer: 'Retailer', stockist: 'Stockist', partner: 'Channel partner' };
  app.innerHTML = `<div class="hero"><div class="eyebrow">${ROLE[as]}</div>
    <h1>${as === 'stockist' ? 'Scan the %BRAND% stock you receive' : 'Earn on every %FIRM% you sell'}</h1>
    <p>Approved by %FIRM% against your shop in our books.</p></div>
  <div class="card" id="f">
    <label class="f" for="name">Your name <span class="hi">नाम</span></label><input id="name" autocomplete="name">
    <label class="f" for="shop">Shop name, as on our bills <span class="hi">दुकान का नाम</span></label><input id="shop"><label class="f" for="gst">GSTIN (optional)</label><input id="gst" autocapitalize="characters" maxlength="15"><div id="dpick"></div>
    <div class="grid2"><div><label class="f" for="town">Town <span class="hi">शहर</span></label><input id="town"></div><div><label class="f" for="pin">Pin code <span class="hi">पिन</span></label><input id="pin" inputmode="numeric" maxlength="6"></div></div>
    <label class="check"><input type="checkbox" id="loc"> <span>I am at my shop now: save its location (needed for scans)</span></label>
    <label class="check"><input type="checkbox" id="agree"> <span>I agree %FIRM% may keep my details for warranty and service. <a href="/privacy" target="_blank">What we keep</a></span></label>
    <label class="check"><input type="checkbox" id="offers"> <span>Send me offers and new products too (optional)</span></label>
    <div id="err"></div><button class="btn" id="next">Next: verify mobile <span class="hi">आगे</span></button></div>`;
  const dists = new Set();
  api('/api/distributors').then(({ rows }) => {
    if (!rows.length) return;
    const box = $('#dpick');
    const draw = () => { box.innerHTML = `<label class="f">Who do you buy %BRAND% from? <span class="hi">डिस्ट्रीब्यूटर (5 तक)</span></label><div class="chips-pick">${rows.map((r) => `<button type="button" data-d="${r.id}" class="${dists.has(r.id) ? 'on' : ''}" aria-pressed="${dists.has(r.id)}">${esc(r.name)}${r.town ? `<small>${esc(r.town)}</small>` : ''}</button>`).join('')}</div>`; };
    box.onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; const id = +b.dataset.d; dists.has(id) ? dists.delete(id) : dists.size < 5 && dists.add(id); draw(); };
    draw();
  }).catch(() => {});
  let geo = null;
  $('#loc').addEventListener('change', (e) => { if (e.target.checked) locate().then((g) => { geo = g; }); else geo = null; });
  $('#next').onclick = () => {
    const name = $('#name').value.trim();
    if (!name) return showError($('#err'), new Error('Type your name.'));
    if (!$('#shop').value.trim()) return showError($('#err'), new Error('Type your shop name.'));
    if (!$('#agree').checked) return showError($('#err'), new Error('Please tick that you agree, so we can keep your warranty.'));
    // Read now: the OTP box below replaces the form. Only the location may still arrive later.
    const filled = { name, town: $('#town').value, pin: $('#pin').value, shopName: $('#shop').value, gstin: $('#gst').value, distributors: [...dists], consent: true, offers: $('#offers').checked };
    const join = () => ({ ...filled, ...(geo || {}) });
    const box = $('#f'); box.innerHTML = '<h2>Verify your mobile <span class="hi">OTP से मोबाइल पक्का करें</span></h2><div id="otpbox"></div>';
    mountOtp($('#otpbox'), { role: as, join, onDone: done });
  };
}

function done(u) {
  // Waiting for approval (or sent back): the pending screen says what happens next.
  if (u.status === 'pending' || u.status === 'rejected') { location.replace('/pending'); return; }
  location.replace(next && /^\/(?![\/\\])/.test(next) && !next.includes('//') ? next : '/');
}

if (as === 'electrician') {
  if (user && user.role === 'electrician') done(user);
  else { const s = stash(); if (s) famForm(s); else verifyFirst(); }
} else if (['retailer', 'stockist', 'partner'].includes(as)) {
  if (user && user.role === as) done(user); else shopForm();
} else pick();
