import { $, session, bar, api, esc, icon, toast, showError, dateText, SHOPS, once } from './app.js';

const { user } = await session();
if (!user) location.replace('/login?next=/staff');
else if (!SHOPS.includes(user.role) || user.staff) location.replace('/');
else { bar(user); load(); }

let list = [], max = 10;
async function load() {
  try { const r = await api('/api/my/staff'); list = r.staff; max = r.max; } catch (e) { $('#app').innerHTML = `<div class="wrap"><div class="err">${esc(e.message)}</div></div>`; return; }
  draw();
}

function draw() {
  $('#app').innerHTML = `<div class="wrap"><div class="mode-head"><h1>My staff</h1><p>Counter staff record sales with their own number. Points go to your shop.<span class="hi">दुकान का स्टाफ</span></p></div>
    ${list.length ? `<ul class="staff-list">${list.map((s) => `<li data-id="${s.id}"><span class="av">${esc((s.name || '?').slice(0, 1).toUpperCase())}</span><div class="grow"><b>${esc(s.name)}</b>
      <span class="small muted">${esc(s.phone)} · ${s.sales} sale${s.sales === 1 ? '' : 's'}${s.lastSale ? ` · last ${dateText(s.lastSale)}` : ''}</span></div>
      <button class="linkbtn" data-a="rename">Rename</button><button class="linkbtn bad" data-a="remove">Remove</button></li>`).join('')}</ul>`
      : '<div class="card"><p class="muted" style="margin:0">No staff yet. Add the people at your counter so their sales are recorded under their name.</p></div>'}
    ${list.length < max ? '<div class="card" id="add"><h3 style="margin:0 0 4px">Add staff</h3><p class="small muted" style="margin-top:0">We send an OTP to their mobile. They tell it to you, you type it here.</p><label class="f">Name</label><input id="sn" autocomplete="off"><label class="f">Their mobile</label><input id="sp" inputmode="numeric" maxlength="10" placeholder="10 digits" autocomplete="off"><div id="se"></div><button class="btn" id="sotp">Send OTP to their phone</button></div>' : `<p class="note">You have the most staff a shop can have (${max}). Remove one to add another.</p>`}
    <div class="card small"><b>What staff can do</b><ul class="ticks"><li>Record a sale and start the warranty</li><li>Check a warranty and start a replacement</li><li>See the shop's warranties and notices</li></ul>
      <b>Only you can</b><ul class="ticks no"><li>Cash out, see the wallet or KYC</li><li>Add or remove staff, change shop details</li></ul></div></div>`;
  $('.staff-list')?.addEventListener('click', onRow);
  if ($('#sotp')) $('#sotp').onclick = once($('#sotp'), sendOtp);
}

async function sendOtp() {
  const name = $('#sn').value.trim(), phone = $('#sp').value.replace(/\D/g, '');
  try {
    const r = await api('/api/my/staff/otp', { name, phone });
    $('#add').innerHTML = `<h3 style="margin:0 0 4px">Enter the OTP</h3><p class="small muted" style="margin-top:0">Sent to <b>${esc(name)}</b> on ${esc(r.phone)}. Ask them for the 6 digits.</p>
      <input id="so" class="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" placeholder="••••••" value="${esc(r.devOtp || '')}">
      ${r.devOtp ? '<p class="small faint">Demo: the OTP is filled in.</p>' : ''}<div id="se"></div><button class="btn" id="sok">Add ${esc(name)}</button><button class="btn ghost" id="sback" style="margin-top:8px">Back</button>`;
    $('#so').focus();
    $('#sback').onclick = draw;
    $('#sok').onclick = once($('#sok'), async () => {
      try { const out = await api('/api/my/staff', { name, phone, otp: $('#so').value.trim() }); list = out.staff; toast(`${name} added ✓`); draw(); }
      catch (e) { showError($('#se'), e); }
    });
  } catch (e) { showError($('#se'), e); }
}

async function onRow(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = +b.closest('li').dataset.id, s = list.find((x) => x.id === id);
  try {
    if (b.dataset.a === 'rename') {
      const name = prompt('New name', s.name); if (!name || name === s.name) return;
      list = (await api(`/api/my/staff/${id}`, { name })).staff; toast('Saved ✓');
    } else {
      if (!confirm(`Remove ${s.name}? They are signed out and can no longer record sales for your shop. Their past sales keep their name.`)) return;
      list = (await api(`/api/my/staff/${id}/remove`, {})).staff; toast('Removed');
    }
    draw();
  } catch (err) { toast(err.message); }
}
