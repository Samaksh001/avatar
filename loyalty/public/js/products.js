import { $, $$, me, bar, api, esc, icon, showError, EARNERS, tapProduct } from './app.js';

const { user } = await me().catch(() => ({ user: null }));
bar(user);
const app = $('#app');
const n = (x) => Math.round(Number(x) || 0).toLocaleString('en-IN');
const money = (v) => `₹${Number(v).toLocaleString('en-IN', Number.isInteger(Number(v)) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const span = (m) => (m % 12 === 0 ? `${m / 12} yr` : `${m} mo`);
const coverChip = (c) => (!c || c.kind === 'none' ? '' : c.kind === 'guarantee' || c.kind === 'both' ? `${span(c.guarantee)} guarantee` : `${span(c.warranty)} warranty`);
const mb = (b) => (!b ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1048576).toFixed(1)} MB`);

if (!user || !EARNERS.includes(user.role)) {
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Products</h1><p>Sign in to see every product with its points.</p></div><a class="btn" href="/login?next=/products">Sign in</a></div>`;
} else {
  const shop = user.role !== 'electrician';
  app.innerHTML = `<div class="wrap prods">
    <div class="mode-head"><h1>Products</h1><p>Tap any product for its photos, 3D, ${shop ? 'RLP, ' : ''}points and cover.</p></div>
    <label class="search prods-q">${icon('search')}<input id="q" type="search" placeholder="Name or item code" aria-label="Search products" enterkeyhint="search" autocomplete="off"></label>
    <div class="choices fam" id="fam" hidden></div>
    <p class="small muted" id="count" aria-live="polite"></p>
    <ul class="prod-list" id="list"><li class="prod-row muted">Loading…</li></ul>
    <div id="docs"></div></div>`;

  let fam = '', timer = 0, seq = 0, first = true;
  const row = (p) => `<li class="prod-row" ${tapProduct(p)}>
      <span class="cat-pic">${p.pic ? `<img src="${esc(p.pic)}" alt="" loading="lazy">` : `<span class="ph">${esc((p.name || 'S').slice(0, 1))}</span>`}</span>
      <span class="prod-t"><b>${esc(p.name)}</b><span>${esc([p.itemCode, p.family].filter(Boolean).join(' · '))}</span>
        ${coverChip(p.cover) ? `<span class="prod-cover">${icon('shield')}${esc(coverChip(p.cover))}</span>` : ''}</span>
      <span class="prod-r">${p.points > 0 ? `<b>${money(p.points)}</b><span>a scan</span>` : '<span class="faint">No points</span>'}${p.rlp ? `<small>RLP ${money(p.rlp)}</small>` : ''}</span>
      ${icon('chev', 'pd-go')}</li>`;

  const draw = (r) => {
    if (first) {
      first = false;
      if (r.families.length > 1) {
        const f = $('#fam'); f.hidden = false;
        f.innerHTML = `<button type="button" data-f="" class="on" aria-pressed="true">All</button>${r.families.map((x) => `<button type="button" data-f="${esc(x.name)}" aria-pressed="false">${esc(x.name)}</button>`).join('')}`;
      }
      const pdfs = r.docs.filter((x) => x.kind === 'pdf'), vids = r.docs.filter((x) => x.kind === 'video');
      $('#docs').innerHTML = `${pdfs.length ? `<h2 class="more-h">PDF catalogues</h2><div class="card flat"><ul class="list">${pdfs.map((x) => `<li><a class="row doc-row" href="${esc(x.url)}" target="_blank" rel="noopener">${icon('file')}<span class="grow"><b>${esc(x.title)}</b><span class="small muted">${esc([x.family, mb(x.bytes)].filter(Boolean).join(' · '))}</span></span>${icon('out')}</a></li>`).join('')}</ul></div>` : ''}
        ${vids.length ? `<h2 class="more-h">Videos</h2><div class="card flat"><ul class="list">${vids.map((x) => `<li><a class="row doc-row" href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${icon('play')}<span class="grow"><b>${esc(x.title)}</b><span class="small muted">${esc(x.family || 'Video')}</span></span>${icon('out')}</a></li>`).join('')}</ul></div>` : ''}`;
    }
    $('#list').innerHTML = r.products.map(row).join('') || '<li class="prod-row empty">No product matches. Try fewer letters or another family.</li>';
    $('#count').textContent = r.total > r.products.length ? `Showing ${n(r.products.length)} of ${n(r.total)}. Search to find the rest.` : `${n(r.total)} product${r.total === 1 ? '' : 's'}`;
  };
  const load = async () => {
    const my = ++seq;
    try {
      const r = await api(`/api/my/catalogue?q=${encodeURIComponent($('#q').value)}&family=${encodeURIComponent(fam)}`);
      if (my === seq) draw(r);
    } catch (e) { if (my === seq) { $('#list').innerHTML = ''; showError($('#list'), e); } }
  };
  load();
  $('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 220); });
  $('#fam').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-f]'); if (!b) return;
    fam = b.dataset.f;
    $$('#fam button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    load();
  });
}
