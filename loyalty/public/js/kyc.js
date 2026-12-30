// Wallet > KYC & payout details (retailers and electricians). Aadhaar, PAN and
// how to be paid (UPI or bank). Photos go up one by one as they are picked;
// the form is sent last. The full Aadhaar number goes to the server once to be
// checked, and only its last 4 digits are kept.
import { $, $$, api, esc, toast, showError, icon, shrink, choices, dateText, famHead, once } from './app.js';

export const KYC_ST = {
  none: ['ghost', 'Not started', 'शुरू नहीं किया'],
  submitted: ['warn', 'Under review', 'जाँच हो रही है'],
  approved: ['ok', 'Approved', 'मंज़ूर'],
  rejected: ['bad', 'Rejected', 'नामंज़ूर'],
};
export const kycChip = (st) => { const s = KYC_ST[st] || KYC_ST.none; return `<span class="chip ${s[0]}">${s[1]}</span>`; };

const PHOTO = {
  aadhaar_front: ['Aadhaar front', 'आधार आगे'],
  aadhaar_back: ['Aadhaar back', 'आधार पीछे'],
  pan_photo: ['PAN card', 'पैन कार्ड'],
  passbook_photo: ['Passbook or cancelled cheque', 'पासबुक या कैंसल चेक'],
};

function tile(kind, name) {
  const [t, hi] = PHOTO[kind];
  return `<div class="kyc-ph${name ? ' has' : ''}" data-kind="${kind}">
    <div class="kyc-img">${name ? `<img src="/api/my/kyc-file/${esc(name)}" alt="${esc(t)}">` : icon('file')}</div>
    <div class="kyc-ph-t"><b>${t}</b><span class="hi">${hi}</span>${name ? '<span class="chip ok">Added</span>' : ''}</div>
    <div class="kyc-ph-b">
      <label class="btn ghost small">Camera<input type="file" accept="image/*" capture="environment" data-pick="${kind}" hidden></label>
      <label class="btn ghost small">Gallery<input type="file" accept="image/*" data-pick="${kind}" hidden></label>
    </div></div>`;
}

function payToPage(pane, ctx, r) {
  const k = r.kyc, backTo = ctx.back || '#wallet';
  const head = document.body.classList.contains('fam')
    ? famHead({ title: 'Where we pay you', sub: 'पैसे कहाँ भेजें', back: backTo })
    : `<a class="back" href="${esc(backTo)}">${icon('chev', 'flip')}${backTo === '/' ? 'Home' : backTo === '#account' ? 'Account' : 'Wallet'}</a><h2 style="margin:6px 0 10px">Where we pay you <span class="hi">पैसे कहाँ भेजें</span></h2>`;
  const bankSays = k.bankCheck === 'VALID' && k.nameAtBank ? `<p class="note">Name at the bank: <b>${esc(k.nameAtBank)}</b>. Not you? Change the details below.<span class="hi">बैंक में नाम यही है? नहीं तो नीचे बदलें।</span></p>`
    : k.bankCheck === 'INVALID' ? '<p class="note bad-note">The bank does not know these details. Please check them.<span class="hi">बैंक को यह जानकारी सही नहीं लगी, फिर से देखें।</span></p>' : '';
  pane.innerHTML = `${head}${bankSays}
    <div class="card"><div class="choices" id="kpref"></div>
      <div id="kupi" hidden><label class="f" for="kupiin">UPI ID <span class="hi">यूपीआई</span></label><input id="kupiin" autocapitalize="off" autocomplete="off" placeholder="name@okhdfcbank" value="${esc(k.upi || r.upi || '')}"></div>
      <div id="kbank" hidden>
        <label class="f" for="kholder">Account holder name</label><input id="kholder" maxlength="80" value="${esc(k.bankHolder || '')}">
        <label class="f" for="kacc">Account number ${k.hasAccount ? `<span class="chip ok">saved ${esc(k.account)}</span>` : ''}</label><input id="kacc" inputmode="numeric" autocomplete="off" maxlength="18" placeholder="${k.hasAccount ? 'Saved. Type again only to change' : ''}">
        <label class="f" for="kacc2">Account number again</label><input id="kacc2" inputmode="numeric" autocomplete="off" maxlength="18">
        <label class="f" for="kifsc">IFSC</label><input id="kifsc" maxlength="11" autocapitalize="characters" autocomplete="off" placeholder="SBIN0001234" value="${esc(k.ifsc || '')}">
        <label class="f" for="kbname">Bank name (optional)</label><input id="kbname" maxlength="60" value="${esc(k.bankName || '')}"></div>
      <details class="fold inner"${r.hasPan ? '' : ' id="kpanbox"'}><summary>PAN ${r.hasPan ? '<span class="chip ok">saved</span>' : '(only if your rewards pass ₹20,000 in a year)'}</summary><input id="kpan" maxlength="10" autocapitalize="characters" autocomplete="off" aria-label="PAN" placeholder="ABCDE1234F" value="${esc(k.pan || '')}"></details>
      <div id="kerr"></div>
      <button class="btn" id="ksend" style="margin-top:12px">Save <span class="hi">सेव करें</span></button>
      <p class="small muted" style="margin:10px 0 0">We use this only to pay you. <a href="/terms">How payouts work</a> · <a href="/privacy">What we keep</a></p></div>`;
  const pref = choices($('#kpref'), ['UPI', 'Bank account'], { value: k.pref === 'bank' ? 'Bank account' : 'UPI' });
  const show = () => { const v = pref.get(); $('#kupi').hidden = v !== 'UPI'; $('#kbank').hidden = v !== 'Bank account'; };
  $('#kpref').addEventListener('click', () => setTimeout(show, 0)); show();
  const send = $('#ksend');
  send.onclick = once(send, async () => {
    const bank = pref.get() === 'Bank account';
    const body = bank ? { pref: 'bank', bankHolder: $('#kholder').value, bankName: $('#kbname').value, accountNo: $('#kacc').value, accountNo2: $('#kacc2').value, ifsc: $('#kifsc').value.trim() } : { pref: 'upi', upi: $('#kupiin').value.trim() };
    if (bank && !body.accountNo.trim()) { delete body.accountNo; delete body.accountNo2; }
    if ($('#kpan').value.trim()) body.pan = $('#kpan').value.trim();
    try {
      $('#kerr').innerHTML = '';
      const out = await api('/api/my/payto', body);
      toast(out.bank?.ok ? `Saved. Name at the bank: ${out.bank.name}` : out.bank ? 'Saved, but the bank does not know these details' : 'Saved · सेव हो गया', 4500);
      await ctx.refresh?.(); await kycPage(pane, ctx); window.scrollTo(0, 0);
    } catch (err) { showError($('#kerr'), err); }
  });
}

export async function kycPage(pane, ctx = {}) {
  const r = await api('/api/my/kyc');
  if (!r.needed) return payToPage(pane, ctx, r);
  let k = r.kyc;
  const st = KYC_ST[k.status] || KYC_ST.none;
  const backTo = ctx.back || '#wallet';
  const head = document.body.classList.contains('fam')
    ? famHead({ title: 'KYC and payout', sub: 'केवाईसी और भुगतान की जानकारी', back: backTo })
    : `<a class="back" href="${esc(backTo)}">${icon('chev', 'flip')}${backTo === '/' ? 'Home' : backTo === '#account' ? 'Account' : 'Wallet'}</a><h2 style="margin:6px 0 2px">KYC &amp; payout details</h2>
    <p class="muted small" style="margin:0 0 10px">केवाईसी और भुगतान की जानकारी</p>`;
  pane.innerHTML = `${head}
    <div class="card flat kyc-status"><div class="row"><div class="grow"><b>KYC</b><span class="hi">${st[2]}</span></div>${kycChip(k.status)}</div>
      ${k.status === 'rejected' && k.reason ? `<p class="note bad-note"><b>Why:</b> ${esc(k.reason)}<span class="hi">ठीक करके फिर से भेजें</span></p>` : ''}
      ${k.status === 'submitted' ? `<p class="small muted" style="margin:8px 0 0">Sent${k.submittedAt ? ` on ${dateText(k.submittedAt)}` : ''}. %FIRM% checks it within 2 working days.</p>` : ''}
      ${k.status === 'approved' ? '<p class="small muted" style="margin:8px 0 0">You can cash out. Changing your bank or UPI sends it for checking again.</p>' : ''}
      ${k.status === 'none' ? '<p class="small muted" style="margin:8px 0 0">Needed once, to cash out your points. It takes 3 minutes.</p>' : ''}</div>

    <div class="card"><h3>Aadhaar <span class="hi">आधार</span></h3>
      <label class="f" for="kaad">Aadhaar number ${k.aadhaarLast4 ? `<span class="chip ok">saved ${esc(k.aadhaar)}</span>` : ''}</label>
      <input id="kaad" inputmode="numeric" autocomplete="off" maxlength="14" placeholder="${k.aadhaarLast4 ? 'Saved. Type again only to change' : '1234 5678 9012'}" aria-describedby="kaadh"><p class="f-hint" id="kaadh" aria-live="polite"></p>
      <p class="small muted kyc-tip">${icon('shield')}<span>Tip: you can upload the <b>masked Aadhaar</b> from the UIDAI site (myaadhaar.uidai.gov.in). We keep only the last 4 digits of the number.<span class="hi">UIDAI साइट से मास्क्ड आधार डाउनलोड कर सकते हैं</span></span></p>
      <div class="kyc-grid">${tile('aadhaar_front', k.files.aadhaar_front)}${tile('aadhaar_back', k.files.aadhaar_back)}</div></div>

    <div class="card"><h3>PAN <span class="hi">पैन</span></h3>
      <div class="grid2"><div><label class="f" for="kpan">PAN</label><input id="kpan" maxlength="10" autocapitalize="characters" autocomplete="off" placeholder="ABCDE1234F" value="${esc(k.pan || '')}" aria-describedby="kpanh"><p class="f-hint" id="kpanh" aria-live="polite"></p></div>
      <div><label class="f" for="kpname">Name as on PAN</label><input id="kpname" maxlength="80" value="${esc(k.panName || ctx.user?.name || '')}"></div></div>
      <p class="small muted" style="margin:6px 0 10px">Needed for TDS (section 194R) on rewards. <span class="hi">TDS के लिए ज़रूरी</span></p>
      <div class="kyc-grid one">${tile('pan_photo', k.files.pan_photo)}</div></div>

    <div class="card"><h3>How should we pay you? <span class="hi">पैसे कैसे लें?</span></h3>
      <div class="choices" id="kpref"></div>
      <div id="kupi" hidden><label class="f" for="kupiin">UPI ID <span class="hi">यूपीआई</span></label><input id="kupiin" autocapitalize="off" autocomplete="off" placeholder="name@okhdfcbank" value="${esc(k.upi || '')}" aria-describedby="kupih"><p class="f-hint" id="kupih" aria-live="polite"></p></div>
      <div id="kbank" hidden>
        <label class="f" for="kholder">Account holder name</label><input id="kholder" maxlength="80" value="${esc(k.bankHolder || '')}">
        <label class="f" for="kbname">Bank name</label><input id="kbname" maxlength="60" placeholder="State Bank of India" value="${esc(k.bankName || '')}">
        <label class="f" for="kacc">Account number ${k.hasAccount ? `<span class="chip ok">saved ${esc(k.account)}</span>` : ''}</label><input id="kacc" inputmode="numeric" autocomplete="off" maxlength="18" placeholder="${k.hasAccount ? 'Saved. Type again only to change' : ''}">
        <label class="f" for="kacc2">Account number again</label><input id="kacc2" inputmode="numeric" autocomplete="off" maxlength="18" aria-describedby="kacch"><p class="f-hint" id="kacch" aria-live="polite"></p>
        <label class="f" for="kifsc">IFSC</label><input id="kifsc" maxlength="11" autocapitalize="characters" autocomplete="off" placeholder="SBIN0001234" value="${esc(k.ifsc || '')}" aria-describedby="kifsch"><p class="f-hint" id="kifsch" aria-live="polite"></p>
        <div class="kyc-grid one" style="margin-top:10px">${tile('passbook_photo', k.files.passbook_photo)}</div>
      </div></div>

    <div class="card"><label class="check kyc-consent"><input type="checkbox" id="kcon" ${k.consentAt ? 'checked' : ''}> <span>${esc(r.consent.text)}<span class="hi">${esc(r.consent.hi)}</span></span></label>
      <div id="kerr"></div>
      <button class="btn" id="ksend">${k.status === 'approved' ? 'Save changes' : k.status === 'rejected' ? 'Send again' : 'Send for checking'} <span class="hi">${k.status === 'rejected' ? 'फिर से भेजें' : 'जाँच के लिए भेजें'}</span></button></div>`;

  const pref = choices($('#kpref'), ['UPI', 'Bank account'], { value: k.pref === 'bank' ? 'Bank account' : k.pref === 'upi' ? 'UPI' : undefined });
  const showPref = () => { const v = pref.get(); $('#kupi').hidden = v !== 'UPI'; $('#kbank').hidden = v !== 'Bank account'; };
  $('#kpref').addEventListener('click', () => setTimeout(showPref, 0)); showPref();

  pane.onchange = async (e) => {
    const inp = e.target.closest('[data-pick]'); if (!inp || !inp.files?.[0]) return;
    const kind = inp.dataset.pick, box = inp.closest('.kyc-ph');
    box.classList.add('busy');
    try {
      const out = await api(`/api/my/kyc/photo?kind=${encodeURIComponent(kind)}`, undefined, { raw: await shrink(inp.files[0]) });
      k = out.kyc;
      box.outerHTML = tile(kind, out.name);
      toast('Photo added');
    } catch (err) { box.classList.remove('busy'); toast(err.message, 4000); }
  };
  // Each check: '' when fine or empty, else the plain words. Shown on leaving the field,
  // and cleared as soon as the typing makes it right.
  const CHECKS = {
    kaad: [(v) => { const d = v.replace(/\D/g, ''); return !d || d.length === 12 ? '' : 'An Aadhaar number has 12 digits. आधार नंबर 12 अंकों का होता है।'; }, 'kaadh'],
    kpan: [(v) => (!v || /^[A-Z]{5}\d{4}[A-Z]$/i.test(v) ? '' : 'A PAN looks like ABCDE1234F. PAN ऐसा होता है: ABCDE1234F'), 'kpanh'],
    kupiin: [(v) => (!v || /^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/.test(v) ? '' : 'A UPI ID looks like name@bank. UPI ID ऐसा होता है: name@bank'), 'kupih'],
    kacc2: [(v) => (!v || v.replace(/\s/g, '') === $('#kacc').value.replace(/\s/g, '') ? '' : 'The two account numbers do not match. दोनों खाता नंबर एक जैसे नहीं हैं।'), 'kacch'],
    kifsc: [(v) => (!v || /^[A-Z]{4}0[A-Z0-9]{6}$/i.test(v) ? '' : 'An IFSC looks like SBIN0001234 (11 letters and digits). IFSC ऐसा होता है: SBIN0001234'), 'kifsch'],
  };
  const check = (id) => {
    const [fn, hint] = CHECKS[id]; const el = $('#' + id); const msg = fn(el.value.trim());
    el.setAttribute('aria-invalid', String(!!msg)); $('#' + hint).textContent = msg; $('#' + hint).className = `f-hint${msg ? ' bad' : ''}`;
    return !msg;
  };
  for (const id of Object.keys(CHECKS)) {
    const el = $('#' + id);
    el.addEventListener('blur', () => check(id));
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') check(id); });
  }
  $('#kpan').addEventListener('input', (e) => { const u = e.target.value.toUpperCase(); if (u !== e.target.value) e.target.value = u; });
  $('#kifsc').addEventListener('input', (e) => { const u = e.target.value.toUpperCase(); if (u !== e.target.value) e.target.value = u; });

  const send = $('#ksend');
  send.onclick = once(send, async () => {
    const v = pref.get();
    const shown = Object.keys(CHECKS).filter((id) => !$('#' + id).closest('[hidden]'));
    const bad = shown.filter((id) => !check(id));
    if (bad.length) { $('#' + bad[0]).focus(); return; }
    const body = { aadhaar: $('#kaad').value, pan: $('#kpan').value.trim(), panName: $('#kpname').value.trim(), pref: v === 'UPI' ? 'upi' : v === 'Bank account' ? 'bank' : '', consent: $('#kcon').checked };
    if (body.pref === 'upi') body.upi = $('#kupiin').value.trim();
    if (body.pref === 'bank') Object.assign(body, { bankHolder: $('#kholder').value, bankName: $('#kbname').value, accountNo: $('#kacc').value, accountNo2: $('#kacc2').value, ifsc: $('#kifsc').value.trim() });
    try {
      const out = await api('/api/my/kyc', body);
      toast(out.kyc.status === 'approved' ? 'Saved' : 'Sent. %FIRM% will check it.', 3500);
      await ctx.refresh?.();
      await kycPage(pane, ctx);
      window.scrollTo(0, 0);
    } catch (err) { showError($('#kerr'), err); }
  });
  void $$;
}
