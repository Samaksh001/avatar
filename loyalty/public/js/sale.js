import { $, api, esc, rupees, icon, showError, geoNow, once } from './app.js';

export const ymdIST = (ms = Date.now()) => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
export const dmy = (ymd) => (ymd ? ymd.split('-').reverse().join('-') : '');
export function addMonths(dateStr, months) {
  const d = new Date(dateStr + 'T00:00:00Z');
  const day = d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth() + months);
  if (d.getUTCDate() < day) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
export const mask = (p) => (/^\d{10}$/.test(p || '') ? `${p.slice(0, 2)}•••••${p.slice(-3)}` : '');
const digits = (v) => String(v || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '').slice(0, 10);
const okMobile = (p) => /^[6-9]\d{9}$/.test(p);

export const span = (m) => (m % 12 ? `${m} months` : m === 12 ? '1 year' : `${m / 12} years`);
// A unit's cover: { guarantee, warranty, months, kind } (older lists only had months = warranty).
export const coverOf = (u) => u?.cover || { guarantee: 0, warranty: u?.months || 0, months: u?.months || 0, kind: u?.months ? 'warranty' : 'none' };
export function coverText(c) {
  if (!c || !c.months) return 'Points only, no guarantee';
  if (c.guarantee && c.warranty) return `${span(c.guarantee)} guarantee + ${span(c.warranty)} warranty`;
  return c.guarantee ? `${span(c.guarantee)} guarantee · piece to piece` : `${span(c.warranty)} warranty (repair)`;
}
// A recorded sale's cover word: 'guarantee', 'warranty' or 'guarantee / warranty' (both).
export const saleWord = (w) => (w?.kind === 'guarantee' ? 'guarantee' : w?.kind === 'both' ? 'guarantee / warranty' : 'warranty');
export const saleCover = (w) => ({ guarantee: w?.guarantee?.months || 0, warranty: w?.warranty?.months || 0, months: w?.months || 0 });
export const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
// "Guarantee" when every covered unit is a guarantee, "Warranty" when every one is a warranty.
export function coverWord(list) {
  const kinds = new Set(list.filter((c) => c && c.months).map((c) => (c.guarantee >= c.warranty ? 'g' : 'w')));
  return kinds.size === 1 ? (kinds.has('g') ? ['Guarantee', 'गारंटी'] : ['Warranty', 'वारंटी']) : ['Guarantee / warranty', 'गारंटी / वारंटी'];
}

export function smsNote(sms) {
  if (!sms) return 'No guarantee or warranty on these products, so no SMS';
  if (sms.status === 'failed') return `The SMS could not be sent to ${sms.to}. Tell the customer the end date.`;
  if (sms.status === 'dev') return `Demo: no SMS goes to ${sms.to}`;
  if (sms.status === 'sent' || sms.status === 'delivered') return `SMS with the end date sent to ${sms.to}`;
  return `SMS with the end date is on its way to ${sms.to}`;
}

// The beep when a code is read (on by default; the switch is remembered on this phone).
export const beepOn = () => { try { return localStorage.getItem('loy.beep') !== '0'; } catch { return true; } };
export const setBeep = (on) => { try { localStorage.setItem('loy.beep', on ? '1' : '0'); } catch { /* private mode */ } };
let ac;
export function beep(ok = true) {
  navigator.vibrate?.(ok ? 60 : [40, 60, 40]);
  if (!beepOn()) return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.value = ok ? 1320 : 330; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, ac.currentTime); g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + (ok ? 0.14 : 0.3));
    o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + 0.32);
  } catch { /* no audio */ }
}

/**
 * el: where the form goes. units: [{ code, name, months, cover, points }].
 * opts: { backdateDays, onDone(result), addMore: href or null, onRemove(code) }
 */
export function saleForm(el, units, { backdateDays = 30, onDone, addMore = null, onRemove = null } = {}) {
  const today = ymdIST();
  const earliest = ymdIST(Date.now() - backdateDays * 86400e3);
  const total = units.reduce((n, u) => n + (u.points || 0), 0);
  const multi = !!onRemove;
  const covers = units.map(coverOf);
  const needPhone = covers.some((c) => c.months > 0);
  const word = coverWord(covers);
  const kept = Object.fromEntries(['ph', 'ph2', 'nm', 'sd', 'rm'].map((id) => [id, $(`#${id}`, el)?.value || '']));
  el.innerHTML = `<div class="card sale-form">
    ${multi ? `<div class="units-head"><b>${units.length} unit${units.length === 1 ? '' : 's'}</b><span class="muted small">for one customer · एक ग्राहक</span></div>
      <ul class="units">${units.map((u) => `<li><span class="grow"${u.code ? ` data-unit="${esc(u.code)}" data-name="${esc(u.name || '')}" tabindex="0" role="button"` : ''}><b>${esc(u.name)}</b><span class="small muted">${esc(coverText(coverOf(u)))} · <span class="mono">${esc(u.code)}</span></span></span>
        ${u.points ? `<span class="pts">+${rupees(u.points)}</span>` : ''}<button type="button" class="x" data-rm="${esc(u.code)}" aria-label="Remove">${icon('x')}</button></li>`).join('')}</ul>` : ''}
    <div id="phbox"${needPhone ? '' : ' hidden'}>
    <label class="f" for="ph">Customer's mobile number <span class="hi">ग्राहक का मोबाइल नंबर</span></label>
    <input id="ph" class="big-num" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="98765 43210" enterkeyhint="next">
    <label class="f" for="ph2">Type it again <span class="hi">फिर से लिखें</span> <span id="match" class="match"></span></label>
    <input id="ph2" class="big-num" inputmode="numeric" autocomplete="off" maxlength="14" enterkeyhint="next">
    <label class="f" for="nm">Customer's name (optional) <span class="hi">नाम</span></label><input id="nm" autocomplete="off" maxlength="60">
    </div>
    ${needPhone ? '' : '<p class="note nophone">No customer number needed: these products earn points only, with no guarantee or warranty.<span class="hi">ग्राहक का नंबर नहीं चाहिए</span></p>'}
    <div class="grid2 dates"><div><label class="f" for="sd">Date of sale <span class="hi">बिक्री की तारीख</span></label><input id="sd" type="date" value="${today}" min="${earliest}" max="${today}"></div>
      ${needPhone ? `<div><span class="f">${word[0]} till <span class="hi">${word[1]}</span></span><div class="till" id="till"></div></div>` : ''}</div>
    <details class="fold inner"><summary>Remarks (optional)</summary><input id="rm" maxlength="200" placeholder="Bill no., anything to remember"></details>
    <div id="serr"></div>
    <button class="btn" id="sell" disabled>${total ? `Register sale · get +${rupees(total)}` : 'Register sale'} <span class="hi">बिक्री दर्ज करें</span></button>
    <p class="small muted center" id="hint"${needPhone ? '' : ' hidden'}>Type the customer's number: it keeps the ${word[0].toLowerCase()}.<span class="hi">ग्राहक का नंबर लिखें</span></p>
    ${addMore ? `<a class="linkbtn withic center" href="${addMore}">${icon('plus')}<span>More units for this customer <span class="hi">और यूनिट जोड़ें</span></span></a>` : ''}
  </div>`;
  const months = covers.map((c) => c.months || 0);
  const maxM = Math.max(0, ...months);
  const till = () => {
    if (!$('#till', el)) return;
    const d = $('#sd', el).value || today;
    $('#till', el).innerHTML = maxM ? `<b>${dmy(addMonths(d, maxM))}</b><span class="small muted">${units.length > 1 && new Set(months).size > 1 ? 'longest of the units' : span(maxM)}</span>` : '<b>—</b><span class="small muted">Points only</span>';
  };
  // Ready: the number typed twice when a unit has cover; with no cover, as soon as a unit is on.
  const check = () => {
    if (!needPhone) { $('#sell', el).disabled = !units.length; return units.length ? '' : null; }
    const a = digits($('#ph', el).value), b = digits($('#ph2', el).value);
    const m = $('#match', el);
    m.className = 'match' + (b.length === 10 ? (a === b ? ' ok' : ' bad') : '');
    m.textContent = b.length === 10 ? (a === b ? '✓ same' : 'not the same') : '';
    const ready = okMobile(a) && a === b && units.length > 0;
    $('#sell', el).disabled = !ready;
    $('#hint', el).hidden = ready;
    return ready ? a : null;
  };
  for (const [id, v] of Object.entries(kept)) if (v && (id !== 'sd' || (v >= earliest && v <= today))) $(`#${id}`, el).value = v;
  if (kept.rm) $('#rm', el).closest('details').open = true;
  for (const id of ['ph', 'ph2']) $(`#${id}`, el).addEventListener('input', check);
  $('#ph', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#ph2', el).focus(); });
  $('#sd', el).addEventListener('input', till);
  el.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => onRemove(b.dataset.rm)));
  till(); check();
  const btn = $('#sell', el);
  btn.onclick = once(btn, async () => {
    const phone = check(); if (phone == null) return;
    btn.disabled = true;
    try {
      const geo = await geoNow(4000).catch(() => null);
      const out = await api('/api/sale', { codes: units.map((u) => u.code), phone, ...(needPhone ? { phone2: digits($('#ph2', el).value) } : {}), name: $('#nm', el).value, saleDate: $('#sd', el).value || today, remarks: $('#rm', el).value, ...(geo || {}) });
      onDone?.(out);
    } catch (e) { showError($('#serr', el), e); btn.disabled = false; }
  });
}

// After the sale: points added, what happened to the warranty SMS, one main button.
export function saleDone(el, out, { again = '/scan?mode=sell' } = {}) {
  const ends = out.units.filter((u) => u.months).map((u) => u.endsOn).sort().pop();
  const w = coverWord(out.units.map(coverOf));
  const bonus = out.units.reduce((n, u) => n + (u.bonus || 0), 0);
  const boosts = [...new Set(out.units.flatMap((u) => (u.boosts || []).map((b) => b?.name || b)))];
  const smsLine = esc(smsNote(out.sms));
  el.innerHTML = `<div class="card sale-done">
      ${out.total ? `<div class="money pop amt-big plus">+${rupees(out.total)}</div><div class="muted small">${out.held ? 'Added, on hold for a check' : 'Added to your wallet'} · वॉलेट में जुड़ा</div>${bonus ? `<div class="boost-got">${icon('bolt')}<span>Includes +${rupees(bonus)} bonus${boosts.length ? `: ${esc(boosts.join(', '))}` : ''}</span></div>` : ''}` : `<div class="money pop amt-big">✓</div><div class="muted small">${out.repeat ? 'This sale was already recorded' : 'Sale recorded'}</div>`}
      <ul class="facts">
        <li>${icon('check')}<span>${out.units.length} unit${out.units.length === 1 ? '' : 's'} sold${out.phone ? ` to <b>${esc(out.phone)}</b>` : ''}</span></li>
        ${ends ? `<li>${icon('shield')}<span>${w[0]} from <b>${dmy(out.saleDate)}</b> till <b>${dmy(ends)}</b></span></li>` : ''}
        ${out.phone || out.sms ? `<li>${icon('chat')}<span>${smsLine}</span></li>` : ''}
      </ul></div>
    <a class="btn withic" href="${again}">${icon('scan')}<span>Next sale <span class="hi">अगली बिक्री</span></span></a>
    <a class="btn ghost" href="/sales">My sales <span class="hi">मेरी बिक्री</span></a>`;
}
