import { $, $$, api, esc, toast } from '../app.js';
import { ic } from './icons.js';
import { dialog, confirmDialog } from './member.js';

const N = (v) => Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const PAGE = 200;
const STATUS = [['', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive'], ['app', 'Shown in app'], ['noapp', 'Not in app'], ['new', 'New from Tally']];

export function productPages({ h, route, isOwner = () => true }) {
  return {
    async products(main) {
      const { rows, groups } = await api('/api/admin/products/simple');
      const tops = groups.filter((g) => !g.parent_id), subsOf = (id) => groups.filter((g) => g.parent_id === id);
      const args = new URLSearchParams(location.hash.split('?')[1] || '');
      main.innerHTML = h('Products', 'One row per product code. Click a row to edit it. Import and Export use one Excel format.',
        `<button class="btn ghost" id="pimp">${ic('upload')}Import</button><a class="btn ghost" id="pexp" href="/api/admin/products/export.xlsx">${ic('download')}Export</a><button class="btn" id="padd">${ic('plus')}Add product</button>`) +
        `<div id="imp"></div>
        <div class="tools"><label class="side-search ps-q">${ic('search')}<input id="pq" type="search" placeholder="Search code or name" aria-label="Search products"></label>
          <select id="pg" aria-label="Group"><option value="">All groups</option>${tops.map((g) => `<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select>
          <select id="ps" aria-label="Status">${STATUS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select>
          <span class="grow"></span><span class="small muted" id="pn"></span></div>
        <div class="bulk" id="pbulk" hidden><span id="pbn"></span><span class="grow"></span><button class="btn ghost tall" id="pbx">Clear</button><button class="btn tall" id="pbon">Switch on</button></div>
        <div class="tw"><table class="t ps-t"><thead><tr><th class="sel"><input type="checkbox" id="pall" aria-label="Select all shown"></th><th>Product code</th><th>Product name</th><th>Group</th><th>Sub-group</th><th class="num">Price</th><th class="num" title="Retailer / electrician points">Points</th><th class="num" title="Piece-to-piece replacement">Guarantee (months)</th><th class="num" title="Repair">Warranty (months)</th><th>Active</th><th>Show in app</th></tr></thead><tbody id="pb"></tbody></table></div>
        <div id="pmore"></div>
        <p class="small muted">Points are shown as retailer / electrician. The detailed pages are still there: <a href="#productpoints">Products &amp; points</a> · <a href="#productlist">Product list</a> · <a href="#groups">Groups</a>.</p>`;
      if (args.get('q')) $('#pq').value = args.get('q');
      if (STATUS.some(([v]) => v && v === args.get('status'))) $('#ps').value = args.get('status');
      let shown = PAGE;
      const chosen = new Set(); // ids picked for Switch on (kept across search and filters)
      const match = () => {
        const q = $('#pq').value.trim().toLowerCase(), g = +$('#pg').value || 0, st = $('#ps').value;
        const words = q.split(/\s+/).filter(Boolean);
        return rows.filter((p) => (!g || p.groupId === g)
          && (!st || (st === 'active' ? p.active : st === 'inactive' ? !p.active : st === 'app' ? p.inApp : st === 'noapp' ? !p.inApp : p.newFromTally))
          && words.every((w) => `${p.code} ${p.name}`.toLowerCase().includes(w)));
      };
      const tg = (p, k, label) => `<label class="tg" title="${label}"><input type="checkbox" data-t="${k}" data-id="${p.id}" ${p[k] ? 'checked' : ''} aria-label="${label}: ${esc(p.name)}"><span></span></label>`;
      const draw = () => {
        const list = match();
        $('#pn').textContent = `${N(list.length)} of ${N(rows.length)} products`;
        $('#pb').innerHTML = list.slice(0, shown).map((p) => `<tr data-id="${esc(p.id)}" tabindex="0">
          <td class="sel"><input type="checkbox" class="psel" data-id="${esc(p.id)}" ${chosen.has(String(p.id)) ? 'checked' : ''} aria-label="Select ${esc(p.name)}"></td>
          <td class="mono" title="${esc(p.code)}">${esc(p.code) || '<span class="nil">—</span>'}</td>
          <td><b>${esc(p.name)}</b>${p.newFromTally ? ' <span class="chip warn">New from Tally</span>' : ''}</td>
          <td>${esc(p.group) || '<span class="nil">—</span>'}</td><td>${esc(p.subGroup) || '<span class="nil">—</span>'}</td>
          <td class="num">${p.price == null ? '<span class="nil">—</span>' : `₹${N(p.price)}`}</td>
          <td class="num tnum nw">${p.retailerPts} / ${p.electricianPts}</td>
          <td class="num">${p.guarantee ?? 0}</td>
          <td class="num">${p.warranty}</td>
          <td>${tg(p, 'active', 'Active')}</td><td>${tg(p, 'inApp', 'Show in app')}</td></tr>`).join('') ||
          '<tr><td colspan="11" class="muted">No products match.</td></tr>';
        $('#pmore').innerHTML = list.length > shown ? `<button class="btn ghost" id="pmorebtn">Show ${N(Math.min(PAGE, list.length - shown))} more</button>` : '';
        const mb = $('#pmorebtn'); if (mb) mb.onclick = () => { shown += PAGE; draw(); };
        const vis = list.slice(0, shown); $('#pall').checked = vis.length > 0 && vis.every((p) => chosen.has(String(p.id)));
        paintBulk();
      };
      const paintBulk = () => {
        $('#pbulk').hidden = !chosen.size;
        $('#pbn').textContent = `${N(chosen.size)} selected`;
        $('#pbon').textContent = `Switch on ${N(chosen.size)}`;
      };
      const redraw = () => { shown = PAGE; draw(); };
      $('#pq').oninput = redraw; $('#pg').onchange = redraw; $('#ps').onchange = redraw; draw();

      // the two toggles save at once
      $('#pb').addEventListener('change', async (e) => {
        const c = e.target.closest('.psel'); if (c) { if (c.checked) chosen.add(c.dataset.id); else chosen.delete(c.dataset.id); draw(); return; }
        const i = e.target.closest('[data-t]'); if (!i) return;
        const p = rows.find((x) => String(x.id) === i.dataset.id);
        try {
          await api(`/api/admin/products/simple/${i.dataset.id}`, { [i.dataset.t]: i.checked ? 'Yes' : 'No' });
          if (p) { p[i.dataset.t] = i.checked ? 1 : 0; if (i.dataset.t === 'active') p.newFromTally = 0; }
          toast(`${i.dataset.t === 'active' ? 'Active' : 'Show in app'}: ${i.checked ? 'Yes' : 'No'}`);
        } catch (err) { i.checked = !i.checked; toast(err.message, 4000); }
      });
      const openRow = (tr) => { const p = rows.find((x) => String(x.id) === tr.dataset.id); if (p) edit(p); };
      $('#pall').onchange = (e) => { for (const p of match().slice(0, shown)) { if (e.target.checked) chosen.add(String(p.id)); else chosen.delete(String(p.id)); } draw(); };
      $('#pbx').onclick = () => { chosen.clear(); draw(); };
      $('#pbon').onclick = async () => {
        const btn = $('#pbon'); if (btn.disabled) return;
        const pick = rows.filter((p) => chosen.has(String(p.id)));
        const off = pick.filter((p) => !p.active || p.newFromTally);
        if (!off.length) { toast('All the selected products are already on.', 4000); return; }
        const shownNames = off.slice(0, 15);
        const yes = await confirmDialog(`Switch on ${N(off.length)} product${off.length === 1 ? '' : 's'}?`, `<p>They become <b>Active</b>: members earn points when they scan them. Show in app is not changed.</p>
          <ul class="pv-list">${shownNames.map((p) => `<li><span>${esc(p.name)}</span><span class="mono small muted">${esc(p.code || '')}</span></li>`).join('')}</ul>
          ${off.length > shownNames.length ? `<p class="small muted">and ${N(off.length - shownNames.length)} more</p>` : ''}${pick.length > off.length ? `<p class="small muted">${N(pick.length - off.length)} selected product${pick.length - off.length === 1 ? ' is' : 's are'} already on.</p>` : ''}`,
        { okText: `Yes, switch on ${N(off.length)}` });
        if (!yes) return;
        btn.disabled = true; $('#pbx').disabled = true;
        let done = 0; const bad = [];
        const queue = [...off];
        const worker = async () => { for (let p = queue.shift(); p; p = queue.shift()) {
          try { await api(`/api/admin/products/simple/${p.id}`, { active: 'Yes' }); p.active = 1; p.newFromTally = 0; chosen.delete(String(p.id)); done++; }
          catch (err) { bad.push(`${p.name}: ${err.message}`); }
          btn.textContent = `Switching on… ${done + bad.length} of ${off.length}`;
        } };
        await Promise.all([worker(), worker(), worker()]);
        btn.disabled = false; $('#pbx').disabled = false;
        toast(bad.length ? `Switched on ${done}. ${bad.length} failed: ${bad[0]}` : `Switched on ${done} product${done === 1 ? '' : 's'}`, bad.length ? 8000 : 4000);
        draw();
      };
      $('#pb').addEventListener('click', (e) => { if (e.target.closest('.tg, .sel')) return; const tr = e.target.closest('tr[data-id]'); if (tr) openRow(tr); });
      $('#pb').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('tr[data-id]')) openRow(e.target); });

      // ---------- the edit form (also Add product) ----------
      function edit(p) {
        const blank = { code: '', name: '', group: '', subGroup: '', groupId: null, subGroupId: null, price: null, retailerPts: '', electricianPts: '', warranty: '', guarantee: '', active: 1, inApp: 1 };
        const v = p || blank;
        const subOpts = (gid, sel) => `<option value="">—</option>${subsOf(gid).map((g) => `<option ${g.id === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`;
        dialog(p ? p.name : 'Add product', `<div class="two pf">
            <label>Product code<input data-f="code" value="${esc(v.code)}" maxlength="${p && !p.itemCode ? 200 : 30}" ${p ? '' : 'placeholder="e.g. 45008"'}></label>
            <label>Product name<input data-f="name" value="${esc(v.name)}" maxlength="120"></label>
            <label>Group<select data-f="group"><option value="">—</option>${tops.map((g) => `<option value="${g.id}" ${g.id === v.groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select></label>
            <label>Sub-group<select data-f="subGroup">${subOpts(v.groupId, v.subGroupId)}</select></label>
            <label>Retailer points<input data-f="retailerPts" inputmode="numeric" value="${v.retailerPts}"></label>
            <label>Electrician points<input data-f="electricianPts" inputmode="numeric" value="${v.electricianPts}"></label>
            <label>Guarantee (months)<input data-f="guarantee" inputmode="numeric" value="${v.guarantee ?? ''}" title="Piece-to-piece replacement"></label>
            <label>Warranty (months)<input data-f="warranty" inputmode="numeric" value="${v.warranty}" title="Repair"></label>
            <label>Price (₹)<input data-f="price" inputmode="decimal" value="${v.price ?? ''}"></label>
          </div>
          <div class="pf-tg"><label class="check"><span class="tg"><input type="checkbox" data-f="active" ${v.active ? 'checked' : ''}><span></span></span>Active</label>
          <label class="check"><span class="tg"><input type="checkbox" data-f="inApp" ${v.inApp ? 'checked' : ''}><span></span></span>Show in app</label></div>
          ${p ? '<p class="small muted">Points, guarantee and warranty show what this product gets now (its own, or its group&rsquo;s). Guarantee = piece-to-piece replacement; warranty = repair. Empty the guarantee to make it follow its group again. Codes, batches and scans stay with it.</p>' : ''}`, {
          okText: p ? 'Save' : 'Add product',
          wire: (el) => {
            for (const k of ['retailerPts', 'electricianPts', 'warranty', 'guarantee']) { const i = $(`[data-f=${k}]`, el); i.dataset.was = i.value; }
            const gs = $('[data-f=group]', el), ss = $('[data-f=subGroup]', el);
            gs.onchange = () => { ss.innerHTML = subOpts(+gs.value || null, null); };
          },
          ok: async (el) => {
            const f = (k) => $(`[data-f=${k}]`, el);
            const changed = (k) => { const i = f(k); return !p || i.value.trim() !== String(i.dataset.was ?? '').trim() ? i.value : ''; };
            const gName = tops.find((g) => String(g.id) === f('group').value)?.name || '';
            const body = { code: f('code').value, name: f('name').value, group: gName, subGroup: f('subGroup').value,
              price: f('price').value, retailerPts: changed('retailerPts'), electricianPts: changed('electricianPts'), warranty: changed('warranty'),
              active: f('active').checked ? 'Yes' : 'No', inApp: f('inApp').checked ? 'Yes' : 'No' };
            if (!p && !body.code.trim()) throw new Error('Type the product code.');
            if (!body.name.trim()) throw new Error('Type the product name.');
            // The guarantee is not in the Excel format: it is saved on the product itself, only when changed (empty = follow the group).
            const gt = changed('guarantee'), gtTouched = !p ? gt.trim() !== '' : f('guarantee').value.trim() !== String(f('guarantee').dataset.was ?? '').trim();
            if (gtTouched && gt.trim() !== '' && !/^\d+$/.test(gt.trim())) throw new Error('Guarantee: whole months only, e.g. 24.');
            const r = await api(p ? `/api/admin/products/simple/${p.id}` : '/api/admin/products/simple', body);
            const pid = p ? p.id : r?.id;
            if (gtTouched && pid) await api(`/api/admin/products/${pid}`, { guaranteeMonths: gt.trim() });
            toast(p ? 'Saved' : 'Product added'); route();
          },
        });
      }
      $('#padd').onclick = () => edit(null);

      $('#pimp').onclick = () => {
        $('#imp').innerHTML = `<div class="card imp"><div class="row"><div class="grow"><b>Import products</b>
          <div class="small muted">Use the Excel file from Export, or the blank template: ${esc('Product code, Product name, Group, Sub-group, Price, Retailer points, Electrician points, Warranty months, Active, Show in app')}. Rows are matched by Product code. A blank cell changes nothing, and nothing is ever deleted. A group must already be on the Groups page.</div></div>
          <a class="btn ghost small" href="/api/admin/products/template.xlsx">${ic('download')}Download blank template</a></div>
          <div class="tools"><input type="file" id="impf" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"><button class="btn small" id="impgo">Preview</button><button class="btn ghost small" id="impx">Close</button></div><div id="impr"></div></div>`;
        $('#impx').onclick = () => { $('#imp').innerHTML = ''; };
        $('#impgo').onclick = async () => {
          const file = $('#impf').files[0];
          if (!file) { toast('Pick the Excel file first.'); return; }
          $('#impr').innerHTML = '<p class="muted">Reading the file…</p>';
          try { showPreview(file, await api('/api/admin/products/import/preview', undefined, { raw: new Blob([file], { type: 'application/octet-stream' }) })); }
          catch (e) { $('#impr').innerHTML = `<p class="bad-t">${esc(e.message)}</p>`; }
        };
      };
      function showPreview(file, pv) {
        const c = pv.counts, by = (k) => pv.rows.filter((r) => r.kind === k);
        const diffs = (r) => (r.diffs || []).map((x) => `<span class="df"><b>${esc(x.field)}</b> ${x.from === '' ? '' : `${esc(x.from)} → `}${esc(x.to)}</span>`).join('');
        const tbl = (rows, head, f) => (rows.length ? `<div class="tw"><table class="t"><thead><tr>${head.map((x) => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 300).map(f).join('')}</tbody></table></div>${rows.length > 300 ? `<p class="small muted">and ${N(rows.length - 300)} more</p>` : ''}` : '');
        const go = c.new + c.changed;
        $('#impr').innerHTML = `<div class="imp-k"><span class="chip ok">${N(c.new)} new</span><span class="chip wire">${N(c.changed)} changed</span><span class="chip ${c.errors ? 'bad' : ''}">${N(c.errors)} errors</span><span class="chip ghost">${N(c.same)} unchanged</span><span class="small muted">${esc(file.name)} · ${N(c.rows)} rows</span></div>` +
          (c.errors ? `<h4>Errors (these rows are skipped)</h4>${tbl(by('error'), ['Row', 'Product code', 'Reason'], (r) => `<tr><td class="num">${r.row}</td><td class="mono">${esc(r.code) || '—'}</td><td>${esc(r.reason)}</td></tr>`)}` : '') +
          (c.changed ? `<h4>Changed</h4>${tbl(by('changed'), ['Row', 'Product code', 'Product', 'What changes'], (r) => `<tr><td class="num">${r.row}</td><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td class="dfs">${diffs(r)}</td></tr>`)}` : '') +
          (c.new ? `<h4>New</h4>${tbl(by('new'), ['Row', 'Product code', 'Product', 'Fields'], (r) => `<tr><td class="num">${r.row}</td><td class="mono">${esc(r.code)}</td><td>${esc(r.name)}</td><td class="dfs">${diffs(r)}</td></tr>`)}` : '') +
          `<div class="tools"><button class="btn" id="impok" ${go ? '' : 'disabled'}>Apply ${N(c.new)} new and ${N(c.changed)} changed</button>${c.errors ? '<span class="small muted">Rows with errors are skipped. Fix them in the file and import again.</span>' : ''}</div>`;
        const ok = $('#impok');
        if (ok) ok.onclick = async () => {
          ok.disabled = true;
          try {
            const r = await api(`/api/admin/products/import/apply?file=${encodeURIComponent(file.name)}`, undefined, { raw: new Blob([file], { type: 'application/octet-stream' }) });
            toast(`Imported: ${r.new} new, ${r.changed} changed${r.errors ? `, ${r.errors} skipped` : ''}`, 4000); route();
          } catch (e) { ok.disabled = false; toast(e.message, 5000); }
        };
      }
    },
  };
}
