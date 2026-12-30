// In-app scanner. Uses the phone browser's own QR reader (BarcodeDetector,
// in Chrome on Android), else the bundled jsQR. A photo from the gallery
// works too (Pick a photo), and typing the code always works.
//   /scan                    open the code's page (/q/<code>)
//   /scan?mode=sell          a shop: several units for one customer, one sale
//   /scan?mode=check         a shop: warranty check of a returned unit
//   /scan?mode=replace&old=X a shop: scan the NEW unit that replaces X
//   /scan?mode=given          a shop: the NEW pieces handed over for faulty ones with no QR (no points)
//   /scan?mode=stock         a stockist: units received (no warranty; points only if Rules say)
// Torch button where the camera has one; beep on/off, remembered on this phone.
// Electricians get their own scanner (scanFam.js, design board "Scan"): the camera stays on
// and each box is checked in place.
import { $, session, bar, api, esc, icon, isSeller, rupees, isElec, inApp, openAppSettings } from './app.js';
import { codeFromText } from './codeText.js';
import { qrFromFile } from './qrImage.js';
import { saleForm, saleDone, beep, beepOn, setBeep, coverOf, coverText, ymdIST, dmy, addMonths } from './sale.js';
import { reader, CAMERA, tune } from './qrCam.js';

const { user, rules = {} } = await session();
const qs = new URLSearchParams(location.search);
const isShop = isSeller(user);
const isStockist = user?.role === 'stockist' && user.status === 'approved';
const mode = isShop && ['sell', 'check', 'replace', 'given'].includes(qs.get('mode')) ? qs.get('mode') : isStockist && qs.get('mode') !== 'open' ? 'stock' : 'open';
const app = $('#app');
if (isElec(user) && mode === 'open') (await import('./scanFam.js')).famScan({ user, rules });
else classic();

function classic() {
bar(user);
const canScan = !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;
const TITLE = {
  sell: ['Record a sale', 'Scan every unit the customer is buying', 'बिक्री · हर यूनिट स्कैन करें'],
  check: ['Warranty check', 'Scan the product the customer brought back', 'वारंटी जाँच · वापस आया प्रोडक्ट स्कैन करें'],
  stock: ['Receive stock', 'Scan each box as it comes in', 'माल प्राप्त · हर बॉक्स स्कैन करें'],
  replace: ['Replacement', `Now scan the NEW unit that replaces ${esc(qs.get('old') || '')}`, 'नई यूनिट स्कैन करें'],
  given: ['Replacement given', 'Scan each NEW piece you give in place of a faulty one. No points for these.', 'बदले में दी गई नई यूनिट स्कैन करें · इन पर पॉइंट नहीं'],
};
const listMode = mode === 'sell' || mode === 'given';

const scanner = `${mode !== 'open' ? `<div class="mode-head"><h1>${TITLE[mode][0]}</h1><p>${TITLE[mode][1]}<span class="hi">${TITLE[mode][2]}</span></p></div>` : ''}
  ${canScan ? `<div class="viewfinder ${listMode ? 'short' : ''}" id="vf"><video id="v" playsinline muted></video><div class="frame"></div><div class="beam"></div>
    <div class="hint">Point at the %BRAND% code<span class="hi"> · कोड पर कैमरा रखें</span></div>
    <div class="cam-tools"><button type="button" class="round" id="torch" hidden aria-label="Torch" aria-pressed="false">${icon('torch')}</button>
      <button type="button" class="round" id="beep" aria-label="Beep" aria-pressed="${beepOn()}">${beepOn() ? '🔔' : '🔕'}</button></div></div>
    ${listMode ? '<div id="sale"></div>' : ''}${mode === 'stock' ? '<div id="got"></div>' : ''}
    <button class="btn ${listMode ? 'ghost' : ''}" id="start" style="margin-top:12px">Start camera <span class="hi">कैमरा चालू करें</span></button>`
  : `<div class="card tint"><h3>Use your phone's camera</h3><p>Open the camera app and point it at the %BRAND% code. The page opens by itself.</p><p class="muted small">कैमरा ऐप खोलें और कोड पर रखें।</p></div>`}
  <label class="btn ghost" id="pickL" style="margin-top:10px">Pick a photo <span class="hi">गैलरी से फोटो चुनें</span><input type="file" accept="image/*" id="pick" hidden></label>
  <div id="pickMsg" role="status"></div>
  <details class="fold" ${canScan ? '' : 'open'}><summary>Type the code instead <span class="hi">या कोड लिखें</span></summary>
    <input id="t" aria-label="%BRAND% code" class="mono" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" placeholder="7Q2K 9RTM X" maxlength="40" style="font-size:20px;text-align:center">
    <button class="btn ghost" id="go" style="margin-top:10px">${listMode ? 'Add to the list' : 'Check'} <span class="hi">${listMode ? 'सूची में जोड़ें' : 'जाँचें'}</span></button></details>
  ${listMode && !canScan ? '<div id="sale"></div>' : ''}${mode === 'stock' && !canScan ? '<div id="got"></div>' : ''}
  ${mode === 'check' ? '<a class="linkbtn center" href="/check#mobile">Or type the customer\'s mobile number</a>' : ''}
  ${mode === 'sell' ? '<a class="linkbtn center" href="/scan?mode=given">Giving a new piece for a faulty one? Scan it here: no points</a>' : ''}
  ${mode === 'given' ? '<a class="linkbtn center" href="/replacements">Replacements waiting for pickup</a>' : ''}
  ${user && user.role !== 'customer' && mode === 'open' ? `<p class="small muted" style="text-align:center">Your location is checked with each scan.</p>` : ''}`;

app.innerHTML = `<div class="wrap">${scanner}</div>`;

// ---------- the multi-scan list (mode=sell) ----------
const KEY = mode === 'given' ? 'loy.givenList' : 'loy.sellList';
let units = [];
try { units = JSON.parse(sessionStorage.getItem(KEY) || '[]'); } catch { /* private mode */ }
const save = () => { try { sessionStorage.setItem(KEY, JSON.stringify(units)); } catch { /* private mode */ } };
const showSale = () => {
  if (mode === 'given') { showGiven(); return; }
  if (mode !== 'sell') return;
  const box = $('#sale');
  if (!units.length) { box.innerHTML = '<p class="small muted center" style="margin:14px 0 0">Scanned units show here. Type the customer\'s mobile only if a unit has guarantee or warranty.<span class="hi">स्कैन की गई यूनिट यहाँ दिखेंगी</span></p>'; return; }
  saleForm(box, units, {
    backdateDays: rules.saleBackdateDays ?? 30,
    onRemove: (c) => { units = units.filter((u) => u.code !== c); save(); showSale(); },
    onDone: (out) => { units = []; save(); stopCam(); app.querySelector('.wrap').innerHTML = '<div id="done"></div>'; saleDone($('#done'), out); window.scrollTo({ top: 0 }); },
  });
};
let busy = false;
const unitOf = (c) => units.find((u) => u.code === c || u.keys?.includes(c));
let inListAt = 0;
const sayInList = (msg) => { if (Date.now() - inListAt > 2500) { inListAt = Date.now(); flash(msg, false); } };
async function addUnit(c) {
  if (busy) return true;
  const had = unitOf(c);
  if (had) { sayInList(`${had.name || c} is already on the list`); return true; }
  busy = true;
  try {
    const r = await api(mode === 'given' ? '/api/my/replacements/given/check' : '/api/sale/check', { code: c });
    const same = unitOf(r.code);
    if (same) {
      if (!same.keys?.includes(c)) { same.keys = [...(same.keys || []), c]; save(); }
      sayInList(`Same unit: ${same.name} (its box and product labels are one code)`);
      return true;
    }
    units.push({ code: r.code, keys: [c], name: r.product.name, months: r.months, cover: r.cover, points: r.points }); save();
    beep(true); flash(`Added: ${r.product.name}`, true); showSale();
  } catch (e) { beep(false); flash(e.message, false); }
  finally { setTimeout(() => { busy = false; }, 900); }
  return true;
}
function flash(msg, ok) {
  const m = $('#pickMsg');
  m.innerHTML = `<p class="${ok ? 'flash ok' : 'note'}" style="text-align:center">${esc(msg)}</p>`;
  clearTimeout(flash.t); flash.t = setTimeout(() => { m.innerHTML = ''; }, 3500);
}
function showGiven() {
  const box = $('#sale');
  if (!units.length) { box.innerHTML = '<p class="small muted center" style="margin:14px 0 0">Scanned pieces show here. No points are given for a replacement.<span class="hi">स्कैन की गई यूनिट यहाँ दिखेंगी · पॉइंट नहीं मिलेंगे</span></p>'; return; }
  const today = ymdIST();
  const kept = $('#wd', box)?.value || '';
  box.innerHTML = `<div class="card sale-form">
    <div class="units-head"><b>${units.length} new piece${units.length === 1 ? '' : 's'}</b><span class="muted small">given as replacement · no points</span></div>
    <ul class="units">${units.map((u) => `<li><span class="grow"${u.code ? ` data-unit="${esc(u.code)}" data-name="${esc(u.name || '')}" tabindex="0" role="button"` : ''}><b>${esc(u.name)}</b><span class="small muted">${esc(coverText(coverOf(u)))} · <span class="mono">${esc(u.code)}</span></span></span>
      <button type="button" class="x" data-rm="${esc(u.code)}" aria-label="Remove">${icon('x')}</button></li>`).join('')}</ul>
    <label class="f" for="wd">Date written on the faulty piece (if any) <span class="hi">खराब यूनिट पर लिखी तारीख</span></label>
    <input id="wd" type="date" max="${today}" value="${esc(kept)}">
    <p class="small muted">The new piece's cover runs from this date. Leave it empty to start today.</p>
    <div id="serr"></div>
    <button class="btn" id="giv">Save replacement${units.length === 1 ? '' : 's'} <span class="hi">सेव करें</span></button>
  </div>`;
  box.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { units = units.filter((u) => u.code !== b.dataset.rm); save(); showGiven(); }; });
  $('#giv', box).onclick = async () => {
    const btn = $('#giv', box); btn.disabled = true; $('#serr', box).innerHTML = '';
    try {
      const wd = $('#wd', box).value;
      const out = await api('/api/my/replacements/given', { codes: units.map((u) => u.code), writtenOn: wd || undefined });
      const from = wd || today;
      const list = units.slice(); units = []; save(); stopCam();
      const longest = Math.max(0, ...list.map((u) => coverOf(u).months || 0));
      app.querySelector('.wrap').innerHTML = `<div class="card sale-done">
        <div class="money pop" style="color:var(--accent)">✓</div><div class="muted small">${out.units} replacement${out.units === 1 ? '' : 's'} saved · no points</div>
        <ul class="facts">
          <li>${icon('check')}<span>${list.map((u) => esc(u.name)).join(', ')}</span></li>
          ${longest ? `<li>${icon('shield')}<span>Cover from <b>${dmy(from)}</b> till <b>${dmy(addMonths(from, longest))}</b></span></li>` : ''}
          <li>${icon('box')}<span>Keep the faulty piece${out.units === 1 ? '' : 's'} for %FIRM%'s pickup.</span></li>
        </ul></div>
        <a class="btn withic" href="/scan?mode=given">${icon('scan')}<span>Scan more replacements</span></a>
        <a class="btn ghost" href="/replacements">Replacements for pickup</a>`;
      window.scrollTo({ top: 0 });
    } catch (e) { $('#serr', box).innerHTML = `<p class="note">${esc(e.message)}</p>`; btn.disabled = false; }
  };
}
if (mode === 'given') showSale();
if (mode === 'sell') {
  const start = (qs.get('codes') || '').split(',').filter(Boolean);
  (async () => { for (const c of start) if (!unitOf(codeFromText(c) || c)) await addUnit(codeFromText(c) || c).then(() => { busy = false; }); showSale(); })();
  showSale();
}

// A stockist's receipt: each box once; points only when Rules give stockists a share.
const got = [];
let lastStock = '';
const boxOf = (c) => got.find((g) => g.code === c || g.keys?.includes(c));
async function receive(c) {
  if (c === lastStock) return; lastStock = c; setTimeout(() => { if (lastStock === c) lastStock = ''; }, 2500);
  if (boxOf(c)) return; // already in this list
  try {
    const r = await api('/api/stock', { codes: [c] });
    const row = r.units?.[0] || {};
    const same = row.code && boxOf(row.code);
    if (same) { (same.keys ||= []).push(c); flash(`Same box: ${same.name}`, true); return; }
    got.unshift({ code: row.code || c, keys: [c], name: row.name || c, fresh: !!r.received, points: r.total || 0 });
    beep(true); flash(r.received ? 'Received' : 'Already received', !!r.received);
  } catch (e) { beep(false); flash(e.message, false); }
  const box = $('#got'); if (!box) return;
  const n = got.filter((g) => g.fresh).length;
  box.innerHTML = got.length ? `<div class="card"><div class="row"><b class="grow">${n} received now</b>${got.some((g) => g.points) ? `<span class="chip ok">+${rupees(got.reduce((s, g) => s + g.points, 0))}</span>` : ''}</div>
    <ul class="list slim">${got.slice(0, 20).map((g) => `<li><span class="grow">${esc(g.name)}<span class="muted small"> · ${esc(g.code)}</span></span><span class="chip ${g.fresh ? 'ok' : 'ghost'}">${g.fresh ? 'In' : 'Already in'}</span></li>`).join('')}</ul></div>` : '';
}

// One code read: where it goes depends on the mode.
const open = (raw) => {
  const c = codeFromText(raw);
  if (!c) return false;
  if (listMode) { addUnit(c); return true; }
  if (mode === 'stock') { receive(c); return true; }
  stopCam();
  if (mode === 'check') location.href = `/check?code=${encodeURIComponent(c)}`;
  else if (mode === 'replace') location.href = `/check?old=${encodeURIComponent(qs.get('old') || '')}&new=${encodeURIComponent(c)}`;
  else location.href = `/q/${encodeURIComponent(c)}`;
  return true;
};
$('#go').onclick = () => { if (open($('#t').value)) $('#t').value = ''; };
$('#t').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#go').click(); });

// A photo from the gallery: read the QR in the phone, then the same path as the camera.
$('#pick').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const msg = $('#pickMsg'); msg.innerHTML = '<p class="small muted" style="text-align:center">Reading the photo… · फोटो पढ़ रहे हैं</p>';
  try {
    const txt = await qrFromFile(f);
    if (txt && open(txt)) { if (!listMode) beep(true); return; }
    msg.innerHTML = '<p class="note" style="text-align:center">No %BRAND% code found in this photo. Try a sharper photo, closer to the code.<span class="hi">फोटो में कोड नहीं मिला। पास से साफ़ फोटो लें।</span></p>';
  } catch { msg.innerHTML = '<p class="note" style="text-align:center">This photo could not be opened. Try another one.</p>'; }
};

let stream = null;
function stopCam() { stream?.getTracks().forEach((t) => t.stop()); stream = null; }
if (canScan) {
  $('#beep').onclick = () => { const on = !beepOn(); setBeep(on); $('#beep').textContent = on ? '🔔' : '🔕'; $('#beep').setAttribute('aria-pressed', String(on)); if (on) beep(true); };
  const start = async () => {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: CAMERA, audio: false });
      const v = $('#v'); if (!v) { stopCam(); return; } // the page moved on (sale done)
      v.srcObject = stream; await v.play(); $('#start').hidden = true;
      // The torch, where the phone's camera has one (Chrome on Android).
      const track = stream.getVideoTracks()[0];
      tune(track);
      if (track?.getCapabilities?.().torch) {
        const t = $('#torch'); t.hidden = false; let on = false;
        t.onclick = async () => { on = !on; try { await track.applyConstraints({ advanced: [{ torch: on }] }); t.setAttribute('aria-pressed', String(on)); t.classList.toggle('on', on); } catch { on = !on; } };
      }
      const read = await reader();
      const tried = new Map(); // label text -> when it was last sent: a label held in view is read once
      const stays = listMode || mode === 'stock'; // the list modes keep the camera on and beep in addUnit/receive
      const listed = (c) => (listMode ? unitOf(c) : mode === 'stock' ? boxOf(c) : null);
      const tick = async () => {
        if (!stream) return;
        try {
          const typing = document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
          const codes = typing ? [] : (await read(v)).map(codeFromText).filter(Boolean);
          const next = codes.find((c) => !(stays && listed(c)) && !(Date.now() - (tried.get(c) || 0) < 2500));
          if (next) {
            tried.set(next, Date.now());
            if (!stays) beep(true);
            if (open(next) && !stays) return;
          } else if (listMode && codes.length && codes.every((c) => unitOf(c))) sayInList(`${unitOf(codes[0]).name || codes[0]} is already on the list`);
        } catch { /* frame not ready */ }
        setTimeout(() => requestAnimationFrame(tick), 90);
      };
      tick();
    } catch {
      // A calm note, not a red button: the photo becomes the main way, the camera can be tried again.
      const b = $('#start'); if (!b) return;
      b.classList.add('ghost'); b.innerHTML = 'Try the camera again <span class="hi">कैमरा फिर से चालू करें</span>';
      if (!listMode) { $('#pickL').classList.remove('ghost'); b.before($('#pickL')); }
      if (!$('#camNote')) {
        $('#vf').insertAdjacentHTML('afterend', inApp()
          ? '<p class="cam-note" id="camNote" role="status">The camera is off for this app. Allow it in the app settings, or pick a photo of the code.<span class="hi">कैमरा बंद है। ऐप की सेटिंग में चालू करें, या फोटो चुनें।</span> <button type="button" class="linkbtn" id="camSet">Open app settings</button></p>'
          : '<p class="cam-note" id="camNote" role="status">The camera is off for this site. Tap the lock next to the address, allow Camera, or pick a photo of the code.<span class="hi">कैमरा बंद है। फोटो चुनें या कोड लिखें।</span></p>');
        $('#camSet')?.addEventListener('click', () => openAppSettings());
      }
    }
  };
  $('#start').onclick = start;
  if (user) start();
  let wasOn = false;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { wasOn = !!stream; stopCam(); }
    else if (wasOn && $('#v')) { wasOn = false; start(); }
  });
}
}
