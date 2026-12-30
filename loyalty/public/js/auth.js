import { $, api, esc, me, tr, icon, once } from './app.js';

const T = {
  en: { phoneLabel: 'Your mobile number', phoneHelp: 'We send a 6-digit code by SMS. No password.', send: 'Get code by SMS', codeLabel: 'Type the 6-digit code',
    sentTo: 'Sent by SMS to', change: 'Change number', again: 'Send the code again in', resend: 'Send the code again', signIn: 'Sign in', wait: 'Try again in',
    queued: 'The SMS is on its way. It can take up to a minute.', call: 'Call %FIRM%', dev: 'Demo: no SMS is sent. Your code is',
    badPhone: 'Type your 10-digit mobile number.', short: 'Type all 6 digits of the code.' },
  hi: { phoneLabel: 'आपका मोबाइल नंबर', phoneHelp: 'हम SMS से 6 अंकों का कोड भेजेंगे। पासवर्ड नहीं चाहिए।', send: 'SMS से कोड पाएँ', codeLabel: '6 अंकों का कोड डालें',
    sentTo: 'SMS भेजा गया', change: 'नंबर बदलें', again: 'कोड फिर से भेजें', resend: 'कोड फिर से भेजें', signIn: 'साइन इन करें', wait: 'फिर कोशिश करें',
    queued: 'SMS आ रहा है। एक मिनट तक लग सकता है।', call: '%FIRM% को फ़ोन करें', dev: 'टेस्ट: SMS नहीं जाता। आपका कोड है',
    badPhone: '10 अंकों का मोबाइल नंबर लिखें।', short: 'कोड के सभी 6 अंक लिखें।' },
};
const digits = (s) => String(s || '').replace(/\D/g, '');
const tenDigits = (s) => { let d = digits(s); if (d.length > 10 && d.startsWith('91')) d = d.slice(2); if (d.length > 10 && d.startsWith('0')) d = d.slice(1); return d.slice(0, 10); };
export const prettyPhone = (p) => String(p).replace(/^(\d{5})(\d{1,5})$/, '$1 $2');
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/**
 * mountOtp(el, { role, join, onDone, onNoAccount })
 *  role: 'electrician' | 'retailer' | … to make that account if there is none; null signs in only.
 *  join(): the new account's details (name, town, pin, consent …).
 *  onNoAccount(phone, otp): no account on this number (sign-in only). The code is not used up yet,
 *    so the join form can use it.
 */
export function mountOtp(el, { role = null, join = () => ({}), onDone, onNoAccount } = {}) {
  const t = tr(T);
  let phone = '', tick = 0;
  const stop = () => clearInterval(tick);
  const callBtn = async () => { const ph = (await me().catch(() => ({})))?.rules?.officePhone; return ph ? `<a class="f-btn line f-callbtn" href="tel:+91${esc(ph)}">${icon('f-call')}${t.call}</a>` : ''; };
  const fail = async (box, e) => { box.innerHTML = `<div class="f-err" role="alert">${esc(e?.message || e)}</div>${e?.status === 503 ? await callBtn() : ''}`; };
  // A countdown on an element; when it ends, run done().
  const countdown = (secs, paint, done) => {
    stop(); let left = Math.max(1, Math.round(Number(secs) || 30)); paint(left);
    tick = setInterval(() => { left -= 1; if (left <= 0) { stop(); done(); } else paint(left); }, 1000);
  };

  const step1 = () => {
    stop();
    el.innerHTML = `<label class="f-lbl" for="ph">${t.phoneLabel}</label>
      <div class="f-phone"><span>+91</span><input id="ph" type="tel" inputmode="numeric" autocomplete="tel-national" maxlength="11" placeholder="98765 43210" value="${esc(prettyPhone(phone))}" aria-describedby="phh"></div>
      <p class="f-help" id="phh">${t.phoneHelp}</p>
      <div id="e1" aria-live="polite"></div>
      <button class="f-btn" id="send" type="button">${t.send}</button>`;
    const ph = $('#ph', el), btn = $('#send', el);
    ph.addEventListener('input', () => { const d = tenDigits(ph.value); const v = prettyPhone(d); if (v !== ph.value) ph.value = v; });
    ph.addEventListener('keydown', (e) => { if (e.key === 'Enter') btn.click(); });
    setTimeout(() => ph.focus(), 50);
    btn.onclick = once(btn, async () => {
      phone = tenDigits(ph.value);
      if (!/^[6-9]\d{9}$/.test(phone)) return fail($('#e1', el), new Error(t.badPhone));
      $('#e1', el).innerHTML = '';
      try { const r = await api('/api/otp', { phone }); step2({ devOtp: r.devOtp, wait: r.retryInSec || 60, note: r.devOtp ? '' : t.queued }); }
      catch (e) {
        if (e.status === 429 && e.data?.haveCode) return step2({ wait: e.data.retryInSec, note: e.message, warn: true });
        await fail($('#e1', el), e);
        if (e.status === 429 && e.data?.retryInSec) {
          btn.disabled = true;
          countdown(e.data.retryInSec, (s) => { btn.textContent = `${t.wait} ${mmss(s)}`; }, () => { btn.disabled = false; btn.textContent = t.send; });
        }
      }
    });
  };

  const step2 = ({ devOtp, wait, note, warn }) => {
    el.innerHTML = `<p class="f-lbl" id="otpl">${t.codeLabel}</p>
      <p class="f-help">${t.sentTo} <b class="f-num">+91 ${esc(prettyPhone(phone))}</b> · <button type="button" class="f-link" id="back">${t.change}</button></p>
      ${devOtp ? `<div class="f-dev">${t.dev} <b>${esc(devOtp)}</b></div>` : ''}
      <div class="f-otp"><input id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]*" aria-labelledby="otpl">
        <div class="f-otp-boxes" aria-hidden="true">${'<span></span>'.repeat(6)}</div></div>
      <p class="f-otp-note ${warn ? 'warn' : ''}" id="note" aria-live="polite">${esc(note || '')}</p>
      <div id="e2" aria-live="polite"></div>
      <button class="f-btn" id="go" type="button">${t.signIn}</button>
      <p class="f-again" id="again" aria-live="polite"></p>`;
    $('#back', el).onclick = () => step1();
    const otp = $('#otp', el), boxes = [...el.querySelectorAll('.f-otp-boxes span')], go = $('#go', el);
    const paint = () => {
      const v = digits(otp.value).slice(0, 6); if (v !== otp.value) otp.value = v;
      boxes.forEach((b, i) => { b.textContent = v[i] || ''; b.classList.toggle('on', document.activeElement === otp && i === Math.min(v.length, 5)); b.classList.toggle('full', !!v[i]); });
    };
    otp.addEventListener('input', () => { paint(); $('#e2', el).innerHTML = ''; if (otp.value.length === 6) go.click(); });
    otp.addEventListener('focus', paint); otp.addEventListener('blur', paint);
    setTimeout(() => otp.focus(), 50);
    const again = $('#again', el);
    const timer = (secs) => countdown(secs, (s) => { again.textContent = `${t.again} ${mmss(s)}`; }, () => {
      again.innerHTML = `<button type="button" class="f-link" id="resend">${t.resend}</button>`;
      const rb = $('#resend', el);
      rb.onclick = once(rb, async () => {
        try { const r = await api('/api/otp', { phone }); $('#note', el).className = 'f-otp-note'; $('#note', el).textContent = r.devOtp ? '' : t.queued; timer(r.retryInSec || 60); if (r.devOtp && $('.f-dev b', el)) $('.f-dev b', el).textContent = r.devOtp; }
        catch (e) {
          if (e.status === 429 && e.data?.retryInSec) { $('#note', el).className = 'f-otp-note warn'; $('#note', el).textContent = e.message; timer(e.data.retryInSec); }
          else await fail($('#e2', el), e);
        }
      });
    });
    timer(wait);
    go.onclick = once(go, async () => {
      const code = digits(otp.value);
      if (code.length !== 6) return fail($('#e2', el), new Error(t.short));
      try {
        const r = await api('/api/login', { phone, otp: code, role, join: role ? join() : undefined });
        stop(); onDone?.(r.user, r);
      } catch (e) {
        if (e.status === 404 && !role && onNoAccount) { stop(); return onNoAccount(phone, code); }
        await fail($('#e2', el), e);
        if (/code/i.test(e.message)) { otp.value = ''; paint(); otp.focus(); }
      }
    });
  };
  step1();
  return { stop };
}
