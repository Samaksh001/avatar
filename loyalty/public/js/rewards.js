// Rewards (design board "Rewards"): the gift store, this month's top 30 and badges, in one
// screen with pill tabs. Every number comes from the server (/api/my/gifts, /leaderboard, /badges).
import { $, $$, api, esc, rupees, icon, session, bar, famHead, tr, dayText, dateText, showError, pullToRefresh, lang } from './app.js';
import { giftForm, GIFT_ST } from './more.js';

const { user } = await session();
if (!user) { location.replace('/login?next=/rewards'); await new Promise(() => {}); }
if (user.role !== 'electrician') { location.replace('/me'); await new Promise(() => {}); }
if (['pending', 'rejected'].includes(user.status)) { location.replace('/pending'); await new Promise(() => {}); }
bar(user, { fam: true });
pullToRefresh();

const t = tr({
  en: { title: 'Rewards', sub: 'Gifts, monthly top 30 and badges', tabs: ['Gift store', 'Top 30', 'Badges'], giftLede: 'Swap your cash balance for a gift. %FIRM% delivers it to your shop or home.',
    can: 'Can get', more: (n) => `${n} more`, notYet: 'Gifts open once %FIRM% approves your account.', noGifts: 'No gifts yet. %FIRM% will add some soon.', orders: 'My gift orders',
    youAre: (r, m) => `You are ${r}${ord(r)} in ${m}`, notIn: 'Not in the top 30 yet', youPts: (p) => `${p} this month`, toPass: (n, r) => `${n} more to pass #${r}`, top1: 'You are on top. Keep scanning.',
    you: 'You', topNote: 'Counts money earned from genuine scans this month. The list starts fresh on the 1st. Phone numbers are hidden.', nobody: 'Nobody has earned this month yet.',
    badgeNote: 'Only scans that earned money count. Months use India time.', earned: 'Earned', of: (h, n) => `${h} of ${n}` },
  hi: { title: 'इनाम', sub: 'गिफ्ट, महीने के टॉप 30 और बैज', tabs: ['गिफ्ट स्टोर', 'टॉप 30', 'बैज'], giftLede: 'अपने पैसे से गिफ्ट लें। %FIRM% आपकी दुकान या घर पर पहुँचाएगा।',
    can: 'मिल सकता है', more: (n) => `${n} और`, notYet: 'खाता मंज़ूर होने के बाद गिफ्ट खुलेंगे।', noGifts: 'अभी कोई गिफ्ट नहीं। %FIRM% जल्द जोड़ेगा।', orders: 'मेरे गिफ्ट ऑर्डर',
    youAre: (r, m) => `${m} में आप #${r} पर हैं`, notIn: 'अभी टॉप 30 में नहीं', youPts: (p) => `इस महीने ${p}`, toPass: (n, r) => `#${r} से आगे निकलने को ${n} और`, top1: 'आप सबसे आगे हैं। स्कैन करते रहें।',
    you: 'आप', topNote: 'इस महीने असली स्कैन से कमाए पैसे गिने जाते हैं। 1 तारीख से लिस्ट नई शुरू होती है। फ़ोन नंबर छिपे हैं।', nobody: 'इस महीने अभी किसी ने नहीं कमाया।',
    badgeNote: 'सिर्फ़ वही स्कैन गिने जाते हैं जिनसे पैसे मिले।', earned: 'मिला', of: (h, n) => `${h} / ${n}` },
});
function ord(n) { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return s[(v - 20) % 10] || s[v] || s[0]; }

const TABS = ['gifts', 'top', 'badges'];
let gifts = null;
$('#app').innerHTML = `${famHead({ title: t.title, sub: t.sub, back: '/', right: '<span class="f-bal" id="bal" hidden></span>' })}
  <div class="f-seg-wrap"><div class="f-seg" role="tablist" aria-label="${t.title}">${TABS.map((k, i) => `<button type="button" role="tab" data-t="${k}" aria-selected="false">${t.tabs[i]}</button>`).join('')}</div></div>
  <div class="f-page"><div id="pane" class="f-pane" role="tabpanel"></div></div>`;
$('.f-seg').onclick = (e) => { const b = e.target.closest('[data-t]'); if (b) location.hash = b.dataset.t; };

async function route() {
  const k = TABS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'gifts';
  $$('.f-seg [data-t]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.t === k)));
  const pane = $('#pane');
  pane.innerHTML = '<p class="f-empty">…</p>';
  try { await ({ gifts: giftPane, top: topPane, badges: badgePane })[k](pane); }
  catch (e) { pane.innerHTML = ''; showError(pane, e, route); }
}
addEventListener('hashchange', route);
route();
api('/api/my/wallet').then((w) => { const b = $('#bal'); b.textContent = rupees(w.available); b.hidden = false; }).catch(() => {});

const TONES = ['acc', 'warn', 'acc', 'ok'];
async function giftPane(pane) {
  const g = gifts = await api('/api/my/gifts');
  const waiting = g.status !== 'approved';
  pane.innerHTML = `<p class="f-lede">${waiting ? t.notYet : t.giftLede}</p>
    ${g.gifts.length ? `<div class="f-gifts">${g.gifts.map((x, i) => {
      const short = g.available < x.points;
      return `<button type="button" class="f-gift" data-g="${x.id}" ${short || waiting ? 'aria-disabled="true"' : ''}>
        <span class="f-gift-img ${TONES[i % 4]}">${x.photo ? `<img src="${esc(x.photo)}" alt="" loading="lazy">` : icon('f-gift')}</span>
        <span class="f-gift-b"><span class="f-gift-n">${esc(x.name)}</span><span class="f-gift-row"><b>${rupees(x.points)}</b>
        <span class="f-chip ${short ? 'quiet' : 'ok'}">${short ? esc(t.more(rupees(x.points - g.available))) : t.can}</span></span></span></button>`;
    }).join('')}</div>` : `<div class="f-card f-empty">${t.noGifts}</div>`}
    <div id="gform" class="f-gform"></div>
    ${g.orders.length ? `<h2 class="f-h2 f-h2-pad">${t.orders}</h2><ul class="f-list">${g.orders.map((o) => {
      const st = GIFT_ST[o.status] || ['ghost', o.status, ''];
      const tone = o.status === 'dispatched' ? 'ok' : o.status === 'rejected' ? 'bad' : 'warn';
      const line = o.status === 'dispatched' ? `${dateText(o.dispatchedAt)} · ${esc(o.courier)} · ${esc(o.tracking)}` : o.status === 'rejected' ? `${esc(o.note)} · ${st[2]}` : st[2];
      return `<li><span class="f-thumb">${icon('f-gift')}</span><span class="f-li"><b>${esc(o.gift)}</b><span class="why"><span class="f-chip ${tone}">${st[1]}</span> ${o.reference} · ${line}</span></span><span class="f-amt">${rupees(o.points)}</span></li>`;
    }).join('')}</ul>` : ''}`;
  pane.onclick = (e) => {
    const b = e.target.closest('[data-g]'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const x = g.gifts.find((y) => String(y.id) === b.dataset.g);
    giftForm($('#gform'), x, g, async () => { giftPane(pane); api('/api/my/wallet').then((w) => { $('#bal').textContent = rupees(w.available); }).catch(() => {}); });
  };
}

const MEDAL = { 1: 'gold', 2: 'silver', 3: 'bronze' };
const initials = (s) => String(s || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
async function topPane(pane) {
  const r = await api('/api/my/leaderboard');
  const month = new Date(`${r.month}-01T00:00:00`).toLocaleDateString(lang() === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long' });
  const me = r.you || {};
  const above = me.rank > 1 ? r.rows.find((x) => x.rank === me.rank - 1) : null;
  pane.innerHTML = `<div class="f-rankcard"><span class="f-rank-n">${me.rank ? `#${me.rank}` : '–'}</span><span>
      <b>${me.rank ? esc(t.youAre(me.rank, month)) : t.notIn}</b>
      <span>${esc(t.youPts(rupees(me.points)))}${me.rank === 1 ? ` · ${t.top1}` : above ? ` · ${esc(t.toPass(rupees(above.points - me.points + 1), above.rank))}` : ''}</span></span></div>
    <ol class="f-list f-top">${r.rows.map((x) => `<li class="${x.you ? 'you' : ''} ${MEDAL[x.rank] || ''}"><span class="f-top-r">${x.rank}</span><span class="f-av">${esc(initials(x.name))}</span>
      <span class="f-li"><b>${x.you ? t.you : esc(x.name)}</b><span>${esc(x.town || '')}</span></span><span class="f-amt">${rupees(x.points)}</span></li>`).join('') || `<li class="f-empty">${t.nobody}</li>`}</ol>
    <p class="f-note">${t.topNote}</p>`;
}

async function badgePane(pane) {
  const { badges } = await api('/api/my/badges');
  pane.innerHTML = `<div class="f-badges">${badges.map((b, i) => `<div class="f-bdg ${b.got ? `got ${TONES[(i + 3) % 4]}` : 'locked'}"><span class="f-bdg-ic">${icon(b.got ? 'f-badge' : 'f-lock')}</span>
      <b>${esc(lang() === 'hi' && b.hi ? b.hi : b.name)}</b><span>${b.got ? (b.on ? esc(dayText(b.on)) : t.earned) : esc(t.of(b.have || 0, b.need))}</span></div>`).join('')}</div>
    <p class="f-note">${t.badgeNote}</p>`;
}
