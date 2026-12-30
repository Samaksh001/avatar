import { $, session, bar, api, esc, icon, showError, SHOP_APP } from './app.js';
import { dmy, beep, smsNote, saleWord, saleCover, coverText, cap } from './sale.js';

const { user } = await session();
bar(user);
const app = $('#app');
const qs = new URLSearchParams(location.search);
const okUser = user && ((['retailer', 'partner'].includes(user.role) && user.status === 'approved') || ['admin', 'godown'].includes(user.role));
// Guarantee (piece to piece) or warranty (repair): the words follow the sale's cover.
const STATUS = { active: ['ok', (k) => `In ${k}`], expiring: ['warn', () => 'Ends soon'], expired: ['bad', () => 'Expired'], claimed: ['ghost', () => 'Claimed'], none: ['ghost', () => 'Points only'] };
const chip = (w) => { const [c, t] = STATUS[w.status] || ['ghost', () => w.status]; return `<span class="chip ${c}">${t(w.kind === 'guarantee' ? 'guarantee' : 'warranty')}</span>`; };

if (!okUser) {
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Warranty check</h1><p>For %BRAND% shops. Sign in with your shop's number.</p></div>
    <a class="btn" href="/login?next=${encodeURIComponent(location.pathname + location.search)}">Sign in</a>
    <p class="small muted center" style="margin-top:14px">Bought a product? Scan its code with your phone camera to see the warranty.</p></div>`;
} else if (qs.get('old') && qs.get('new')) confirmReplace(qs.get('old'), qs.get('new'));
else if (qs.get('old') && qs.get('other')) otherBrand(qs.get('old'));
else if (qs.get('code')) byCode(qs.get('code'));
else start();

function start() {
  const mobileFirst = location.hash === '#mobile';
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Warranty check</h1><p>A customer brought a product back?<span class="hi">वारंटी जाँच</span></p></div>
    <div class="seg wide" role="tablist"><button type="button" data-t="scan" class="${mobileFirst ? '' : 'on'}">${icon('scan')}Scan product</button><button type="button" data-t="mobile" class="${mobileFirst ? 'on' : ''}">${icon('phone')}Customer mobile</button></div>
    <div id="pane"></div><div id="out"></div></div>`;
  const show = (t) => {
    app.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
    const pane = $('#pane');
    if (t === 'scan') {
      pane.innerHTML = `<a class="btn withic big" href="/scan?mode=check">${icon('scan')}<span>Scan the product <span class="hi">प्रोडक्ट स्कैन करें</span></span></a>
        <details class="fold"><summary>Type the code instead</summary><input id="code" class="mono" aria-label="%BRAND% code" autocapitalize="off" autocorrect="off" spellcheck="false" autocomplete="off" maxlength="40" placeholder="7Q2K 9RTM X" style="font-size:20px;text-align:center"><button class="btn ghost" id="cgo" style="margin-top:10px">Check</button></details>`;
      $('#cgo').onclick = () => { const c = $('#code').value.trim(); if (c) location.href = `/check?code=${encodeURIComponent(c)}`; };
    } else {
      pane.innerHTML = `<label class="f" for="mob">Customer's mobile number <span class="hi">ग्राहक का मोबाइल</span></label>
        <input id="mob" class="big-num" inputmode="numeric" maxlength="14" placeholder="98765 43210" autocomplete="off" enterkeyhint="search">
        <button class="btn" id="mgo" disabled>Find products <span class="hi">खोजें</span></button>`;
      const inp = $('#mob'), go = $('#mgo');
      const digits = () => inp.value.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
      inp.oninput = () => { go.disabled = !/^[6-9]\d{9}$/.test(digits()); };
      inp.onkeydown = (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); };
      go.onclick = async () => {
        go.disabled = true;
        try { const r = await api(`/api/warranty-check?phone=${digits()}`); $('#out').innerHTML = list(r.items, 'No sale recorded on this number.'); }
        catch (e) { showError($('#out'), e); }
        go.disabled = false;
      };
      inp.focus();
    }
  };
  app.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => show(b.dataset.t)));
  show(mobileFirst ? 'mobile' : 'scan');
}

// Repair: the complaint form of the shop app, with this unit filled in. No customer details go along.
const serviceLink = (w) => `${SHOP_APP}/help?${new URLSearchParams({ kind: 'warranty', product: w.product?.name || '%BRAND% product', unit: w.code, sold: w.soldOn || '', till: (w.warranty || w.guarantee)?.endsOn || w.endsOn || '' })}`;
// What the shop does with a unit in cover: a guarantee = a new piece, a warranty = repair.
function nextStep(w) {
  if (!w.inWarranty || w.replacedBy) return '';
  const swap = `/scan?mode=replace&old=${encodeURIComponent(w.code)}`;
  if (w.guarantee ? w.guarantee.on : w.kind !== 'warranty') return `<a class="btn withic" href="${swap}">${icon('swap')}<span>Replace with a new ${esc(w.product?.name || 'unit')} <span class="hi">नया यूनिट दें</span></span></a>
    <a class="btn ghost withic" href="/check?old=${encodeURIComponent(w.code)}&other=1" style="margin-top:8px">${icon('box')}<span>I gave another brand (%FIRM% was out of stock) <span class="hi">दूसरी कंपनी का दिया</span></span></a>`;
  return `<p class="small" style="margin:10px 0 8px">This product is <b>repaired</b> under warranty, not exchanged. The same piece comes back and its warranty runs on till ${dmy(w.endsOn)}.<span class="hi">यह प्रोडक्ट वारंटी में ठीक किया जाता है, बदला नहीं जाता।</span></p>
    <a class="btn withic" href="${esc(serviceLink(w))}">${icon('tool')}<span>Send it for service <span class="hi">सर्विस के लिए भेजें</span></span></a>
    <a class="linkbtn center" href="${swap}">%FIRM% told you to replace it? Scan the new piece</a>`;
}

// One unit, in full: what the shop needs at the counter.
function card(w, { actions = true } = {}) {
  return `<div class="card warranty-card ${w.status}">
    <div class="row top"><div class="grow"><b class="pname">${esc(w.product?.name || '%BRAND% product')}</b><div class="small muted mono">${esc(w.code)}</div><button type="button" class="linkbtn pd-open-btn" data-unit="${esc(w.code)}" data-name="${esc(w.product?.name || '')}">${icon('tag')}Photos, price and details</button></div>${chip(w)}</div>
    <div class="till-big"><span class="muted small">${w.status === 'claimed' ? `Was in ${saleWord(w)} till` : `${cap(saleWord(w))} till`}</span><b>${w.months ? dmy(w.endsOn) : '—'}</b>
      ${w.inWarranty ? `<span class="left">${esc(w.remaining || `${w.daysLeft} days left`)}</span>` : ''}</div>
    <div class="kv"><span>Cover</span><b>${esc(coverText(saleCover(w)))}${w.guarantee && w.warranty ? ` · guarantee till ${dmy(w.guarantee.endsOn)}` : ''}</b></div>
    <div class="kv"><span>Sold on</span><b>${dmy(w.soldOn)}</b></div>
    ${w.shop ? `<div class="kv"><span>Shop</span><b>${esc(w.shop)}${w.shopTown ? `, ${esc(w.shopTown)}` : ''}</b></div>` : ''}
    <div class="kv"><span>Customer</span><b>${esc(w.customerName ? `${w.customerName} · ` : '')}<span class="mono">${esc(w.phone || 'not given')}</span></b></div>
    ${w.remarks ? `<div class="kv"><span>Remarks</span><b>${esc(w.remarks)}</b></div>` : ''}
    ${w.replaces === 'NO-QR' ? '<div class="kv"><span>Replaces</span><b>A faulty piece with no QR</b></div>' : w.replaces ? `<div class="kv"><span>Replaces</span><b class="mono">${esc(w.replaces)}</b></div>` : ''}
    ${w.replacedBy ? `<div class="kv"><span>Replaced by</span><b class="mono">${esc(w.replacedBy)}</b></div>` : ''}
    ${w.otherBrand ? `<div class="kv"><span>Shop gave</span><b>${esc(w.otherBrand)} (another brand)</b></div>` : ''}
    ${actions ? nextStep(w) : ''}
  </div>`;
}
function list(items, empty) {
  if (!items?.length) return `<p class="note center">${empty}</p>`;
  return `<div class="section-label">${items.length} product${items.length === 1 ? '' : 's'}</div>${items.map((w) => `<a class="unit-row ${w.status}" href="/check?code=${encodeURIComponent(w.code)}">
      <span class="grow"><b>${esc(w.product?.name || w.code)}</b><span class="small muted">Sold ${dmy(w.soldOn)}${w.shop ? ` · ${esc(w.shop)}` : ''}</span></span>${chip(w)}</a>`).join('')}`;
}

async function byCode(code) {
  app.innerHTML = '<div class="wrap"><div class="mode-head"><h1>Warranty check</h1></div><div id="out"><p class="muted center">Checking…</p></div></div>';
  try {
    const r = await api(`/api/warranty-check?code=${encodeURIComponent(code)}`);
    if (!r.sold) {
      $('#out').innerHTML = `<div class="card"><b>${esc(r.product?.name || 'Genuine %BRAND%')}</b><p class="muted">This unit has no sale recorded, so its guarantee / warranty has not started.<span class="hi">बिक्री दर्ज नहीं है</span></p>
        <a class="btn" href="/scan?mode=sell&codes=${encodeURIComponent(r.code || code)}">Record the sale</a></div>`;
      return;
    }
    $('#out').innerHTML = card(r.sale) + (r.others?.length ? `<div class="section-label" style="margin-top:18px">This customer's other products</div>${list(r.others, '').replace(/^<div class="section-label">.*?<\/div>/, '')}` : '')
      + `<a class="btn ghost withic" href="/scan?mode=check" style="margin-top:14px">${icon('scan')}<span>Check another</span></a>`;
  } catch (e) { showError($('#out'), e); }
}

async function otherBrand(code) {
  app.innerHTML = '<div class="wrap"><div class="mode-head"><h1>Gave another brand</h1><p>%FIRM% was out of stock with you.<span class="hi">दूसरी कंपनी का प्रोडक्ट दिया</span></p></div><div id="out"><p class="muted center">Checking…</p></div></div>';
  let w;
  try { const r = await api(`/api/warranty-check?code=${encodeURIComponent(code)}`); w = r.sale; if (!r.sold) { $('#out').innerHTML = '<p class="note">This unit has no sale recorded, so there is nothing to settle here.</p><a class="btn ghost" href="/check">Back</a>'; return; } }
  catch (e) { showError($('#out'), e); return; }
  if (!w.inWarranty || w.status === 'claimed' || !w.guarantee?.on) { $('#out').innerHTML = card(w); return; }
  $('#out').innerHTML = `<div class="card"><b class="pname">${esc(w.product?.name || '')}</b><div class="small muted mono">${esc(w.code)}</div>
      <div class="kv"><span>Guarantee till</span><b>${dmy(w.guarantee.endsOn)}</b></div>
      <label class="f" for="ob" style="margin-top:10px">Which brand did you give? <span class="hi">किस कंपनी का दिया?</span></label>
      <input id="ob" maxlength="60" autocomplete="off" placeholder="Brand, e.g. the name on the box">
      <details class="fold inner"><summary>Remarks (optional)</summary><input id="rm" maxlength="200" placeholder="What was wrong"></details>
      <p class="small muted">%FIRM%'s guarantee on this unit ends here, because the new piece is not ours. No points. Keep the faulty piece: %FIRM% collects it and gives you the credit note.<span class="hi">%FIRM% की गारंटी यहीं खत्म होगी। खराब पीस संभाल कर रखें, क्रेडिट नोट मिलेगा।</span></p>
      <div id="err"></div><button class="btn" id="ok">Save <span class="hi">सेव करें</span></button></div>
    <a class="btn ghost" href="/check?code=${encodeURIComponent(code)}" style="margin-top:10px">Back</a>`;
  $('#ok').onclick = async () => {
    const b = $('#ok'); b.disabled = true; b.classList.add('busy');
    try {
      const r = await api('/api/replace/other', { old: code, brand: $('#ob').value, remarks: $('#rm').value });
      beep(true);
      $('#out').innerHTML = `<div class="card sale-done"><div class="money pop amt-big">✓</div><div class="muted small">Saved · सेव हो गया</div>
        <ul class="facts"><li>${icon('swap')}<span><b class="mono">${esc(code)}</b> is closed: you gave <b>${esc(r.old?.otherBrand || '')}</b></span></li>
        <li>${icon('box')}<span>Keep the faulty piece for %FIRM%'s pickup. It is on your <a href="/replacements">Replacements for pickup</a> list.</span></li></ul></div>
        <a class="btn" href="/check">Done</a>`;
    } catch (e) { showError($('#err'), e); b.disabled = false; b.classList.remove('busy'); }
  };
}

async function confirmReplace(oldC, newC) {
  app.innerHTML = '<div class="wrap"><div class="mode-head"><h1>Replacement</h1><p>Check, then confirm.<span class="hi">बदलाव की पुष्टि करें</span></p></div><div id="out"><p class="muted center">Checking…</p></div></div>';
  let old, neu;
  try {
    old = await api(`/api/warranty-check?code=${encodeURIComponent(oldC)}`);
    neu = await api(`/api/warranty-check?code=${encodeURIComponent(newC)}`);
  } catch (e) { showError($('#out'), e); return; }
  const o = old.sale;
  const other = old.sold && neu.product?.id && o.product?.id && neu.product.id !== o.product.id;
  const problem = !old.sold ? 'The old unit has no sale recorded.' : !o.inWarranty ? `The old unit is not in ${saleWord(o)}.` : o.replacedBy ? 'The old unit was already replaced.'
    : other ? `The new unit is a ${esc(neu.product.name)}. Scan a new ${esc(o.product.name)}: a replacement is the same product.` : neu.sold ? `The new unit ${esc(newC)} was already sold. Scan a fresh unit.` : '';
  $('#out').innerHTML = `<div class="swap-pair">
      <div class="card"><span class="muted small">Old unit · पुराना</span><b>${esc(o?.product?.name || oldC)}</b><span class="mono small">${esc(oldC)}</span></div>
      <div class="swap-ico">${icon('swap')}</div>
      <div class="card"><span class="muted small">New unit · नया</span><b>${esc(neu.product?.name || newC)}</b><span class="mono small">${esc(neu.code || newC)}</span></div></div>
    ${problem ? `<p class="note">${problem}</p><a class="btn ghost" href="/scan?mode=replace&old=${encodeURIComponent(oldC)}">Scan a different new unit</a>` : `
    <div class="card"><div class="kv"><span>Customer</span><b class="mono">${esc(o.phone || 'not given')}</b></div>
      <div class="kv"><span>New unit's ${saleWord(o)} till</span><b>${dmy(o.endsOn)}</b></div>
      <p class="small muted">The new unit keeps the old unit's end date. No points on a replacement. The customer gets an SMS.</p>
      <details class="fold inner"><summary>Remarks (optional)</summary><input id="rm" maxlength="200" placeholder="What was wrong"></details>
      <div id="err"></div><button class="btn" id="ok">Confirm replacement <span class="hi">पुष्टि करें</span></button></div>`}`;
  if (problem) return;
  $('#ok').onclick = async () => {
    const b = $('#ok'); b.disabled = true; b.classList.add('busy');
    try {
      const r = await api('/api/replace', { old: oldC, new: newC, remarks: $('#rm').value });
      beep(true);
      $('#out').innerHTML = `<div class="card sale-done"><div class="money pop amt-big">✓</div><div class="muted small">Replacement registered · बदलाव दर्ज</div>
        <ul class="facts"><li>${icon('swap')}<span><b class="mono">${esc(oldC)}</b> is marked Claimed</span></li>
        <li>${icon('shield')}<span>New unit in ${saleWord(r.new)} till <b>${dmy(r.new?.endsOn)}</b></span></li>
        <li>${icon('chat')}<span>${r.sms ? esc(smsNote(r.sms)) : 'No SMS'}</span></li>
        <li>${icon('box')}<span>Keep the faulty unit for %FIRM%'s pickup. It is on your <a href="/replacements">Replacements for pickup</a> list.</span></li></ul></div>
        <a class="btn" href="/check">Done</a>`;
    } catch (e) { showError($('#err'), e); b.disabled = false; b.classList.remove('busy'); }
  };
}
