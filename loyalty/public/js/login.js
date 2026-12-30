// Sign in (design board "SignIn"): the purple band with the language switch, then a sheet
// with the phone and the code. No account on the number: on to the join form, with the
// checked number and code kept for this tab only (the code is used up when the form is sent).
import { $, session, esc, tr, lang, setLang, logo, SHOP_APP, embedded, bar, inShopApp, APP_START } from './app.js';
import { mountOtp } from './auth.js';

const { user } = await session();
const qs = new URLSearchParams(location.search);
const next = qs.get('next');
const safe = (n) => (n && /^\/(?![\/\\])/.test(n) && !n.includes('//') ? n : null);
const go = (u) => { location.href = safe(next) || (u.role === 'admin' || u.role === 'godown' ? '/admin' : u.status === 'pending' || u.status === 'rejected' ? '/pending' : '/'); };

const T = {
  en: { head: 'Scan %BRAND% products. Get paid to UPI.', sub: 'Every genuine product you fit adds money to your meter.', newHere: 'New electrician?', join: 'Join %APP% Loyalty',
    shop: 'Shop owner?', shopApp: 'Use the %APP% shop app', shopIn: 'Open the shop side', lang: 'App language' },
  hi: { head: '%BRAND% प्रोडक्ट स्कैन करें, पैसे सीधे UPI में।', sub: 'हर असली प्रोडक्ट जो आप लगाते हैं, आपके मीटर में पैसे जोड़ता है।', newHere: 'नए इलेक्ट्रीशियन?', join: '%APP% Loyalty से जुड़ें',
    shop: 'दुकानदार?', shopApp: '%APP% shop ऐप खोलें', shopIn: 'दुकान वाला हिस्सा खोलें', lang: 'ऐप की भाषा' },
};

if (user) go(user);
else if (embedded()) {
  // Inside the Retailer app the shop signs in from there; keep the plain box for staff and stockists.
  bar(null);
  $('#app').innerHTML = '<div class="card" id="box"></div>';
  mountOtp($('#box'), { onDone: go });
} else {
  document.body.classList.add('fam', 'f-signin');
  $('#app').classList.remove('wrap');
  const draw = () => {
    const t = tr(T);
    $('#app').innerHTML = `<section class="f-sband">
      <div class="f-sband-top"><span class="f-logo">${logo()}</span>
        <div class="f-lang" role="group" aria-label="${t.lang}"><button type="button" data-l="hi" lang="hi" aria-pressed="${lang() === 'hi'}">हिंदी</button><button type="button" data-l="en" lang="en" aria-pressed="${lang() === 'en'}">English</button></div></div>
      <h1>${t.head}</h1><p>${t.sub}</p></section>
      <section class="f-sheet"><div id="box"></div>
        <p class="f-joinline">${t.newHere} <a href="/join${qs.get('ref') ? `?ref=${encodeURIComponent(qs.get('ref'))}` : ''}">${t.join}</a></p>
        <p class="f-shopline">${t.shop} ${inShopApp() ? `<a href="${esc(APP_START)}?pick=shop">${t.shopIn}</a>` : `<a href="${esc(SHOP_APP)}">${t.shopApp}</a>`}</p></section>`;
    $('.f-lang').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b || b.getAttribute('aria-pressed') === 'true') return; setLang(b.dataset.l); otp.stop(); draw(); };
    const otp = mountOtp($('#box'), {
      onDone: go,
      onNoAccount: (phone, code) => {
        try { sessionStorage.setItem('loy.join', JSON.stringify({ phone, otp: code, at: Date.now() })); } catch { /* private mode: the join page asks again */ }
        const ref = qs.get('ref');
        location.href = `/join${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`;
      },
    });
  };
  draw();
}
