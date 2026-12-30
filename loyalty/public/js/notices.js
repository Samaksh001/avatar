import { $, session, bar, api, esc, icon, dateText, EARNERS } from './app.js';

const { user } = await session();
if (!user) location.replace('/login?next=/notices');
else if (!EARNERS.includes(user.role)) location.replace('/');
else { bar(user); load(); }

const KIND = { approved: ['ok', 'check'], rejected: ['bad', 'x'] };

async function load() {
  const app = $('#app');
  let r;
  try { r = await api('/api/my/notices'); } catch (e) { app.innerHTML = `<div class="wrap"><div class="err">${esc(e.message)}</div></div>`; return; }
  app.innerHTML = `<div class="wrap"><div class="mode-head"><h1>Notices</h1><p>${r.unread ? `${r.unread} new` : 'All read'}<span class="hi">सूचनाएँ</span></p></div>
    ${r.rows.length ? `<ul class="notices">${r.rows.map((n) => { const [c, i] = KIND[n.kind] || ['', 'bell']; return `<li class="${n.read ? '' : 'new'}" data-id="${n.id}">
      <button type="button" class="n-head" aria-expanded="false"><span class="n-ic ${c}">${icon(i)}</span><span class="grow"><b>${esc(n.title)}</b><span class="small muted">${dateText(n.at)}</span></span>${n.read ? '' : '<i class="n-dot" aria-label="New"></i>'}</button>
      <div class="n-body" hidden>${esc(n.body).replace(/\n/g, '<br>')}</div></li>`; }).join('')}</ul>${r.unread > 1 ? '<p class="center"><button class="linkbtn" id="all">Mark all read</button></p>' : ''}`
      : `<div class="card center"><span class="n-ic big">${icon('bell')}</span><p class="muted">No notices yet. Offers and news from %FIRM% show here.</p></div>`}</div>`;
  app.querySelector('.notices')?.addEventListener('click', async (e) => {
    const h = e.target.closest('.n-head'); if (!h) return;
    const li = h.parentElement, body = li.querySelector('.n-body');
    body.hidden = !body.hidden; h.setAttribute('aria-expanded', String(!body.hidden));
    if (li.classList.contains('new')) {
      li.classList.remove('new'); li.querySelector('.n-dot')?.remove();
      api('/api/my/notices/read', { ids: [+li.dataset.id] }).catch(() => {});
    }
  });
  $('#all')?.addEventListener('click', async () => { await api('/api/my/notices/read', { ids: 'all' }).catch(() => {}); load(); });
  // Opened from a link to one notice: open it.
  const want = new URLSearchParams(location.search).get('id');
  if (want) app.querySelector(`[data-id="${CSS.escape(want)}"] .n-head`)?.click();
}
