import { api, esc, icon, toast, me } from './app.js';

let box = null, pushed = false, seq = 0;
const money = (n) => { const v = Number(n) || 0; return `₹${v.toLocaleString('en-IN', Number.isInteger(v) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const span = (m) => (m % 12 === 0 ? `${m / 12} year${m === 12 ? '' : 's'}` : `${m} months`);
const shopRole = (u) => ['retailer', 'partner', 'stockist'].includes(u?.role);

function cover(c) {
  if (!c || c.kind === 'none') return { big: 'None', label: 'Guarantee or warranty', line: 'This product has no guarantee or warranty.' };
  if (c.kind === 'guarantee') return { big: span(c.guarantee), label: 'Guarantee', line: `Faulty within ${span(c.guarantee)}? The customer gets a new piece.` };
  if (c.kind === 'warranty') return { big: span(c.warranty), label: 'Warranty', line: `Faulty within ${span(c.warranty)}? %FIRM% repairs it.` };
  return { big: span(c.guarantee), label: 'Guarantee', line: `A new piece within ${span(c.guarantee)}, then repair till ${span(c.warranty)}.`, more: `+ ${span(c.warranty)} warranty` };
}

export async function openProduct(ref = {}, { restore = false } = {}) {
  const my = ++seq;
  if (restore) pushed = true;
  if (!box) mount(ref);
  else if (pushed) history.replaceState({ ...(history.state || {}), pd: { id: ref.id || '', code: ref.code || '', unit: ref.unit || '' } }, '');
  box.querySelector('.pd-tt').textContent = ref.name || '';
  box.querySelector('.pd-scroll').innerHTML = `<div class="pd-stage pd-wait" aria-hidden="true"></div><div class="pd-body"><p class="pd-fam">&nbsp;</p><h2 class="pd-name">${esc(ref.name || 'Loading…')}</h2><p class="muted">Loading…</p></div>`;
  box.querySelector('.pd-foot').innerHTML = '';
  box.querySelector('.pd-scroll').scrollTop = 0;
  const q = ref.id ? `/api/product/${encodeURIComponent(ref.id)}` : ref.code ? `/api/product?code=${encodeURIComponent(ref.code)}` : `/api/product?unit=${encodeURIComponent(ref.unit || '')}`;
  try {
    const [{ product: p }, who] = await Promise.all([api(q), me().catch(() => ({}))]);
    if (my !== seq || !box) return;
    draw(p, who?.user || null);
  } catch (e) {
    if (my !== seq || !box) return;
    box.querySelector('.pd-scroll').innerHTML = `<div class="pd-body"><h2 class="pd-name">${esc(ref.name || 'Product')}</h2><div class="err" role="alert">${esc(e.message || e)}</div><button type="button" class="btn ghost" data-pd-close>Close</button></div>`;
  }
}

function mount(ref) {
  box = document.createElement('div');
  box.className = 'pd';
  box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', 'Product');
  box.innerHTML = `<div class="pd-top"><button type="button" class="pd-x" data-pd-close aria-label="Close">${icon('back')}</button><b class="pd-tt"></b><span class="pd-sp"></span></div>
    <div class="pd-scroll"></div><div class="pd-foot"></div>`;
  document.body.append(box);
  document.documentElement.classList.add('pd-open');
  requestAnimationFrame(() => box.classList.add('in'));
  if (!pushed) { history.pushState({ ...(history.state || {}), pd: { id: ref.id || '', code: ref.code || '', unit: ref.unit || '' } }, ''); pushed = true; }
  box.addEventListener('click', onClick);
  box.querySelector('.pd-scroll').addEventListener('scroll', onScroll, { passive: true });
  addEventListener('keydown', onKey);
  box.querySelector('.pd-x').focus({ preventScroll: true });
}

function unmount() {
  if (!box) return;
  const b = box; box = null; seq++;
  removeEventListener('keydown', onKey);
  b.classList.remove('in'); b.classList.add('out');
  document.documentElement.classList.remove('pd-open');
  setTimeout(() => b.remove(), 220);
}
// Closing goes through history, so the phone's back button and the arrow do the same thing.
export function closeProduct() { if (pushed) history.back(); else unmount(); }
addEventListener('popstate', () => {
  if (zoomEl) { zoomEl.remove(); zoomEl = null; return; }
  if (box && pushed && !history.state?.pd) { pushed = false; unmount(); }
});
const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); if (zoomEl) history.back(); else closeProduct(); } };
const onScroll = (e) => box?.classList.toggle('scrolled', e.target.scrollTop > 160);

function onClick(e) {
  if (e.target.closest('[data-pd-close]')) { e.preventDefault(); closeProduct(); return; }
  const copy = e.target.closest('[data-copy]');
  if (copy) { copyText(copy.dataset.copy); return; }
  const th = e.target.closest('[data-go]');
  if (th) { const t = box.querySelector('.pd-track'); const i = +th.dataset.go; t.scrollTo({ left: i * t.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); return; }
  const pic = e.target.closest('.pd-track img');
  if (pic) { zoom(+pic.dataset.i); return; }
  const sib = e.target.closest('[data-sib]');
  if (sib) { e.preventDefault(); e.stopPropagation(); openProduct({ id: sib.dataset.sib, name: sib.dataset.name }); }
}

async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast(`Code ${t} copied`); }
  catch { toast(`Code ${t}`); }
}

let photos = [];
function draw(p, user) {
  photos = p.photos || [];
  box.setAttribute('aria-label', p.name);
  box.querySelector('.pd-tt').textContent = p.name;
  const shop = shopRole(user) || ['admin', 'godown'].includes(user?.role);
  const c = cover(p.cover);
  const pts = p.points || {};
  const tone = photos[0]?.tone || '';
  const facts = [];
  if (pts.mine != null) facts.push(`<div class="pd-fact pd-pts"><b>${pts.mine > 0 ? money(pts.mine) : '₹0'}</b><span>${pts.mine > 0 ? 'You get a scan' : 'No points on this'}</span>${pts.bonus > 0 ? `<small class="pd-bonus">${icon('bolt')}+${money(pts.bonus)} now · ${esc(pts.bonusNames.join(', '))}</small>` : ''}</div>`);
  if (p.rlp != null) facts.push(`<div class="pd-fact"><b>${money(p.rlp)}</b><span>RLP${p.unit ? ` · a ${esc(p.unit.replace(/\.$/, ''))}` : ''}</span></div>`);
  facts.push(`<div class="pd-fact${p.cover?.kind === 'none' ? ' pd-dim' : ''}"><b>${esc(c.big)}</b><span>${esc(c.label)}</span>${c.more ? `<small>${esc(c.more)}</small>` : ''}</div>`);
  if (shop && pts.electrician != null && pts.who !== 'electrician') facts.push(`<div class="pd-fact"><b>${money(pts.electrician || 0)}</b><span>Electrician gets a scan</span></div>`);
  if (!shop && pts.mine == null) facts.push(`<div class="pd-fact"><b class="pd-code-b">${esc(p.code || '—')}</b><span>Item code</span></div>`);

  const stage = photos.length ? `<div class="pd-stage"${tone ? ` style="--tone:${esc(tone)}"` : ''}>
      <div class="pd-track" tabindex="0" aria-label="Photos, ${photos.length}">${photos.map((ph, i) => `<img src="${esc(ph.src)}" alt="${esc(p.name)}, photo ${i + 1} of ${photos.length}" data-i="${i}" ${i ? 'loading="lazy"' : ''} decoding="async" class="${ph.cut ? 'cut' : ''}" draggable="false">`).join('')}</div>
      ${photos.length > 1 ? `<span class="pd-count" aria-hidden="true"><b>1</b> / ${photos.length}</span>` : ''}
      ${p.models?.length ? `<a class="pd-3d" href="/view3d?id=${p.id}">${icon('cube')}<span>Turn it in 3D</span></a>` : ''}
    </div>
    ${photos.length > 1 ? `<div class="pd-thumbs" role="list">${photos.map((ph, i) => `<button type="button" role="listitem" data-go="${i}" class="${i ? '' : 'on'}" aria-label="Photo ${i + 1}"><img src="${esc(ph.src)}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>` : ''}`
    : `<div class="pd-stage pd-none"><span>${esc((p.name || 'S').slice(0, 1))}</span></div>`;

  box.querySelector('.pd-scroll').innerHTML = `${stage}
    <div class="pd-body">
      <p class="pd-fam">${esc([p.family, p.series].filter(Boolean).join(' · '))}</p>
      <h2 class="pd-name">${esc(p.name)}</h2>
      ${p.code ? `<button type="button" class="pd-code" data-copy="${esc(p.code)}" aria-label="Item code ${esc(p.code)}, copy">${icon('tag')}<span>Code <b>${esc(p.code)}</b></span>${icon('copy')}</button>` : ''}
      ${!p.sold ? '<p class="note">Not in the app list now: no points are paid on it.</p>' : ''}
      <div class="pd-facts">${facts.join('')}</div>
      <p class="pd-line">${icon('shield')}<span>${esc(c.line)}</span></p>
      ${p.siblings?.length ? `<h3 class="pd-h">Other sizes and colours</h3><div class="pd-sibs">${p.siblings.map((s) => `<button type="button" data-sib="${s.id}" data-name="${esc(s.name)}"><b>${esc(s.chip || s.name)}</b><span>${esc(s.code)}</span></button>`).join('')}</div>` : ''}
      ${p.howTo || p.video ? `<h3 class="pd-h">How to fit</h3>${p.howTo ? `<p class="pd-how">${esc(p.howTo)}</p>` : ''}${p.video ? `<a class="pd-link" href="${esc(p.video)}" target="_blank" rel="noopener noreferrer">${icon('play')}<span>Watch the video</span>${icon('out')}</a>` : ''}` : ''}
      ${p.docs?.length ? `<h3 class="pd-h">Catalogues</h3>${p.docs.map((x) => `<a class="pd-link" href="${esc(x.url)}" target="_blank" rel="noopener">${icon(x.kind === 'video' ? 'play' : 'file')}<span>${esc(x.title)}</span>${icon('out')}</a>`).join('')}` : ''}
      ${p.site ? `<a class="pd-link pd-site" href="${esc(p.site)}" target="_blank" rel="noopener">${icon('globe')}<span><b>See our website</b><small>${esc(p.site.replace(/^https?:\/\/(www\.)?/, ''))}</small></span>${icon('out')}</a>` : ''}
    </div>`;
  const sellLink = shopRole(user) && user.role !== 'stockist' && user.status === 'approved';
  box.querySelector('.pd-foot').innerHTML = sellLink ? `<a class="btn withic" href="/scan?mode=sell">${icon('scan')}<span>Scan to sell</span></a>`
    : user?.role === 'electrician' ? `<a class="btn withic" href="/scan">${icon('scan')}<span>Scan to earn</span></a>` : '';
  box.classList.toggle('has-foot', !!box.querySelector('.pd-foot a'));
  const t = box.querySelector('.pd-track');
  if (t && photos.length > 1) {
    let raf = 0;
    t.addEventListener('scroll', () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
        const n = box?.querySelector('.pd-count b'); if (n) n.textContent = String(i + 1);
        box?.querySelectorAll('.pd-thumbs button').forEach((b, k) => b.classList.toggle('on', k === i));
        box?.querySelector('.pd-thumbs button.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    }, { passive: true });
  }
}

// A photo full screen: swipe through the big ones; back, the cross or Escape closes it.
let zoomEl = null;
function zoom(i) {
  if (!photos.length) return;
  zoomEl = document.createElement('div');
  zoomEl.className = 'pd-zoom';
  zoomEl.setAttribute('role', 'dialog'); zoomEl.setAttribute('aria-label', 'Photos');
  zoomEl.innerHTML = `<button type="button" class="pd-zx" aria-label="Close">${icon('x')}</button><div class="pd-ztrack">${photos.map((ph) => `<div><img src="${esc(ph.big || ph.src)}" alt="" decoding="async"></div>`).join('')}</div>`;
  document.body.append(zoomEl);
  history.pushState({ ...(history.state || {}), pdz: 1 }, '');
  const tr = zoomEl.querySelector('.pd-ztrack');
  requestAnimationFrame(() => { tr.scrollLeft = i * tr.clientWidth; });
  zoomEl.querySelector('.pd-zx').onclick = () => history.back();
}

