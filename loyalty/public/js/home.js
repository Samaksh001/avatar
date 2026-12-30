import { tapProduct, $, session, bar, icon, rupees, api, esc, isSeller, EARNERS, dateText, embedded, SHOP_APP, isElec, tr, rollMoney, startRoll, dayText, timeText, sameDay, istMonth, art, pullToRefresh, inShopApp, APP_START, lang } from './app.js';
import { scanState } from './fam.js';

const { user, rules = {} } = await session();
// Words for the shop home boost cards (declared before the page draws, which happens at load).
const SHOP_BOOST_T = { boostsHead: 'Extra points', boostLive: 'Live now', boostFrom: (d) => `From ${d}`, boostTill: (d) => `till ${d}` };
// Joined but not approved yet (or sent back): the pending screen says what happens next.
if (user && EARNERS.includes(user.role) && ['pending', 'rejected'].includes(user.status)) { location.replace('/pending'); await new Promise(() => {}); }
// The electrician app has no public home: sign in or join first (customers check a box from its QR, /q/…).
if (!user) { location.replace('/login'); await new Promise(() => {}); }

if (isElec(user)) electricianHome();
else if (['retailer', 'partner'].includes(user.role) && !embedded()) toShopApp();
else shopHome();
pullToRefresh();

// ---------- the electrician's home (design board "Main") ----------
function electricianHome() {
  bar(user, { fam: true });
  const t = tr({
    en: { hello: 'Namaste', rank: (n) => `#${n} this month`, bell: 'Messages from %FIRM%', ready: 'Ready to cash out', cashout: 'Cash out', onway: 'On the way', month: 'This month', scans: 'scans', quick: 'Quick actions',
      tiles: ['Cash out', 'Gift store', 'Top 30', 'Badges', 'Points list', 'Catalogue', 'Where to buy', 'Help'],
      scheme: 'Scheme', notice: 'From %FIRM%', boostLive: 'Live now', boostFrom: (d) => `From ${d}`, boostTill: (d) => `till ${d}`, boostsHead: 'Extra points', badgeCard: (b) => `Next badge: ${b}`, badgeLeft: (n) => `${n} more to get it`, allBadges: 'You have every badge', earnMore: 'Earn more on these', seeAll: 'See all', perScan: 'a scan',
      recent: 'Recent scans', added: 'Added', hold: 'On hold', paid: 'Paid', asked: 'Asked', stopped: 'Stopped', gift: 'Gift', readyOn: (d) => `ready ${d}`, frees: (d) => `frees ${d}`, freesSale: 'frees when the shop records the sale', noScans: 'No scans yet. Scan the code on a %BRAND% box you fit.',
      invite: 'Bring a friend', inviteSub: 'You both earn once your friend starts scanning', share: 'Share', shareText: (c) => `Join %APP% Loyalty and get paid to UPI for every %BRAND% product you fit. Use my invite code ${c}: `, paused: 'Your account is paused. Call %FIRM% to know why.', call: 'Call %FIRM%', today: 'today' },
    hi: { hello: 'नमस्ते', rank: (n) => `इस महीने #${n}`, bell: '%FIRM% के संदेश', ready: 'निकालने को तैयार', cashout: 'पैसे निकालें', onway: 'आने वाले', month: 'इस महीने', scans: 'स्कैन', quick: 'काम',
      tiles: ['पैसे निकालें', 'गिफ्ट स्टोर', 'टॉप 30', 'बैज', 'पॉइंट लिस्ट', 'कैटलॉग', 'कहाँ मिलेगा', 'मदद'],
      scheme: 'स्कीम', notice: '%FIRM% से', boostLive: 'अभी चालू', boostFrom: (d) => `${d} से`, boostTill: (d) => `${d} तक`, boostsHead: 'ज़्यादा पॉइंट', badgeCard: (b) => `अगला बैज: ${b}`, badgeLeft: (n) => `बस ${n} और`, allBadges: 'आपके पास सारे बैज हैं', earnMore: 'इन पर ज़्यादा कमाएँ', seeAll: 'सब देखें', perScan: 'प्रति स्कैन',
      recent: 'हाल के स्कैन', added: 'जुड़ा', hold: 'रुका है', paid: 'मिल गया', asked: 'माँगा', stopped: 'रुका', gift: 'गिफ्ट', readyOn: (d) => `${d} को तैयार`, frees: (d) => `${d} को खुलेगा`, freesSale: 'दुकान बिक्री दर्ज करे, तब खुलेगा', noScans: 'अभी कोई स्कैन नहीं। जो %BRAND% बॉक्स लगाएँ, उसका कोड स्कैन करें।',
      invite: 'दोस्त को जोड़ें', inviteSub: 'दोस्त स्कैन शुरू करे, तो दोनों कमाएँ', share: 'भेजें', shareText: (c) => `%APP% Loyalty से जुड़ें, हर %BRAND% प्रोडक्ट लगाने पर UPI में पैसे पाएँ। मेरा इनवाइट कोड ${c}: `, paused: 'आपका खाता अभी रुका है। वजह जानने के लिए %FIRM% को कॉल करें।', call: '%FIRM% को कॉल करें', today: 'आज' },
  });
  document.body.classList.add('fam-home');
  const tiles = [
    ['/me#wallet', 'f-cash', 'ok'], ['/rewards#gifts', 'f-gift', ''], ['/rewards#top', 'f-trophy', 'warn'], ['/rewards#badges', 'f-badge', ''],
    ['/me#calc', 'f-calc', ''], ['/me#catalogue', 'f-book', ''], ['/me#buy', 'f-pin', ''], ['/me#help', 'f-help', ''],
  ];
  $('#app').innerHTML = `<div class="f-page">
  <section class="f-band">
    <div class="f-hi"><div><p class="f-hello">${t.hello}</p><p class="f-name">${esc(user.name || '')}</p><span id="rank"></span></div>
      <a class="f-bell" href="/notices" aria-label="${t.bell}">${icon('f-bell')}<i class="dot" hidden></i></a></div>
    <div class="f-wallet" id="wallet" aria-live="polite">
      <div class="f-wallet-top"><div><p class="f-kicker">${t.ready}</p><div class="f-ready" id="ready">${rollMoney(0)}</div></div>
        <a class="f-pill" href="/me#wallet">${t.cashout}</a></div>
      <div class="f-wallet-grid"><span><span>${t.onway}</span><b id="onway">₹0</b></span><span><span>${t.month}</span><b id="month">₹0</b></span></div>
    </div>
  </section>
  ${user.status === 'blocked' ? `<div class="f-card" style="margin:14px;padding:16px"><b>${t.paused}</b>${rules.officePhone ? `<p><a class="f-more" href="tel:${esc(rules.officePhone)}">${t.call}</a></p>` : ''}</div>` : ''}
  <nav class="f-tiles" aria-label="${t.quick}">${tiles.map(([h, ic, tone], i) => `<a class="f-tile ${tone}" href="${h}"><i>${icon(ic)}</i><span>${t.tiles[i]}</span></a>`).join('')}</nav>
  <div id="boost"></div>
  <div id="scheme"></div>
  <div id="next"></div>
  <section class="f-earn" id="earn" hidden><div class="f-sechead"><h2 class="f-h2">${t.earnMore}</h2><a class="f-more" href="/me#catalogue">${t.seeAll}</a></div><div class="f-prods" id="prods"></div></section>
  <section class="f-recent"><div class="f-sechead"><h2 class="f-h2">${t.recent}</h2><a class="f-more" href="/me#wallet">${t.seeAll}</a></div><ul class="f-list" id="recent"><li class="f-empty">…</li></ul></section>
  ${user.referralCode ? `<section class="f-invite"><span><b>${t.invite}</b><small>${t.inviteSub}</small><code>${esc(user.referralCode)}</code></span><button type="button" id="share">${icon('f-share')}${t.share}</button></section>` : ''}
  </div>`;

  // Unread notices light the bell.
  api('/api/my/notices?count=1').then((r) => { const d = $('.f-bell .dot'); d.hidden = !r.unread; if (r.unread) $('.f-bell').setAttribute('aria-label', `${t.bell} (${r.unread})`); }).catch(() => {});

  const get = (p) => api(p).catch(() => null);
  const [wP, lbP, bdP, catP, bnP, ntP] = ['/api/my/wallet', '/api/my/leaderboard', '/api/my/badges', '/api/my/catalogue', '/api/my/banners', '/api/my/notices'].map(get);

  // Product photos by name (history rows carry the product name only).
  const photoOf = catP.then(async (c) => {
    const byName = new Map((c?.products || []).map((p) => [p.name, p.itemCode]));
    return async (name) => { const code = byName.get(name); return code ? (await art({ itemCode: code })).cut : null; };
  });
  const thumb = (src, name) => (src ? `<img src="${esc(src)}" alt="" loading="lazy">` : `<span class="ph">${esc((name || 'S').slice(0, 1))}</span>`);

  wP.then(async (w) => {
    if (!w) { $('#recent').innerHTML = `<li class="f-empty">${esc(t.noScans)}</li>`; return; }
    $('#ready').innerHTML = rollMoney(w.available); startRoll($('#ready'));
    const coming = (w.pending || 0) + (w.waiting || 0) + (w.held || 0);
    const soon = w.history.filter((h) => h.status === 'pending' && h.release_at).map((h) => h.release_at).sort()[0];
    $('#onway').innerHTML = `${rupees(coming)}${soon ? ` <small>${esc(dayText(soon, true))}</small>` : ''}`;
    const m = istMonth();
    const mine = w.history.filter((h) => istMonth(h.created_at) === m && !['change', 'refund'].includes(h.part));
    const codes = new Set(mine.map((h) => h.code).filter((c) => c && !/^OPENING-/.test(c)));
    const lb = await lbP;
    const earned = lb?.you ? lb.you.points : mine.reduce((s, h) => s + (h.amount || 0), 0);
    $('#month').innerHTML = `${rupees(earned)} <small>· ${codes.size}${w.history.length >= 60 && mine.length === w.history.length ? '+' : ''} ${t.scans}</small>`;

    const rows = w.history.filter((h) => !/^OPENING-/.test(h.code || '')).slice(0, 3);
    if (!rows.length) { $('#recent').innerHTML = `<li class="f-empty">${esc(t.noScans)}</li>`; return; }
    const pic = await photoOf;
    const pics = await Promise.all(rows.map((h) => pic(h.product)));
    $('#recent').innerHTML = rows.map((h, i) => {
      const s = scanState(h, t);
      return `<li${h.code ? ` data-unit="${esc(h.code)}" data-name="${esc(h.product || '')}" tabindex="0" role="button"` : ''}><span class="f-thumb">${thumb(pics[i], h.product)}</span><span class="f-li"><b>${esc(h.product)}</b><span class="${s.why ? 'why' : ''}"><span class="f-chip ${s.tone}">${s.chip}</span> ${esc(s.when)}</span></span><span class="f-amt ${s.amtTone}">${s.amt}</span></li>`;
    }).join('');
  });

  lbP.then((lb) => {
    if (lb?.you?.rank) $('#rank').innerHTML = `<a class="f-rank" href="/rewards#top"><i>${icon('f-crown')}</i>${esc(t.rank(lb.you.rank))}</a>`;
  });

  bdP.then((b) => {
    const list = b?.badges || []; if (!list.length) return;
    const next = list.find((x) => !x.got);
    const pct = next ? Math.max(2, Math.min(100, Math.round(((next.have || 0) / (next.need || 1)) * 100))) : 100;
    $('#next').innerHTML = `<a class="f-next" href="/rewards#badges"><i>${icon('f-badge')}</i><span>
      <span class="f-next-top"><b>${next ? esc(t.badgeCard(next.name)) : t.allBadges}</b>${next ? `<span>${next.have || 0} / ${next.need}</span>` : ''}</span>
      <span class="f-prog"><i style="width:${pct}%"></i></span>${next ? `<span class="f-next-sub">${esc(t.badgeLeft(Math.max(0, next.need - (next.have || 0))))}</span>` : ''}</span></a>`;
  });

  catP.then(async (c) => {
    // c.earn: the best-paying product of each kind (lib/catalogue.mjs earnMore), each with its own picture
    const top = (c?.earn?.length ? c.earn : (c?.products || []).filter((p) => p.points > 0).sort((a, b) => b.points - a.points)).slice(0, 10);
    if (!top.length) return;
    const pics = await Promise.all(top.map((p) => (p.pic ? Promise.resolve(p.pic) : art({ itemCode: p.itemCode }).then((a) => a.cut).catch(() => null))));
    $('#prods').innerHTML = top.map((p, i) => `<a class="f-prod" href="/me#catalogue" ${tapProduct(p, true)}><span class="f-prod-img">${thumb(pics[i], p.name)}</span><span class="f-prod-b"><span>${esc(p.name)}</span><span class="f-per">${rupees(p.points)} ${t.perScan}</span></span></a>`).join('');
    $('#earn').hidden = false;
  });

  showBoosts(t, '/scan');

  // Scheme card: the office's first scheme picture, else its latest notice. No progress bar: schemes carry no target yet.
  Promise.all([bnP, ntP]).then(([bn, nt]) => {
    const s = bn?.rows?.[0];
    const n = nt?.rows?.find((x) => !x.read) || nt?.rows?.[0];
    if (s) {
      const inner = `<span class="f-scheme-t"><span class="f-scheme-tag">${t.scheme}</span><b>${esc(s.title || '')}</b></span><span class="f-scheme-art photo"><img src="${esc(s.image)}" alt="" loading="lazy"></span>`;
      $('#scheme').innerHTML = s.link ? `<a class="f-scheme" href="${esc(s.link)}"${/^https:/.test(s.link) ? ' target="_blank" rel="noopener"' : ''}>${inner}</a>` : `<div class="f-scheme">${inner}</div>`;
    } else if (n) {
      $('#scheme').innerHTML = `<a class="f-scheme" href="/notices"><span class="f-scheme-t"><span class="f-scheme-tag">${t.notice} · ${esc(dayText(n.at))}</span><b>${esc(n.title)}</b>${n.body ? `<p>${esc(n.body)}</p>` : ''}</span><span class="f-scheme-art">${icon('f-bell', 'scheme-ic')}</span></a>`;
    }
  });

  const sh = $('#share');
  if (sh) sh.onclick = async () => {
    const text = t.shareText(user.referralCode), url = `${location.origin}/join?ref=${encodeURIComponent(user.referralCode)}`;
    try { if (navigator.share) { await navigator.share({ text, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    location.href = `https://wa.me/?text=${encodeURIComponent(text + url)}`;
  };
}

// ---------- a shop outside the Retailer app: it has its own app now ----------
function toShopApp() {
  if (inShopApp()) {
    const hi = lang() === 'hi';
    const T = hi
      ? { h: 'यह दुकान का लॉगिन है', p: 'इस फ़ोन पर दुकान के खाते से साइन इन है। दुकान वाले "मेरी दुकान है" से खोलें। इलेक्ट्रीशियन हैं तो साइन आउट करके अपने नंबर से लॉगिन करें।', shop: 'दुकान वाला हिस्सा खोलें', out: 'साइन आउट करें, इलेक्ट्रीशियन लॉगिन', back: 'पहले पेज पर जाएँ' }
      : { h: 'This is a shop login', p: 'This phone is signed in with a shop account. Shops use "I run a shop". If you are an electrician, sign out and sign in with your own number.', shop: 'Open the shop side', out: 'Sign out, sign in as electrician', back: 'Back to the first page' };
    bar(user, { tabs: false });
    $('#app').innerHTML = `<div class="wrap to-shop-app">${icon('shop', 'ic-big')}<h1>${T.h}</h1><p>${T.p}</p>
      <a class="btn" href="${APP_START}?pick=shop">${T.shop}</a>
      <div class="alt"><button type="button" class="linkbtn" id="out">${T.out}</button><a href="${APP_START}?switch=1">${T.back}</a></div></div>`;
    $('#out').onclick = async () => { await api('/api/logout', {}).catch(() => {}); location.href = '/login'; };
    return;
  }
  bar(user, { tabs: false });
  $('#app').innerHTML = `<div class="wrap to-shop-app">${icon('shop', 'ic-big')}<h1>Use the %APP% shop app</h1>
    <p>Shops record sales, check warranties and see their points in the Retailer app. Open it and tap Scan there.<span class="hi">दुकान के लिए %APP% shop ऐप खोलें</span></p>
    <a class="btn" href="${SHOP_APP}">Open the Retailer app</a>
    <div class="alt"><a href="/check">Check a warranty</a><button type="button" class="linkbtn" id="out">Sign out</button></div></div>`;
  $('#out').onclick = async () => { await api('/api/logout', {}).catch(() => {}); location.href = '/login'; };
}

// Boosts (happy hour, a town, a shop, an electrician): the ones running now or starting soon.
function showBoosts(t, href) {
  api('/api/my/boosts').then((r) => {
    const rows = (r?.rows || []).slice(0, 3);
    const box = $('#boost');
    if (!rows.length || !box) return;
    box.innerHTML = `<section class="f-boosts" aria-label="${t.boostsHead}">${rows.map((b) => {
      const tag = b.live ? `${t.boostLive}${b.endsOn ? ` · ${t.boostTill(dayText(b.endsOn))}` : ''}` : t.boostFrom(dayText(b.startsOn));
      const line = [b.on, b.hours, b.days].filter(Boolean).join(' · ');
      return `<a class="f-boost${b.live ? ' live' : ''}" href="${href}"><i>${icon('bolt')}</i><span class="f-boost-t"><span class="f-boost-tag">${esc(tag)}</span><b>${esc(b.what)}</b><span class="f-boost-name">${esc(b.name)}${line ? ` · ${esc(line)}` : ''}</span></span></a>`;
    }).join('')}</section>`;
  }).catch(() => {});
}

function shopHome() {
  bar(user);
  const shop = isSeller(user);
  const stockist = user.role === 'stockist' && user.status === 'approved';
  const owner = shop && !user.staff;
  const office = ['admin', 'godown'].includes(user.role);
  if (shop) return sellerHome(owner);
  $('#app').innerHTML = `<div class="wrap">
  <section class="home-top">
    <h1>${stockist ? 'Receive stock' : '%APP% Loyalty'}</h1>
    <p class="lead">${stockist ? 'Scan each box as it arrives to keep your stock record.' : 'Codes, labels and members are in admin.'}<span class="hi">${stockist ? 'माल प्राप्त करें' : ''}</span></p>
    ${office ? `<a class="btn" href="/admin">${icon('box')}<span>Open admin</span></a>` : `<a class="scan-tile" href="${stockist ? '/scan?mode=stock' : '/scan'}"><span class="qrbox" aria-hidden="true">${icon('scan')}</span>
      <span><b>${stockist ? 'Receive stock' : 'Scan a product'}</b></span><span class="go">${icon('arrow')}</span></a>`}
  </section>
  ${stockist ? '<div id="stock"></div>' : ''}
  <p class="faint small" style="text-align:center;margin-top:26px"><a href="/privacy">How we use your details</a></p></div>`;
  if (stockist) stockistMonth();
}

function sellerHome(owner) {
  const tile = (href, ic, title, line) => `<a class="sh-tile" href="${href}"><span class="sh-tile-ic">${icon(ic)}</span><b>${title}</b><span>${line}</span></a>`;
  $('#app').innerHTML = `<div class="wrap sh">
    ${owner ? `<a class="sh-wallet" id="wal" href="/me#wallet" aria-label="Your wallet"><span class="sh-w-l">Your wallet</span><b class="sh-w-n">…</b><span class="sh-w-s" id="wals"></span>${icon('chev', 'sh-w-go')}</a>` : ''}
    ${user.staff ? `<div class="staff-note">${icon('users')}<span>You are signed in as <b>${esc(user.staff.name)}</b>, staff of ${esc(user.shopName || user.name)}. Points go to the shop.</span></div>` : ''}
    <a class="sh-sell" href="/scan?mode=sell"><span class="sh-sell-ic" aria-hidden="true">${icon('scan')}</span>
      <span class="sh-sell-t"><b>Scan to sell</b><span>Sold a %BRAND% product? Scan its box. The points come to ${owner ? 'your' : 'the shop’s'} wallet.</span></span></a>
    <a class="sh-month" id="month" href="/sales" hidden></a>
    <div id="boost"></div>
    <nav class="sh-tiles" aria-label="Loyalty">
      ${tile('/products', 'book', 'Products', 'Photos, price, points')}
      ${tile('/check', 'shield', 'Warranty check', 'Is a piece still covered?')}
      ${tile('/replacements', 'swap', 'Replacements', 'Faulty pieces to pick up')}
      ${tile('/sales', 'list', 'My sales', 'Every piece you sold')}
      ${owner ? tile('/me#gifts', 'gift', 'Gifts', 'Spend your points') : ''}
      ${owner ? tile('/staff', 'users', 'My staff', 'Who scans for the shop') : ''}
    </nav>
    <p class="faint small" style="text-align:center;margin-top:26px"><a href="/privacy">How we use your details</a></p></div>`;

  showBoosts(SHOP_BOOST_T, '/scan?mode=sell');
  if (owner) {
    api('/api/my/wallet').then((w) => {
      const el = $('#wal'); if (!el) return;
      el.querySelector('.sh-w-n').textContent = rupees(w.available || 0);
      const later = (w.pending || 0) + (w.waiting || 0);
      $('#wals').textContent = later > 0 ? `+ ${rupees(later)} on the way` : 'Ready to use';
    }).catch(() => { const el = $('#wal'); if (el) el.querySelector('.sh-w-n').textContent = 'Open'; });
  }
  api(`/api/my/dashboard?month=${istMonth()}`).then((r) => {
    const el = $('#month'); if (!el || !r) return;
    const pcs = `${r.units} piece${r.units === 1 ? '' : 's'} sold`;
    el.innerHTML = `<span class="sh-m-l">This month</span><span class="sh-m-v"><b>${pcs}</b> · <b>${rupees(r.points)}</b> earned</span>${icon('chev', 'sh-w-go')}`
      + (r.expiring ? `<span class="sh-m-warn">${r.expiring} warrant${r.expiring === 1 ? 'y ends' : 'ies end'} in the next 30 days</span>` : '');
    el.hidden = false;
  }).catch(() => {});
}

function stockistMonth() {
    api('/api/my/stock').then((r) => {
      $('#stock').innerHTML = `<div class="card dash"><div class="dash-head"><b>Stock received</b></div>
        <div class="dash-grid"><a href="/scan?mode=stock"><span class="n">${r.thisMonth}</span><span>This month<span class="hi">इस महीने</span></span></a><a href="/scan?mode=stock"><span class="n">${r.total}</span><span>All time<span class="hi">कुल</span></span></a></div>
        ${r.rows.length ? `<ul class="list slim">${r.rows.slice(0, 5).map((x) => `<li><span class="grow">${esc(x.name)}<span class="muted small"> · ${esc(x.code)}${x.staff ? ` · ${esc(x.staff)}` : ''}</span></span><span class="muted small">${dateText(x.at)}</span></li>`).join('')}</ul>` : '<p class="muted small">Scan the boxes as they arrive. Customers get their warranty from the shop that sells to them.</p>'}</div>`;
    }).catch(() => {});
}
