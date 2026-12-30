import { $, me, session, bar, api, esc, icon, toast, showError, roleName, EARNERS, SHOPS } from './app.js';

let { user, rules = {} } = await session();
if (!user) location.replace('/login?next=/pending');
else if (!EARNERS.includes(user.role) || user.staff) location.replace('/');
else if (user.status === 'approved') location.replace('/');
else { bar(user, { tabs: false }); start(); }

function start() {
  const app = $('#app');
  const shop = user.role !== 'electrician';
  let dists = [];
  const phone = rules.officePhone || '';
  const wait = rules.approvalTime || '1–2 working days';

  const draw = () => {
    const rej = user.status === 'rejected';
    const p = user.profile || {};
    const rows = [['Name', user.name], ...(shop ? [['Shop', user.shopName]] : []), ['Mobile', user.phone], ['Town', user.town], ['Pin code', user.pin],
      ...(shop ? [['GSTIN', p.gstin], ['Distributors', dists.map((d) => d.name).join(', ')]] : [])];
    app.innerHTML = `<div class="wrap pend">
      <div class="pend-head ${rej ? 'bad' : ''}"><span class="pend-ic">${icon(rej ? 'x' : 'calendar')}</span>
        <h1>${rej ? 'Your details need a fix' : 'Thanks, we got your details'}</h1>
        <p>${rej ? '%FIRM% could not approve your account yet. Fix what is asked and send it again.' : `%FIRM% checks every new ${esc(roleName(user.role).toLowerCase())}. This usually takes <b>${esc(wait)}</b>.`}<span class="hi">${rej ? 'कुछ ठीक करना है' : 'हम आपकी जानकारी जाँच रहे हैं'}</span></p></div>
      ${rej ? `<div class="card reason"><b>What to fix</b><p>${esc(user.rejectReason || 'Call the office to know what is missing.')}</p><button class="btn" id="fix">Fix and resend <span class="hi">ठीक करके भेजें</span></button></div>` : ''}
      ${rej ? '' : `<ol class="steps">
        <li class="done"><i>${icon('check')}</i><div><b>Details sent</b><span>Your mobile is verified</span></div></li>
        <li class="now"><i>2</i><div><b>%FIRM% checks</b><span>${shop ? 'We match your shop with our books' : 'We check your details'} · ${esc(wait)}</span></div></li>
        <li><i>3</i><div><b>You are approved</b><span>${user.role === 'stockist' ? 'Scan the stock you receive' : 'Every scan earns points'}. This page moves on by itself.</span></div></li></ol>`}
      ${phone ? `<div class="pend-call"><a class="btn ghost withic" href="tel:+91${esc(phone)}">${icon('phone')}<span>Call office</span></a><a class="btn ghost withic" href="https://wa.me/91${esc(phone)}?text=${encodeURIComponent(`Hello %FIRM%, I joined %APP% Loyalty as a ${roleName(user.role)} (${user.phone}). Please check my account.`)}" target="_blank" rel="noopener">${icon('chat')}<span>WhatsApp</span></a></div>` : ''}
      <div class="card" id="det"><div class="row"><h3 class="grow" style="margin:0">What you sent</h3><button class="linkbtn" id="edit">Edit</button></div>
        <dl class="kvs">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '<span class="faint">Not given</span>'}</dd></div>`).join('')}</dl></div>
      <p class="small muted center">${SHOPS.includes(user.role) ? 'You can record sales once %FIRM% approves your shop.<span class="hi">मंज़ूरी के बाद आप बिक्री दर्ज कर सकेंगे।</span>' : `Scans you make now are saved. Scans from the last ${esc(rules.holdDays || 7)} days count after approval.<span class="hi">मंज़ूरी के बाद पिछले स्कैन गिने जाएंगे।</span>`}</p>
      <p class="center"><button class="linkbtn" id="out">Sign out</button></p></div>`;
    $('#edit').onclick = editForm;
    if ($('#fix')) $('#fix').onclick = editForm;
    $('#out').onclick = async () => { await api('/api/logout', {}); location.href = '/'; };
  };

  async function editForm() {
    const all = shop ? (await api('/api/distributors').catch(() => ({ rows: [] }))).rows : [];
    const picked = new Set(dists.map((d) => d.id));
    const p = user.profile || {};
    const box = $('#det');
    box.innerHTML = `<h3 style="margin:0 0 6px">${user.status === 'rejected' ? 'Fix and resend' : 'Edit your details'}</h3>
      <label class="f">Your name</label><input id="en" value="${esc(user.name)}" autocomplete="name">
      ${shop ? `<label class="f">Shop name, as on our bills</label><input id="es" value="${esc(user.shopName)}"><label class="f">GSTIN (optional)</label><input id="eg" value="${esc(p.gstin)}" autocapitalize="characters" maxlength="15">` : ''}
      <div class="grid2"><div><label class="f">Town</label><input id="et" value="${esc(user.town)}"></div><div><label class="f">Pin code</label><input id="ep" inputmode="numeric" maxlength="6" value="${esc(user.pin)}"></div></div>
      ${all.length ? `<label class="f">Who do you buy %BRAND% from? <span class="hi">5 तक</span></label><div class="chips-pick" id="ed">${all.map((r) => `<button type="button" data-d="${r.id}" class="${picked.has(r.id) ? 'on' : ''}" aria-pressed="${picked.has(r.id)}">${esc(r.name)}${r.town ? `<small>${esc(r.town)}</small>` : ''}</button>`).join('')}</div>` : ''}
      <div id="ee"></div><button class="btn" id="esave">${user.status === 'rejected' ? 'Send again' : 'Save'}</button><button class="btn ghost" id="ecancel" style="margin-top:8px">Cancel</button>`;
    $('#ed')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-d]'); if (!b) return; const id = +b.dataset.d;
      if (picked.has(id)) picked.delete(id); else if (picked.size < 5) picked.add(id);
      b.classList.toggle('on', picked.has(id)); b.setAttribute('aria-pressed', picked.has(id));
    });
    $('#ecancel').onclick = draw;
    $('#esave').onclick = async () => {
      const body = { name: $('#en').value, town: $('#et').value, pin: $('#ep').value };
      if (shop) Object.assign(body, { shopName: $('#es').value, gstin: $('#eg').value, ...(all.length ? { distributors: [...picked] } : {}) });
      try {
        const was = user.status;
        const r = await api('/api/my/resubmit', body); user = r.user;
        await loadDists(); toast(was === 'rejected' ? 'Sent again ✓' : 'Saved ✓'); draw(); window.scrollTo(0, 0);
      } catch (e) { showError($('#ee'), e); }
    };
  }

  const loadDists = async () => { if (shop) dists = (await api('/api/my/distributors').catch(() => ({ rows: [] }))).rows; };

  // Approved while this page is open: say so, then go home.
  async function poll() {
    if ($('#esave')) return; // editing: don't redraw under the thumb
    const r = await me(true).catch(() => null);
    if (!r?.user) return;
    if (r.user.status === 'approved') {
      clearInterval(timer);
      app.innerHTML = `<div class="wrap pend"><div class="pend-head ok"><span class="pend-ic">${icon('check')}</span><h1>You are approved</h1><p>Welcome to %APP% Loyalty.<span class="hi">आपका खाता चालू है</span></p></div><a class="btn" href="/">Start</a></div>`;
      setTimeout(() => location.replace('/'), 2500);
      return;
    }
    if (r.user.status !== user.status || r.user.rejectReason !== user.rejectReason) { user = r.user; rules = r.rules || rules; draw(); }
  }
  const timer = setInterval(poll, 20000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });
  loadDists().then(draw);
}
