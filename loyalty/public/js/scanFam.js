import { $, api, esc, rupees, icon, tr, dayText, locate, inApp, openAppSettings, art, once } from './app.js';
import { codeFromText } from './codeText.js';
import { qrFromFile } from './qrImage.js';
import { beep } from './sale.js';
import { reader, CAMERA, tune } from './qrCam.js';

const T = {
  en: { title: 'Scan products', back: 'Back', torch: 'Torch', point: 'Point at the code on the box', keep: 'Keep the code inside the frame', checking: 'Checking…',
    none: 'No products yet', count: (n) => `${n} ${n === 1 ? 'product' : 'products'} scanned`, stays: 'Camera stays on. Scan the next box.', empty: 'Each box you scan shows here with what it earned.',
    type: 'Type the code', done: 'Done', check: 'Check', codeLbl: 'The code under the QR', photo: 'Pick a photo of the code', close: 'Back to the camera', reading: 'Reading the photo…',
    noCodeInPhoto: 'No %BRAND% code in this photo. Take a sharper photo, closer to the code.', badPhoto: 'This photo could not be opened. Try another one.',
    notOurs: 'That QR is not a %BRAND% code.', tooShort: 'Type the full code. It looks like 7Q2K 9RTM X.', inList: 'Already in this list.', sameUnit: 'Same product: its box and product labels are one code.', noPts: 'Genuine · no points on this product yet',
    added: (d) => `Added · ready ${d}`, addedNow: 'Added · ready to cash out', today: 'today', bonus: (a) => `+${a} bonus`, split: (a, d, b) => `${a} ready ${d} · ${b} when the shop records the sale`, held: (why) => `On hold: ${why || 'for a check'}`,
    mine: 'Already scanned by you', taken: 'Points already taken by another electrician', fake: 'Not genuine: %FIRM% never made this code', report: 'Report',
    approval: 'Saved · counts once %FIRM% approves you', blocked: 'Account on hold. Call %FIRM%.', genuine: 'Genuine %BRAND%', failed: 'Could not check. Try again.',
    camOff: 'The camera is off for %APP% Loyalty', camApp: 'Allow the camera in the app settings, then come back.', camWeb: 'Allow the camera for this site: tap the lock next to the address, then Camera.',
    camNone: 'This browser cannot use the camera here. Type the code or pick a photo.', settings: 'Open app settings', retry: 'Try the camera again',
    noGeo: 'Location is off, so points wait until the shop records the sale.', geoOn: 'Turn on location' },
  hi: { title: 'प्रोडक्ट स्कैन करें', back: 'वापस', torch: 'टॉर्च', point: 'डिब्बे के कोड पर कैमरा रखें', keep: 'कोड फ्रेम के अंदर रखें', checking: 'जाँच हो रही है…',
    none: 'अभी कोई प्रोडक्ट नहीं', count: (n) => `${n} प्रोडक्ट स्कैन हुए`, stays: 'कैमरा चालू है। अगला डिब्बा स्कैन करें।', empty: 'हर स्कैन किया डिब्बा यहाँ दिखेगा, कितना मिला उसके साथ।',
    type: 'कोड लिखें', done: 'हो गया', check: 'जाँचें', codeLbl: 'QR के नीचे लिखा कोड', photo: 'कोड की फोटो चुनें', close: 'कैमरे पर वापस', reading: 'फोटो पढ़ रहे हैं…',
    noCodeInPhoto: 'फोटो में %BRAND% कोड नहीं मिला। पास से साफ़ फोटो लें।', badPhoto: 'यह फोटो नहीं खुली। दूसरी फोटो चुनें।',
    notOurs: 'यह %FIRM% का QR नहीं है।', tooShort: 'पूरा कोड लिखें, जैसे 7Q2K 9RTM X', inList: 'यह पहले से सूची में है।', sameUnit: 'वही प्रोडक्ट: डिब्बे और प्रोडक्ट के लेबल एक ही कोड हैं।', noPts: 'असली · इस प्रोडक्ट पर अभी पॉइंट नहीं हैं',
    added: (d) => `जुड़ा · ${d} को तैयार`, addedNow: 'जुड़ा · अभी निकाल सकते हैं', today: 'आज', bonus: (a) => `+${a} बोनस`, split: (a, d, b) => `${a} ${d} को तैयार · ${b} दुकान की बिक्री दर्ज होने पर`, held: (why) => `रुका है: ${why || 'जाँच के लिए'}`,
    mine: 'आप पहले स्कैन कर चुके हैं', taken: 'इसके पॉइंट दूसरे इलेक्ट्रीशियन ले चुके हैं', fake: 'असली नहीं: %FIRM% ने यह कोड नहीं बनाया', report: 'बताएँ',
    approval: 'सेव हुआ · मंज़ूरी के बाद जुड़ेगा', blocked: 'खाता रुका है। %FIRM% को फ़ोन करें।', genuine: 'असली %BRAND%', failed: 'जाँच नहीं हो पाई। फिर कोशिश करें।',
    camOff: '%APP% Loyalty के लिए कैमरा बंद है', camApp: 'ऐप की सेटिंग में कैमरा चालू करें, फिर वापस आएँ।', camWeb: 'इस साइट के लिए कैमरा चालू करें: पते के पास ताले पर टैप करें, फिर कैमरा।',
    camNone: 'यह ब्राउज़र यहाँ कैमरा नहीं चला सकता। कोड लिखें या फोटो चुनें।', settings: 'ऐप की सेटिंग खोलें', retry: 'कैमरा फिर चालू करें',
    noGeo: 'लोकेशन बंद है, इसलिए पॉइंट दुकान की बिक्री दर्ज होने तक रुकेंगे।', geoOn: 'लोकेशन चालू करें' },
};

export function famScan({ user, rules = {} }) {
  const t = tr(T);
  document.body.classList.add('fam', 'f-scanpage');
  const canScan = !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
  const KEY = 'loy.scanList';
  let items = [];
  try { items = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { /* private mode */ }
  const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(items.slice(0, 40))); } catch { /* private mode */ } };

  $('#app').innerHTML = `<div class="f-scan">
    <div class="f-stage" id="stage">
      ${canScan ? '<video id="v" playsinline muted aria-hidden="true"></video>' : ''}
      <header class="f-scan-top"><a class="f-sq" href="/" aria-label="${t.back}">${icon('f-back')}</a><h1>${t.title}</h1>
        <button type="button" class="f-sq" id="torch" hidden aria-label="${t.torch}" aria-pressed="false">${icon('f-torch')}</button></header>
      <div class="f-frame" aria-hidden="true"><i></i><i></i><i></i><i></i><b class="f-sweep"></b></div>
      <div class="f-scan-say"><p id="say" aria-live="polite">${t.point}</p><p id="say2">${t.keep}</p></div>
      <div class="f-camoff" id="camoff" hidden></div>
    </div>
    <section class="f-ssheet" aria-label="${t.title}"><div class="f-grab" aria-hidden="true"></div>
      <div class="f-ssum"><div><p class="f-scount" id="count"></p><p>${t.stays}</p></div><span class="f-stotal" id="total"></span></div>
      <ul class="f-slist" id="list"></ul>
      <div class="f-type" id="typer" hidden>
        <label class="f-lbl" for="code">${t.codeLbl}</label>
        <div class="f-typerow"><input class="f-in f-codein" id="code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="40" placeholder="7Q2K 9RTM X" enterkeyhint="go">
          <button type="button" class="f-btn" id="go">${t.check}</button></div>
        <p class="f-hint" id="typeMsg" aria-live="polite"></p>
        <label class="f-btn line f-photo">${icon('f-scan')}${t.photo}<input type="file" accept="image/*" id="pick" hidden></label>
      </div>
      <div class="f-sact"><button type="button" class="f-btn line" id="typeBtn" aria-expanded="false" aria-controls="typer">${t.type}</button><a class="f-btn" href="/me#wallet" id="done">${t.done}</a></div>
    </section></div>`;

  // ---------- the list ----------
  const wait = Number(rules.holdDays) || 0; // points are ready at once unless Rules set a wait
  const readyDay = () => (wait ? dayText(new Date(Date.now() + wait * 864e5).toISOString(), true) : '');
  const thumb = (it) => (it.img ? `<img src="${esc(it.img)}" alt="" loading="lazy">` : `<span class="ph">${esc((it.name || 'S').slice(0, 1))}</span>`);
  const paint = (fresh) => {
    const counted = items.filter((x) => x.amt > 0);
    $('#count').textContent = counted.length ? t.count(counted.length) : t.none;
    const sum = counted.reduce((s, x) => s + x.amt, 0);
    $('#total').textContent = `+${rupees(sum)}`; $('#total').classList.toggle('zero', !sum);
    $('#list').innerHTML = items.length ? items.map((it, i) => `<li class="${i === 0 && fresh ? 'pop' : ''}"><span class="f-thumb">${thumb(it)}</span>
        <span class="f-li"><b>${esc(it.name)}</b><span class="${it.tone}">${esc(it.note)}${it.tone === 'bad' ? ` · <a href="/q/${encodeURIComponent(it.code)}">${t.report}</a>` : ''}</span></span>
        <span class="f-amt ${it.amt > 0 ? (it.tone === 'warn' ? 'warn' : 'ok') : 'quiet'}">${it.amt > 0 ? '+' : ''}${rupees(it.amt)}</span></li>`).join('')
      : `<li class="f-sempty">${t.empty}</li>`;
  };
  $('#done').addEventListener('click', () => { items = []; save(); });
  paint(false);

  const say = (a, b = '') => { $('#say').textContent = a; $('#say2').textContent = b; };
  let sayT = 0;
  const sayFor = (a, ms = 2600) => { clearTimeout(sayT); say(a); sayT = setTimeout(() => say(t.point, t.keep), ms); };

  let geo = null, geoAt = 0, geoAsked = false;
  try { const g = JSON.parse(sessionStorage.getItem('loy.geo') || 'null'); if (g && Date.now() - g.at < 5 * 60e3) { geo = g.geo; geoAt = g.at; } } catch { /* none */ }
  const freshGeo = async () => {
    if (geoAsked && Date.now() - geoAt < 5 * 60e3) return;
    geoAsked = true;
    const g = await locate(8000).catch(() => null);
    if (g) { geo = g; geoAt = Date.now(); try { sessionStorage.setItem('loy.geo', JSON.stringify({ geo, at: geoAt })); } catch { /* private mode */ } }
    else if (!geo && Number(rules.holdPoints) === 1 && !$('#nogeo')) { // holds off: the points are ready at once, so nothing waits
      $('.f-scan-say').insertAdjacentHTML('afterend', `<p class="f-nogeo" id="nogeo">${t.noGeo}${inApp() ? ` <button type="button" class="f-link" id="geoOn">${t.geoOn}</button>` : ''}</p>`);
      $('#geoOn')?.addEventListener('click', () => openAppSettings('location'));
    }
  };
  if (!geo) freshGeo(); else geoAsked = true;
  setInterval(() => { geoAsked = false; freshGeo(); }, 5 * 60e3);

  // ---------- one code ----------
  const busyCodes = new Set();
  const rowOf = (code) => items.find((x) => x.code === code || x.keys?.includes(code));
  let inListAt = 0;
  const sayInList = (msg = t.inList) => { if (Date.now() - inListAt > 2500) { inListAt = Date.now(); sayFor(msg); } };
  async function check(raw, { typed = false } = {}) {
    const code = codeFromText(raw);
    if (!code) { if (typed) $('#typeMsg').textContent = String(raw || '').trim().length < 8 ? t.tooShort : t.notOurs; else sayFor(t.notOurs); return false; }
    if (busyCodes.has(code)) return true;
    if (rowOf(code)) { if (typed) $('#typeMsg').textContent = t.inList; sayInList(); return true; }
    busyCodes.add(code); say(t.checking);
    try {
      const r = await api('/api/scan', { code, ...(geo || {}) });
      const p = r.product || {};
      // The other label of a unit already in the list: one row, no second "already scanned".
      const same = r.code && rowOf(r.code);
      if (same) {
        if (!same.keys?.includes(code)) { same.keys = [...(same.keys || []), code]; save(); }
        sayInList(t.sameUnit);
        return true;
      }
      const it = { code: r.code || code, keys: [code], name: p.name || r.pretty || code, img: p.photo || '', amt: 0, tone: '', note: '' };
      if (!it.img && p.itemCode) art({ itemCode: p.itemCode }).then((a) => { if (a?.cut) { it.img = a.cut; save(); paint(false); } }).catch(() => {});
      const nowPart = (r.points || []).find((x) => x.part === 'now')?.amount || 0;
      const later = (r.points || []).filter((x) => x.part !== 'now' && x.part !== 'bonus').reduce((s, x) => s + x.amount, 0);
      const bonus = (r.points || []).filter((x) => x.part === 'bonus').reduce((s, x) => s + x.amount, 0);
      switch (r.result) {
        case 'earned': it.amt = r.total || 0; it.note = (!it.amt ? t.noPts : later && nowPart ? t.split(rupees(nowPart), readyDay() || t.today, rupees(later)) : readyDay() ? t.added(readyDay()) : t.addedNow) + (bonus ? ` · ${t.bonus(rupees(bonus))}` : ''); break;
        case 'held': it.amt = r.total || 0; it.tone = 'warn'; it.note = t.held(r.why); break;
        case 'already': it.tone = 'warn'; it.note = r.mine ? t.mine : t.taken; break;
        case 'unknown': case 'bad_code': it.tone = 'bad'; it.note = t.fake; it.name = r.pretty || code; break;
        case 'needs_approval': it.note = t.approval; break;
        case 'blocked': it.tone = 'bad'; it.note = t.blocked; break;
        default: it.note = t.genuine;
      }
      const good = ['earned', 'held', 'needs_approval'].includes(r.result);
      beep(good); if (good) navigator.vibrate?.(30);
      items.unshift(it); save(); paint(true);
      sayFor(good ? `${it.name}${it.amt ? ` · +${rupees(it.amt)}` : ''}` : it.note);
      return true;
    } catch (e) {
      beep(false); sayFor(e.status === 0 || !e.status ? t.failed : e.message, 4000);
      if (typed) $('#typeMsg').textContent = e.message || t.failed;
      return false;
    } finally { setTimeout(() => busyCodes.delete(code), 1500); }
  }

  // ---------- type the code, or a photo ----------
  const typer = $('#typer'), typeBtn = $('#typeBtn');
  const showTyper = (open) => {
    typer.hidden = !open; $('#list').hidden = open; typeBtn.setAttribute('aria-expanded', String(open));
    typeBtn.textContent = open ? t.close : t.type; $('#typeMsg').textContent = '';
    if (open) setTimeout(() => $('#code').focus(), 50);
  };
  typeBtn.onclick = () => showTyper(typer.hidden);
  const go = $('#go');
  go.onclick = once(go, async () => { if (await check($('#code').value, { typed: true })) { $('#code').value = ''; showTyper(false); } });
  $('#code').addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
  $('#code').addEventListener('input', () => { $('#typeMsg').textContent = ''; });
  $('#pick').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    $('#typeMsg').textContent = t.reading;
    try {
      const txt = await qrFromFile(f);
      if (txt && codeFromText(txt)) { $('#typeMsg').textContent = ''; if (await check(txt)) showTyper(false); }
      else $('#typeMsg').textContent = t.noCodeInPhoto;
    } catch { $('#typeMsg').textContent = t.badPhoto; }
  };

  // ---------- the camera ----------
  if (!canScan) { camOff(t.camNone, false); showTyper(true); return; }
  let stream = null, wanted = true, starting = false;
  const stop = () => { stream?.getTracks().forEach((x) => x.stop()); stream = null; };
  function camOff(msg, retry = true) {
    const box = $('#camoff'); box.hidden = false; $('#stage').classList.add('off');
    box.innerHTML = `<p><b>${t.camOff}</b><span>${msg}</span></p>
      ${inApp() && retry ? `<button type="button" class="f-btn" id="camSet">${t.settings}</button>` : ''}${retry ? `<button type="button" class="f-btn line" id="camRetry">${t.retry}</button>` : ''}`;
    $('#camSet')?.addEventListener('click', () => openAppSettings());
    $('#camRetry')?.addEventListener('click', () => { wanted = true; start(); });
  }
  async function start() {
    if (stream || starting) return;
    starting = true;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
      if (!wanted || document.hidden) { stop(); return; }
      const v = $('#v'); v.srcObject = stream; await v.play();
      $('#camoff').hidden = true; $('#stage').classList.remove('off');
      const track = stream.getVideoTracks()[0], torch = $('#torch');
      tune(track);
      torch.hidden = !track?.getCapabilities?.().torch;
      torch.setAttribute('aria-pressed', 'false');
      torch.onclick = async () => {
        const on = torch.getAttribute('aria-pressed') !== 'true';
        try { await track.applyConstraints({ advanced: [{ torch: on }] }); torch.setAttribute('aria-pressed', String(on)); } catch { /* no torch after all */ }
      };
      loop(v, stream);
    } catch {
      stop(); camOff(inApp() ? t.camApp : t.camWeb); showTyper(true);
    } finally { starting = false; }
  }
  let read = null;
  async function loop(v, s) {
    read = read || await reader();
    const tried = new Map(); // label text -> when it was last sent, so a label held in view is checked once
    const tick = async () => {
      if (stream !== s) return; // stopped or restarted
      const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
      if (!typing) {
        try {
          const codes = (await read(v)).map(codeFromText).filter(Boolean);
          const next = codes.find((c) => !rowOf(c) && !(Date.now() - (tried.get(c) || 0) < 3000));
          if (next) { tried.set(next, Date.now()); await check(next); }
          else if (codes.length && codes.every((c) => rowOf(c))) sayInList();
        } catch { /* frame not ready */ }
      }
      setTimeout(() => requestAnimationFrame(tick), 110);
    };
    tick();
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); else if (wanted && $('#camoff').hidden) start(); });
  addEventListener('pagehide', stop);
  start();
}
