import { $, $$, api, esc, dateText, toast, roleName, shrink } from '../app.js';
import { ic } from './icons.js';
import { dialog, confirmDialog } from './member.js';

const MEMBER_ROLES = ['retailer', 'electrician', 'stockist', 'partner'];
const roleBoxes = (on = []) => `<div class="role-boxes">${MEMBER_ROLES.map((r) => `<label class="check"><input type="checkbox" data-role value="${r}" ${on.includes(r) ? 'checked' : ''}> <span>${esc(roleName(r))}</span></label>`).join('')}</div><p class="small muted">None ticked = everyone.</p>`;
const rolesText = (r) => (r.length ? r.map(roleName).join(', ') : 'Everyone');
const picked = (el) => $$('[data-role]:checked', el).map((i) => i.value);

export function gapPages({ h, table, route }) {
  const args = () => new URLSearchParams(location.hash.split('?')[1] || '');

  return {
    // ---------- distributors ----------
    async distributors(main) {
      const { rows } = await api('/api/admin/distributors');
      const sel = +args().get('id') || null;
      const form = (d = {}) => `<div class="m-form">
        <div class="wide"><label class="f">Name</label><input data-k="name" value="${esc(d.name || '')}" placeholder="AVS Corporation"></div>
        <div><label class="f">Code</label><input data-k="code" value="${esc(d.code || '')}" placeholder="Tally or own code"></div><div><label class="f">Phone</label><input data-k="phone" value="${esc(d.phone || '')}" inputmode="numeric"></div>
        <div><label class="f">Town</label><input data-k="town" value="${esc(d.town || '')}"></div><div><label class="f">District</label><input data-k="district" value="${esc(d.district || '')}"></div>
        <div><label class="f">State</label><input data-k="state" value="${esc(d.state || '')}"></div>${d.id ? `<div><label class="check" style="margin-top:28px"><input type="checkbox" data-k="active" ${d.active ? 'checked' : ''}> <span>On the list</span></label></div>` : ''}</div>`;
      const save = (id) => async (el) => {
        const b = { id }; $$('[data-k]', el).forEach((i) => { b[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; });
        await api('/api/admin/distributors', b); toast('Saved'); route();
      };
      main.innerHTML = h('Distributors', 'The firms a shop buys %FIRM% from. Shops pick theirs when they join (up to 5); the Sales & warranty report filters by distributor.',
        `<button class="btn" id="dadd">${ic('plus')}Add distributor</button>`)
        + `<div class="split2"><div>${table([
          { t: 'Distributor', f: (d) => `<button class="linklike" data-open="${d.id}"><b>${esc(d.name)}</b></button>${d.code ? ` <span class="mono small muted">${esc(d.code)}</span>` : ''}${d.active ? '' : ' <span class="chip ghost">Off</span>'}` },
          { t: 'Place', f: (d) => esc([d.town, d.district, d.state].filter(Boolean).join(', ')) },
          { t: 'Shops', num: 1, f: (d) => `<button class="linklike" data-open="${d.id}">${d.members}</button>` },
          { t: 'Sales', f: (d) => `<a class="small" href="#warranties?f.distributor=${encodeURIComponent(d.name)}">See sales</a>` },
          { t: '', f: (d) => `<button class="btn small ghost" data-edit="${d.id}">${ic('pencil')}Edit</button>` },
        ], rows, 'No distributors yet. Add the firms your shops buy from.')}</div><div id="dside"></div></div>`;
      $('#dadd').onclick = () => dialog('Add distributor', form(), { okText: 'Add', ok: save(null) });
      main.onclick = async (e) => {
        const ed = e.target.closest('[data-edit]'); const op = e.target.closest('[data-open]');
        if (ed) { const d = rows.find((x) => x.id === +ed.dataset.edit); dialog(`Edit ${d.name}`, form(d), { ok: save(d.id) }); }
        if (op) side(+op.dataset.open);
      };
      const side = async (id) => {
        const d = rows.find((x) => x.id === id); if (!d) return;
        history.replaceState(null, '', `#distributors?id=${id}`);
        const m = await api(`/api/admin/distributors/${id}/members`);
        $('#dside').innerHTML = `<div class="card"><h3>${esc(d.name)}</h3><p class="small muted">${m.rows.length} linked shop${m.rows.length === 1 ? '' : 's'}</p>${m.rows.length ? `<ul class="plain">${m.rows.map((u) => `<li><a href="#member/${u.id}">${esc(u.name)}</a> <span class="small muted">${esc(roleName(u.role))}${u.town ? ` · ${esc(u.town)}` : ''}${u.status !== 'approved' ? ` · ${esc(u.status)}` : ''}</span></li>`).join('')}</ul>` : '<p class="muted">No shop has picked this distributor yet.</p>'}</div>`;
      };
      if (sel) side(sel);
    },

    // ---------- banners ----------
    async banners(main) {
      const { rows } = await api('/api/admin/banners');
      const today = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
      const live = (b) => b.active && b.hasImage && (!b.startsOn || b.startsOn <= today) && (!b.endsOn || b.endsOn >= today);
      const form = (b = {}) => `<div class="m-form">
        <div class="wide"><label class="f">Title <span class="muted">(for you, and read aloud by phones)</span></label><input data-k="title" value="${esc(b.title || '')}" placeholder="Diwali offer"></div>
        <div class="wide"><label class="f">Link when tapped <span class="muted">(optional: /me#gifts or https://…)</span></label><input data-k="link" value="${esc(b.link || '')}"></div>
        <div><label class="f">Shows from</label><input type="date" data-k="startsOn" value="${esc(b.startsOn || '')}"></div><div><label class="f">Until</label><input type="date" data-k="endsOn" value="${esc(b.endsOn || '')}"></div>
        <div><label class="f">Order <span class="muted">(small first)</span></label><input data-k="sort" inputmode="numeric" value="${esc(b.sort ?? 0)}"></div>${b.id ? `<div><label class="check" style="margin-top:28px"><input type="checkbox" data-k="active" ${b.active ? 'checked' : ''}> <span>On</span></label></div>` : ''}
        <div class="wide"><label class="f">Who sees it</label>${roleBoxes(b.roles || [])}</div>
        <div class="wide"><label class="f">Picture <span class="muted">(wide, about 1100 × 500)</span></label><input type="file" accept="image/*" data-file></div></div>`;
      const save = (id) => async (el) => {
        const b = { id, roles: picked(el) }; $$('[data-k]', el).forEach((i) => { b[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; });
        const f = $('[data-file]', el).files[0];
        if (!id && !f) throw new Error('Pick the picture.');
        const r = await api('/api/admin/banners', b);
        if (f) { const blob = await shrink(f); await api(`/api/admin/banners/${r.id || id}/photo`, undefined, { raw: blob }); }
        toast('Saved'); route();
      };
      main.innerHTML = h('Banners', 'The swipeable strip on members\' home screen. Only banners with a picture, switched on and inside their dates, show.', `<button class="btn" id="badd">${ic('plus')}Add banner</button>`)
        + (rows.length ? `<div class="bn-admin">${rows.map((b) => `<div class="card bn-card ${live(b) ? '' : 'off'}"><div class="bn-pic">${b.image ? `<img src="${esc(b.image)}" alt="">` : `<span class="muted small">${ic('image')} No picture</span>`}</div>
          <div class="row" style="gap:8px;margin-top:10px"><div class="grow"><b>${esc(b.title || 'Untitled')}</b><div class="small muted">${esc(rolesText(b.roles))} · ${b.startsOn || b.endsOn ? `${b.startsOn ? dateText(b.startsOn) : 'now'} to ${b.endsOn ? dateText(b.endsOn) : 'no end'}` : 'no dates'} · order ${b.sort}</div>
          ${b.link ? `<div class="small mono">${esc(b.link)}</div>` : ''}</div><span class="chip ${live(b) ? 'ok' : 'ghost'}">${live(b) ? 'Showing' : !b.active ? 'Off' : !b.hasImage ? 'No picture' : 'Outside dates'}</span></div>
          <div class="row" style="gap:6px;margin-top:8px"><button class="btn small ghost" data-edit="${b.id}">${ic('pencil')}Edit</button><button class="btn small ghost" data-tog="${b.id}">${b.active ? 'Switch off' : 'Switch on'}</button></div></div>`).join('')}</div>`
          : '<div class="card empty">No banners yet. Add an offer or a new product for the members\' home screen.</div>');
      $('#badd').onclick = () => dialog('Add banner', form(), { okText: 'Add', ok: save(null) });
      main.onclick = async (e) => {
        const ed = e.target.closest('[data-edit]'), tg = e.target.closest('[data-tog]');
        if (ed) { const b = rows.find((x) => x.id === +ed.dataset.edit); dialog('Edit banner', form(b), { ok: save(b.id) }); }
        if (tg) { const b = rows.find((x) => x.id === +tg.dataset.tog); try { await api('/api/admin/banners', { ...b, active: !b.active }); toast(b.active ? 'Switched off' : 'Switched on'); route(); } catch (err) { toast(err.message); } }
      };
    },

    // ---------- announcements (the bell) ----------
    async notices(main) {
      const [{ rows }, reach0] = await Promise.all([api('/api/admin/notices'), api('/api/admin/notices/reach').catch(() => null)]);
      const opts = (list, all) => `<option value="">${all}</option>${(list || []).map((x) => `<option value="${esc(x.v)}">${esc(x.v)} (${Number(x.n).toLocaleString('en-IN')})</option>`).join('')}`;
      const placeFields = reach0
        ? `<div><label class="f">State</label><select id="ns">${opts(reach0.states, 'Every state')}</select></div><div><label class="f">District</label><select id="nd">${opts(reach0.districts, 'Every district')}</select></div>`
        : `<div><label class="f">State <span class="muted">(optional)</span></label><input id="ns" placeholder="Haryana"></div><div><label class="f">District <span class="muted">(optional)</span></label><input id="nd" placeholder="Hisar"></div>`;
      main.innerHTML = h('Announcements', 'Goes to the bell in the members\' app, right away. In the app only: no SMS, WhatsApp or push.')
        + `<div class="stack2"><div class="card"><h3>New announcement</h3><div class="m-form">
          <div class="wide"><label class="f">Title</label><input id="nt" maxlength="100" placeholder="New price list from 1 December"></div>
          <div class="wide"><label class="f">Message</label><textarea id="nb" rows="4" maxlength="1000"></textarea></div>
          <div class="wide"><label class="f">Who gets it</label>${roleBoxes()}</div>
          ${placeFields}</div>
          <p class="small" id="nreach" aria-live="polite">${reach0 ? `Reaches <b>${Number(reach0.audience).toLocaleString('en-IN')}</b> approved members.` : ''}</p>
          <div class="dlg-err" id="ne"></div><button class="btn tall" id="nsend" style="margin-top:12px">${ic('send')}Check and send</button></div>
        <div>${table([
          { t: 'Announcement', f: (n) => `<b>${esc(n.title)}</b>${n.active ? '' : ' <span class="chip ghost">Withdrawn</span>'}<div class="small muted">${esc(String(n.body || '').slice(0, 140))}</div>` },
          { t: 'To', f: (n) => `<span class="small">${esc(rolesText(n.roles))}${n.state ? ` · ${esc(n.state)}` : ''}${n.district ? ` · ${esc(n.district)}` : ''}</span>` },
          { t: 'Read', num: 1, f: (n) => `<b>${esc(n.reads)}</b><span class="small muted"> of ${esc(n.audience)}</span>` },
          { t: 'Sent', f: (n) => `<span class="small">${dateText(n.at)}<br>${esc(n.by || '')}</span>` },
          { t: '', f: (n) => (n.active ? `<button class="btn small ghost" data-wd="${esc(n.id)}">Withdraw</button>` : '') },
        ], rows, 'Nothing sent yet.')}</div></div>`;
      const draft = () => ({ title: $('#nt').value.trim(), body: $('#nb').value.trim(), roles: picked(main), state: $('#ns').value.trim(), district: $('#nd').value.trim() });
      const reachOf = (d) => api(`/api/admin/notices/reach?${new URLSearchParams({ roles: d.roles.join(','), state: d.state, district: d.district })}`);
      let seq = 0, t;
      const recount = (refillDistricts) => { clearTimeout(t); t = setTimeout(async () => {
        if (!reach0) return;
        const my = ++seq, d = draft();
        try {
          const r = await reachOf(d); if (my !== seq) return;
          if (refillDistricts) { const keep = $('#nd').value; $('#nd').innerHTML = opts(r.districts, 'Every district'); $('#nd').value = (r.districts || []).some((x) => x.v === keep) ? keep : ''; if ($('#nd').value !== keep) return recount(false); }
          $('#nreach').innerHTML = `Reaches <b>${Number(r.audience).toLocaleString('en-IN')}</b> approved member${r.audience === 1 ? '' : 's'}.`;
        } catch (e) { if (my === seq) $('#nreach').innerHTML = `<span class="bad">Could not count who it reaches: ${esc(e.message)}</span>`; }
      }, 200); };
      main.addEventListener('change', (e) => { if (e.target.matches('[data-role]')) recount(false); else if (e.target.id === 'ns') recount(true); else if (e.target.id === 'nd') recount(false); });
      $('#nsend').onclick = async () => {
        const btn = $('#nsend'); if (btn.disabled) return;
        const d = draft(); $('#ne').textContent = '';
        if (!d.title) { $('#ne').textContent = 'Type a title.'; $('#nt').focus(); return; }
        btn.disabled = true;
        try {
          let n = null;
          try { n = Number((await reachOf(d)).audience); } catch { n = null; }
          if (n === 0) throw new Error('Nobody matches these choices. Change who gets it.');
          const to = `${esc(rolesText(d.roles))}${d.state ? ` · ${esc(d.state)}` : ''}${d.district ? ` · ${esc(d.district)}` : ''}`;
          const yes = await confirmDialog(n == null ? 'Send this announcement?' : `Send to ${n.toLocaleString('en-IN')} members?`,
            `<p class="small muted">It goes to the bell of ${n == null ? 'every matching member' : `<b>${n.toLocaleString('en-IN')}</b> approved members`} right away: ${to}. You can withdraw it later.</p>
            <div class="nt-pv"><b>${esc(d.title)}</b>${d.body ? `\n${esc(d.body)}` : ''}</div>`,
            { okText: n == null ? 'Yes, send' : `Send to ${n.toLocaleString('en-IN')}` });
          if (!yes) return;
          btn.textContent = 'Sending…';
          const r = await api('/api/admin/notices', d); toast(`Sent to ${r.audience} member${r.audience === 1 ? '' : 's'}`); route();
        } catch (e) { $('#ne').textContent = e.message; }
        finally { btn.disabled = false; btn.innerHTML = `${ic('send')}Check and send`; }
      };
      main.onclick = async (e) => {
        const w = e.target.closest('[data-wd]'); if (!w || w.disabled) return;
        if (!(await confirmDialog('Withdraw this announcement?', '<p>It leaves every member\'s bell.</p>', { okText: 'Yes, withdraw', danger: true }))) return;
        w.disabled = true;
        try { await api(`/api/admin/notices/${w.dataset.wd}/withdraw`, {}); toast('Withdrawn'); route(); }
        catch (err) { w.disabled = false; toast(`Not withdrawn: ${err.message}`, 6000); }
      };
    },
  };
}
