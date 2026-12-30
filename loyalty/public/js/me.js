// /me. Electricians (app-family look): Passbook (#wallet: cash out, past cash-outs with the
// UTR, every scan with its state), Account (#account), My details (#edit), Where to buy (#buy)
// and the KYC, calculator, catalogue and help pages from more.js. Gifts, badges and the top 30
// live on /rewards. Shops inside the Retailer app keep their wallet; shop staff their own page.
import { $, $$, api, session, bar, esc, rupees, dateText, toast, showError, roleName, icon, EARNERS, SHOPS, isElec, tr, lang, setLang, once, dayText, timeText, sameDay, famHead, tabbar, pullToRefresh, locate, inShopApp, APP_START } from './app.js';
import { MORE, moreList, morePage } from './more.js';
import { scanState } from './fam.js';

const { user, rules = {} } = await session();

// ======================= electrician =======================
const T = {
  en: { passbook: 'Passbook', ready: 'Ready to cash out', more: (a, d) => `${a} more on the way${d ? ` · ready ${d}` : ''}`, holdWhy: (n) => `Each scan's points can be cashed out ${n} days after the scan (a safety check).`, paidTo: 'Paid to', change: 'Change', add: 'Add',
    kycOk: (n) => `KYC checked${n ? ` · ${n}` : ''}`, kycWait: 'KYC under review', kycBad: 'KYC needs a fix', kycNone: 'KYC needed to cash out', noUpi: 'Add your UPI ID', noUpiLine: 'Where %FIRM% sends your money',
    noTax: 'No tax cut on this one.', tax: 'Tax (TDS, 10%) will be cut on this one.', taxWhy: (lim, p) => `Tax (TDS, 10%) is cut only after ${lim} is paid to you in a year. Paid to you this year: ${p}.`,
    cash: (a, to) => `Cash out ${a} ${to}`, toUpi: 'to UPI', toBank: 'to bank', from: (m) => `You can cash out from ${m}. The whole ready amount goes in one payment.`, short: (m, a) => `You can cash out from ${m}. You have ${a} ready.`,
    fixKyc: 'Fix KYC to cash out', finishKyc: 'Finish KYC to cash out', reviewKyc: 'KYC under review', waitApprove: 'Cash out opens once %FIRM% approves your account.',
    cashOnly: (a) => `Cash out ${a}`, kycFirst: 'Tap to fill your KYC first (PAN and UPI). It takes 2 minutes, then your money comes.', kycFixFirst: 'Your KYC needs one fix first. Tap to fix it.', kycCheckNote: '%FIRM% is checking your KYC. Cash out opens once it is approved.',
    asked: (a) => `${a} asked for`, to: (d, w) => `To ${d} · ${w}`, s1: 'Asked for', s1n: (a, w) => `You asked for ${a} · ${w}`, s2: '%FIRM% checks', s2n: 'Your scans and KYC are checked', s2hold: (r) => `On hold: ${r}`,
    s3: (k) => (k === 'bank' ? 'Paid to your bank' : 'Paid to your UPI'), s3n: 'You see the transaction ID (UTR) here', past: 'Past cash-outs', utrEnd: (u) => `UTR ending ${u}`, paidOn: 'Paid', notPaid: 'Not paid · money back in your passbook',
    utrFull: 'Transaction ID (UTR)', utrWhy: 'Match it in your bank or UPI app.', tdsCut: (t, g) => `TDS ${t} cut · you got ${g}`, onHold: 'On hold', checking: 'Being checked',
    every: 'Every scan', none: 'No scans yet. Scan the code on a %BRAND% box you fit and it shows here.', scanNow: 'Scan a product',
    added: 'Added', hold: 'On hold', paid: 'Paid', askedChip: 'Asked', stopped: 'Stopped', gift: 'Gift', readyOn: (d) => `ready ${d}`, frees: (d) => `frees ${d}`, freesSale: 'frees when the shop records the sale',
    account: 'My account', elec: 'Electrician', kyc: 'KYC', aadhaar: 'Aadhaar', pan: 'PAN', upi: 'UPI', bank: 'Bank', notGiven: 'Not given', kycDone: 'Done · cash-out open', kycRev: 'Under review', kycFix: 'Needs a fix', kycStart: 'Not started',
    why: 'Why', fix: 'Fix and send again', start: 'Finish your KYC', appLang: 'App language', upiRow: 'UPI or bank', editRow: 'My details', editNote: 'Name, town, PIN code', giftRow: 'My gift orders', giftNote: 'Track gifts you asked for',
    helpRow: 'Help and complaints', helpNote: 'Missing points, wrong code, payment', callRow: 'Call %FIRM%', callNote: 'Talk to the %FIRM% team', chatRow: 'Ask on WhatsApp', chatNote: 'Questions about points or a product',
    switchRow: 'Switch app', switchNote: 'Shop or electrician', outRow: 'Sign out', outNote: 'You can sign in again with a code', del: 'Delete my data', delNote: 'Removes your name, number, photos and locations. Warranty records stay without your name.', delAsk: 'Delete your details from %FIRM%? This cannot be undone.', what: 'What we keep',
    details: 'My details', name: 'Your name', town: 'Town or city', pin: 'PIN code', upiId: 'UPI ID', upiHint: 'Money for your scans is sent here.', panLbl: 'PAN', panHint: (l) => `Needed once your rewards pass ${l} in a year (TDS).`, panSaved: 'Saved. Type again only to change.',
    offers: 'Send me offers and new products', save: 'Save', saved: 'Saved', buy: 'Where to buy %BRAND%', buySub: 'Shops near you that sell %BRAND%', find: 'Search town or name', map: 'Map', noneFound: 'No distributor matches.',
    near: 'Use my location', nearBusy: 'Finding you…', nearNo: 'Could not get your location. Type your town instead.', stays: 'Your location stays on this phone.',
    townIn: 'Or type a town', townEg: 'e.g. Nagpur', rangeLbl: 'Show shops for', all: 'All', nearYou: 'Nearest to you', nearTown: (x) => `Near ${x}`,
    most: 'Towns with the most %BRAND% shops', noTown: 'No %BRAND% shop in that town yet. Try a nearby town.', noList: 'No shops to show yet. Ask %FIRM% for one near you.', noShops: 'No shop has this range yet. Pick All.',
    shopsN: (n) => `${n} shop${n === 1 ? '' : 's'}`, allShops: (n, x) => `All ${n} shops in ${x}`, moreTowns: (n) => `More towns (${n})`,
    here: 'here', km: (n) => `${n} km`, call: 'Call', dir: 'Directions', dists: '%BRAND% distributors', distsSub: 'Your shop buys from them',
    listOf: (d) => `List updated ${d}`, waMsg: (r) => `Hi, I found your shop in the %APP% app. Do you have %BRAND% ${r ? r.toLowerCase() : 'products'}?`, badUpi: 'A UPI ID looks like name@bank.', badPan: 'A PAN looks like ABCDE1234F.', badPin: 'A PIN code has 6 digits.' },
  hi: { passbook: 'पासबुक', ready: 'निकालने के लिए तैयार', more: (a, d) => `${a} और आ रहे हैं${d ? ` · ${d} को तैयार` : ''}`, holdWhy: (n) => `हर स्कैन के पॉइंट ${n} दिन बाद निकाले जा सकते हैं (सुरक्षा जाँच)।`, paidTo: 'पैसे यहाँ जाएँगे', change: 'बदलें', add: 'जोड़ें',
    kycOk: (n) => `केवाईसी पक्का${n ? ` · ${n}` : ''}`, kycWait: 'केवाईसी की जाँच हो रही है', kycBad: 'केवाईसी में सुधार चाहिए', kycNone: 'पैसे निकालने के लिए केवाईसी चाहिए', noUpi: 'अपना UPI ID जोड़ें', noUpiLine: '%FIRM% आपके पैसे यहाँ भेजेगा',
    noTax: 'इस पर टैक्स नहीं कटेगा।', tax: 'इस पर टैक्स (TDS, 10%) कटेगा।', taxWhy: (lim, p) => `साल में ${lim} से ज़्यादा मिलने पर ही TDS (10%) कटता है। इस साल अब तक: ${p}।`,
    cash: (a, to) => `${a} ${to} निकालें`, toUpi: 'UPI में', toBank: 'बैंक में', from: (m) => `${m} से पैसे निकाल सकते हैं। पूरी तैयार रकम एक बार में जाती है।`, short: (m, a) => `${m} से पैसे निकाल सकते हैं। अभी ${a} तैयार हैं।`,
    fixKyc: 'केवाईसी ठीक करें', finishKyc: 'केवाईसी पूरा करें', reviewKyc: 'केवाईसी की जाँच हो रही है', waitApprove: 'खाता मंज़ूर होने पर पैसे निकाल सकेंगे।',
    cashOnly: (a) => `${a} निकालें`, kycFirst: 'पहले केवाईसी भरें (पैन और UPI), बस 2 मिनट। फिर पैसा आएगा। टैप करें।', kycFixFirst: 'केवाईसी में एक चीज़ ठीक करनी है। टैप करें।', kycCheckNote: '%FIRM% आपका केवाईसी जाँच रहा है। मंज़ूरी के बाद पैसे निकाल सकेंगे।',
    asked: (a) => `${a} माँगे`, to: (d, w) => `${d} · ${w}`, s1: 'माँगा', s1n: (a, w) => `आपने ${a} माँगे · ${w}`, s2: '%FIRM% जाँच रहा है', s2n: 'आपके स्कैन और केवाईसी देखे जा रहे हैं', s2hold: (r) => `रुका है: ${r}`,
    s3: (k) => (k === 'bank' ? 'बैंक में भेजा' : 'UPI में भेजा'), s3n: 'ट्रांज़ैक्शन ID (UTR) यहाँ दिखेगा', past: 'पहले निकाले पैसे', utrEnd: (u) => `UTR …${u}`, paidOn: 'मिल गया', notPaid: 'नहीं भेजा · पैसे पासबुक में वापस',
    utrFull: 'ट्रांज़ैक्शन ID (UTR)', utrWhy: 'इसे बैंक या UPI ऐप में मिलाएँ।', tdsCut: (t, g) => `TDS ${t} कटा · आपको ${g} मिले`, onHold: 'रुका है', checking: 'जाँच हो रही है',
    every: 'हर स्कैन', none: 'अभी कोई स्कैन नहीं। %BRAND% डिब्बे का कोड स्कैन करें, यहाँ दिखेगा।', scanNow: 'प्रोडक्ट स्कैन करें',
    added: 'जुड़ा', hold: 'रुका है', paid: 'मिल गया', askedChip: 'माँगा', stopped: 'रुका', gift: 'गिफ्ट', readyOn: (d) => `${d} को तैयार`, frees: (d) => `${d} को खुलेगा`, freesSale: 'दुकान बिक्री दर्ज करे तब खुलेगा',
    account: 'मेरा खाता', elec: 'इलेक्ट्रीशियन', kyc: 'केवाईसी', aadhaar: 'आधार', pan: 'PAN', upi: 'UPI', bank: 'बैंक', notGiven: 'नहीं दिया', kycDone: 'पूरा · पैसे निकाल सकते हैं', kycRev: 'जाँच हो रही है', kycFix: 'सुधार चाहिए', kycStart: 'शुरू नहीं किया',
    why: 'कारण', fix: 'ठीक करके फिर भेजें', start: 'केवाईसी पूरा करें', appLang: 'ऐप की भाषा', upiRow: 'UPI या बैंक', editRow: 'मेरी जानकारी', editNote: 'नाम, शहर, पिन कोड', giftRow: 'मेरे गिफ्ट ऑर्डर', giftNote: 'माँगे हुए गिफ्ट देखें',
    helpRow: 'मदद और शिकायत', helpNote: 'पॉइंट नहीं आए, गलत कोड, पेमेंट', callRow: '%FIRM% को फ़ोन करें', callNote: '%FIRM% टीम से बात करें', chatRow: 'WhatsApp पर पूछें', chatNote: 'पॉइंट या प्रोडक्ट के सवाल',
    switchRow: 'ऐप बदलें', switchNote: 'दुकान या इलेक्ट्रीशियन', outRow: 'साइन आउट', outNote: 'कोड से फिर साइन इन कर सकते हैं', del: 'मेरी जानकारी मिटाएँ', delNote: 'आपका नाम, नंबर, फ़ोटो और लोकेशन हट जाएँगे। वारंटी रिकॉर्ड बिना नाम के रहेंगे।', delAsk: '%FIRM% से अपनी जानकारी मिटाएँ? यह वापस नहीं होगा।', what: 'हम क्या रखते हैं',
    details: 'मेरी जानकारी', name: 'आपका नाम', town: 'शहर या कस्बा', pin: 'पिन कोड', upiId: 'UPI ID', upiHint: 'स्कैन के पैसे यहाँ आते हैं।', panLbl: 'PAN', panHint: (l) => `साल में ${l} से ज़्यादा इनाम पर ज़रूरी (TDS)।`, panSaved: 'सेव है। बदलना हो तभी लिखें।',
    offers: 'ऑफ़र और नए प्रोडक्ट भेजें', save: 'सेव करें', saved: 'सेव हो गया', buy: '%BRAND% कहाँ मिलेगा', buySub: 'आपके पास %BRAND% बेचने वाली दुकानें', find: 'शहर या नाम खोजें', map: 'नक्शा', noneFound: 'कोई डिस्ट्रीब्यूटर नहीं मिला।',
    near: 'मेरी लोकेशन से ढूँढें', nearBusy: 'लोकेशन ढूँढ रहे हैं…', nearNo: 'लोकेशन नहीं मिली। अपना शहर लिखें।', stays: 'आपकी लोकेशन इसी फ़ोन में रहती है।',
    townIn: 'या शहर लिखें', townEg: 'जैसे Nagpur', rangeLbl: 'किसकी दुकानें', all: 'सभी', nearYou: 'आपके सबसे पास', nearTown: (x) => `${x} के पास`,
    most: 'सबसे ज़्यादा %BRAND% दुकानों वाले शहर', noTown: 'इस शहर में अभी %BRAND% दुकान नहीं। पास का शहर लिखें।', noList: 'अभी कोई दुकान नहीं। %FIRM% से पास की दुकान पूछें।', noShops: 'इस रेंज की दुकान अभी नहीं। "सभी" चुनें।',
    shopsN: (n) => `${n} दुकान${n === 1 ? '' : 'ें'}`, allShops: (n, x) => `${x} की सभी ${n} दुकानें`, moreTowns: (n) => `और शहर (${n})`,
    here: 'यहीं', km: (n) => `${n} km`, call: 'कॉल', dir: 'रास्ता', dists: '%BRAND% डिस्ट्रीब्यूटर', distsSub: 'आपकी दुकान इनसे खरीदती है',
    listOf: (d) => `लिस्ट ${d} की है`, waMsg: (r) => `Hi, I found your shop in the %APP% app. Do you have %FIRM% ${r ? r.toLowerCase() : 'products'}?`, badUpi: 'UPI ID ऐसा होता है: name@bank', badPan: 'PAN ऐसा होता है: ABCDE1234F', badPin: 'पिन कोड 6 अंकों का होता है।' },
};
const REWARDS = { gifts: '/rewards#gifts', badges: '/rewards#badges', top: '/rewards#top' };
const TDS_LIMIT = Number(rules.tdsThreshold) || 20000;
let w = null, back = '/';
const refresh = async () => { w = await api('/api/my/wallet'); return w; };
const fyStart = () => { const n = new Date(Date.now() + 5.5 * 3600e3); const y = n.getUTCMonth() >= 3 ? n.getUTCFullYear() : n.getUTCFullYear() - 1; return `${y}-04-01`; };
const initials = (s) => String(s || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join('').toUpperCase();
const maskPhone = (p) => String(p || '').replace(/^(\d{2})\d{4}(\d{4})$/, '$1•••• $2');
const whenText = (s) => (sameDay(s) ? timeText(s) : dayText(s));

function famMe() {
  bar(user, { fam: true });
  pullToRefresh();
  addEventListener('hashchange', route);
  route();
}

async function route() {
  const h = location.hash.slice(1).split('?')[0] || 'wallet';
  if (REWARDS[h]) { location.replace(REWARDS[h]); return; }
  if (h === 'wallet' || h === 'account') back = `#${h}`;
  const app = $('#app');
  window.scrollTo(0, 0);
  try {
    if (h === 'account' || h === 'profile') await account(app);
    else if (h === 'edit') editPage(app);
    else if (h === 'buy') await buyPage(app);
    else if (MORE.some((m) => m.id === h)) {
      app.innerHTML = '<div class="f-page f-mpane" id="pane"></div>';
      await morePage(h, $('#pane'), { user, rules, refresh, back: back === '#wallet' && h !== 'kyc' ? '/' : back });
    } else await passbook(app, h === 'history');
  } catch (e) { app.innerHTML = `${famHead({ title: tr(T).passbook, back: '/' })}<div class="f-page f-pad-x" id="err"></div>`; showError($('#err'), e, route); }
}

// ---------- Passbook ----------
const PAY_ST = { requested: 'now', approved: 'now', on_hold: 'hold', paid: 'done', rejected: 'bad' };
async function passbook(app, toHistory) {
  const t = tr(T);
  const [, kd] = await Promise.all([w ? null : refresh(), api('/api/my/kyc').then((r) => r.kyc || {}).catch(() => ({}))]);
  const min = Number(rules.minPayout) || 100;
  const k = w.kyc || {};
  const kycNeed = k.needed && k.status !== 'approved';
  const toBank = (k.status === 'approved' || !k.needed) && k.pref === 'bank';
  const coming = (w.pending || 0) + (w.waiting || 0) + (w.held || 0);
  const nextFree = w.history.filter((x) => ['pending', 'held', 'waiting'].includes(x.status) && x.release_at).map((x) => x.release_at).sort()[0];
  const fyPaid = w.payouts.filter((p) => ['requested', 'approved', 'on_hold', 'paid'].includes(p.status) && String(p.created_at) >= fyStart()).reduce((s, p) => s + Number(p.amount || 0), 0);
  const yearPaid = w.payouts.filter((p) => p.status === 'paid' && String(p.created_at) >= fyStart()).reduce((s, p) => s + Number(p.amount || 0), 0);
  const waiting = (p) => ['requested', 'approved', 'on_hold'].includes(p.status);
  const open = w.payouts.find((p) => ['requested', 'approved', 'on_hold'].includes(p.status));
  const done = w.payouts.filter((p) => p !== open);
  const approved = w.status === 'approved';

  // Where the money goes: UPI (or bank once KYC says bank), with the KYC state.
  const dest = toBank ? [kd.bankName || t.bank, kd.account].filter(Boolean).join(' ') : (kd.upi || user.upi);
  const kycChip = !k.needed ? '' : k.status === 'approved' ? `<span class="f-chip paid">${icon('f-check')}${esc(t.kycOk(kd.panName || ''))}</span>`
    : k.status === 'submitted' ? `<span class="f-chip warn">${t.kycWait}</span>` : k.status === 'rejected' ? `<span class="f-chip bad">${t.kycBad}</span>` : k.needed ? `<span class="f-chip quiet">${t.kycNone}</span>` : '';
  const payTo = `<h3 class="f-cap">${t.paidTo}</h3>
    ${kd.bankCheck === 'INVALID' ? `<p class="f-cashnote f-bad">${lang() === 'hi' ? 'बैंक को यह जानकारी सही नहीं लगी। बदलें।' : 'The bank does not know these details. Please change them.'}</p>` : ''}<a class="f-payto" href="#kyc"><span class="f-payic">${toBank ? icon('f-bank') : 'UPI'}</span>
      <span class="f-li"><b>${dest ? esc(dest) : t.noUpi}</b>${kycChip || `<span>${t.noUpiLine}</span>`}${k.status === 'rejected' && k.reason ? `<span class="why f-bad">${t.why}: ${esc(k.reason)}</span>` : ''}</span>
      <span class="f-link">${dest ? t.change : t.add}</span></a>`;
  const crosses = fyPaid + w.available > TDS_LIMIT;
  const tds = w.available > 0 ? `<div class="f-tds"><b>${crosses ? t.tax : t.noTax}</b> ${esc(t.taxWhy(rupees(TDS_LIMIT), rupees(yearPaid)))}</div>` : '';

  let action;
  if (!approved) action = `<p class="f-cashnote">${t.waitApprove}</p>`;
  else if (kycNeed) action = k.status === 'submitted'
    ? `<button class="f-btn" type="button" disabled>${esc(t.cashOnly(w.available > 0 ? rupees(w.available) : "").trim())}</button><p class="f-cashnote">${t.kycCheckNote}</p>`
    : `<a class="f-btn" id="cash-kyc" href="#kyc">${esc(t.cashOnly(w.available > 0 ? rupees(w.available) : "").trim())}</a><p class="f-cashnote">${k.status === 'rejected' ? t.kycFixFirst : t.kycFirst}</p>`;
  else action = `<button class="f-btn" id="cash" type="button" ${w.available < min || open ? 'disabled' : ''}>${esc(t.cash(rupees(w.available), toBank ? t.toBank : t.toUpi))}</button>
    <p class="f-cashnote">${w.available < min ? esc(t.short(rupees(min), rupees(w.available))) : esc(t.from(rupees(min)))}</p>`;

  const track = open ? (() => {
    const hold = open.status === 'on_hold';
    const st = (n) => (n === 1 ? 'done' : n === 2 ? (hold ? 'hold' : 'now') : 'todo');
    const steps = [[t.s1, t.s1n(rupees(open.amount), whenText(open.created_at))], [t.s2, hold ? t.s2hold(open.hold_reason || open.ref || t.checking) : t.s2n], [t.s3(open.kind), t.s3n]];
    return `<section class="f-card f-track"><div class="f-track-top"><span class="f-track-ic">${icon('f-check')}</span><span><b>${esc(t.asked(rupees(open.amount)))}</b>
      <span>${esc(t.to(open.dest || (open.kind === 'bank' ? t.bank : 'UPI'), whenText(open.created_at)))}</span></span></div>
      <ol class="f-steps">${steps.map(([a, b], i) => `<li class="${st(i + 1)}"><i></i><span><b>${esc(a)}</b><span>${esc(b)}</span></span></li>`).join('')}</ol>
      ${open.tds ? `<p class="f-note">${esc(t.tdsCut(rupees(open.tds), rupees(open.amount - open.tds)))}</p>` : ''}</section>`;
  })() : '';

  const past = done.length ? `<h3 class="f-cap">${t.past}</h3><ul class="f-list f-past">${done.map((p) => {
    const s = PAY_ST[p.status] || 'bad';
    const line = p.status === 'paid' ? `${t.paidOn}${p.utr || p.ref ? ` · ${esc(t.utrEnd(String(p.utr || p.ref).slice(-4)))}` : ''}` : waiting(p) ? t.askedChip : `${t.notPaid}${p.status === 'rejected' && p.ref ? ` · ${esc(p.ref)}` : ''}`;
    return `<li><details><summary><span class="f-li"><b>${esc(dayText(p.paid_on || p.decided_at || p.created_at))}</b><span class="${s === 'bad' ? 'f-bad' : ''}">${line}</span></span><span class="f-amt ${s === 'bad' ? 'quiet' : ''}">${rupees(p.amount)}</span></summary>
      <div class="f-more-info">${p.status === 'paid' && (p.utr || p.ref) ? `<p>${t.utrFull}: <b class="f-mono" style="user-select:all">${esc(p.utr || p.ref)}</b><br><span>${t.utrWhy}</span></p>` : ''}
      ${p.tds ? `<p>${esc(t.tdsCut(rupees(p.tds), rupees(p.amount - p.tds)))}</p>` : ''}<p>${esc(dateText(p.created_at))} · ${p.kind === 'bank' ? t.bank : p.kind === 'upi' ? 'UPI' : esc(p.kind)}</p></div></details></li>`;
  }).join('')}</ul>` : '';

  const rows = w.history.map((x) => {
    const s = scanState(x, { ...t, asked: t.askedChip });
    return `<li${x.code ? ` data-unit="${esc(x.code)}" data-name="${esc(x.product || '')}" tabindex="0" role="button"` : ''}><span class="f-li"><b>${esc(x.product || x.code || '')}</b><span class="${s.why ? 'why' : ''}"><span class="f-chip ${s.tone}">${s.chip}</span>${esc(s.when)}</span></span><span class="f-amt ${s.amtTone}">${s.amt}</span></li>`;
  }).join('');

  app.innerHTML = `${famHead({ title: t.passbook, back: '/', plain: true })}<div class="f-page f-pb">
    <section class="f-pcard"><p class="f-kicker">${t.ready}</p><p class="f-pready">${rupees(w.available)}</p>
      ${coming ? `<p class="f-pline">${esc(t.more(rupees(coming), nextFree ? dayText(nextFree, true) : ''))}</p>` : ''}
      ${coming && !w.available && Number(rules.holdDays) > 0 ? `<p class="f-pline f-pwhy">${esc(t.holdWhy(Number(rules.holdDays)))}</p>` : ''}</section>
    ${track}${payTo}${tds}<div class="f-cash">${action}</div>${past}
    <h3 class="f-cap" id="history">${t.every}</h3>
    ${rows ? `<ul class="f-list f-hist">${rows}</ul>` : `<div class="f-card f-empty">${t.none}<p><a class="f-more" href="/scan">${t.scanNow}</a></p></div>`}</div>`;
  if (toHistory) $('#history').scrollIntoView();
  const cash = $('#cash');
  if (cash) cash.onclick = once(cash, async () => {
    try {
      const r = await api('/api/my/payout', {});
      toast(`${t.asked(rupees(r.amount))}${r.tds ? ` · TDS ${rupees(r.tds)}` : ''}`, 4000);
      await refresh(); await passbook(app);
    } catch (e) {
      toast(e.message, 4500);
      if (/KYC/.test(e.message)) location.hash = 'kyc'; else if (/UPI|PAN|bank/.test(e.message)) location.hash = 'kyc';
    }
  });
}

// ---------- Account ----------
async function account(app) {
  const t = tr(T);
  const r = await api('/api/my/kyc').catch(() => ({ kyc: {} }));
  const k = r.kyc || {};
  const phone = rules.officePhone;
  const st = k.status === 'approved' ? ['ok', t.kycDone] : k.status === 'submitted' ? ['warn', t.kycRev] : k.status === 'rejected' ? ['bad', t.kycFix] : ['quiet', t.kycStart];
  const pan = k.pan ? `••••••${String(k.pan).slice(-4)}` : '';
  const upiVal = k.pref === 'bank' && k.account ? `${t.bank} ${k.account}` : (k.upi || user.upi || '');
  const tiles = [[t.aadhaar, k.aadhaar || (k.aadhaarLast4 ? `•••• ${k.aadhaarLast4}` : '')], [t.pan, pan], [k.pref === 'bank' ? t.bank : t.upi, upiVal]];
  const row = (href, ic, label, note, cls = '') => `<li><a class="f-row ${cls}" href="${href}"${/^https?:/.test(href) ? ' target="_blank" rel="noopener"' : ''}><span class="f-row-ic">${icon(ic)}</span><span class="f-li"><b>${label}</b><span>${note}</span></span></a></li>`;
  app.innerHTML = `<section class="f-band f-aband"><h1 class="f-atitle">${t.account}</h1>
      <div class="f-who"><span class="f-avatar">${esc(initials(user.name))}</span><span><b>${esc(user.name || '')}</b><span>${t.elec}${user.town ? ` · ${esc(user.town)}` : ''}</span><span>${esc(maskPhone(user.phone))}</span></span></div></section>
    <div class="f-page">
    <a class="f-kyc" href="#kyc"${r.needed === false ? ' hidden' : ''}><div class="f-kyc-top"><b>${t.kyc}</b><span class="f-chip ${st[0]}">${st[1]}</span></div>
      <div class="f-kyc-tiles">${tiles.map(([a, v]) => `<span class="${v ? 'has' : ''}"><b>${v ? `<i>${icon('f-check')}</i>` : ''}${a}</b><span>${v ? esc(v) : t.notGiven}</span></span>`).join('')}</div>
      ${k.status === 'rejected' ? `<p class="f-kyc-why"><b>${t.why}:</b> ${esc(k.reason || '')} <span class="f-link">${t.fix}</span></p>` : k.status && k.status !== 'none' ? '' : `<p class="f-kyc-why quiet"><span class="f-link">${t.start}</span></p>`}</a>
    <section class="f-card f-langcard"><h3>${t.appLang}</h3><div class="f-seg2" role="group" aria-label="${t.appLang}">
      <button type="button" data-l="hi" lang="hi" aria-pressed="${lang() === 'hi'}">हिंदी</button><button type="button" data-l="en" lang="en" aria-pressed="${lang() === 'en'}">English</button></div></section>
    <ul class="f-rows">
      ${row('#kyc', 'f-bank', t.upiRow, esc(upiVal || t.notGiven))}
      ${row('#edit', 'f-user', t.editRow, t.editNote)}
      ${row('/rewards#gifts', 'f-gift', t.giftRow, t.giftNote)}
      ${row('#help', 'f-help', t.helpRow, t.helpNote)}
      ${phone ? row(`tel:+91${esc(phone)}`, 'f-call', t.callRow, t.callNote) : ''}
      ${phone ? row(`https://wa.me/91${esc(phone)}`, 'whatsapp', t.chatRow, t.chatNote) : ''}
      ${inShopApp() ? `<li><a class="f-row" href="${APP_START}?switch=1"><span class="f-row-ic">${icon('home')}</span><span class="f-li"><b>${t.switchRow}</b><span>${t.switchNote}</span></span></a></li>` : ''}
      <li><button class="f-row out" type="button" id="out"><span class="f-row-ic">${icon('f-out')}</span><span class="f-li"><b>${t.outRow}</b><span>${t.outNote}</span></span></button></li></ul>
    <details class="f-del"><summary>${t.del}</summary><p>${t.delNote} <a href="/privacy">${t.what}</a></p><button class="f-btn bad" type="button" id="del">${t.del}</button></details></div>`;
  $('.f-seg2').onclick = (e) => {
    const b = e.target.closest('[data-l]'); if (!b || b.getAttribute('aria-pressed') === 'true') return;
    setLang(b.dataset.l); $('.tabbar.fam')?.remove(); tabbar(user); account(app);
  };
  const out = $('#out'); out.onclick = once(out, async () => { await api('/api/logout', {}); location.href = '/login'; });
  const del = $('#del'); del.onclick = once(del, async () => { if (!confirm(t.delAsk)) return; await api('/api/my/delete', {}); location.href = '/'; });
}

// ---------- My details ----------
function editPage(app) {
  const t = tr(T);
  app.innerHTML = `${famHead({ title: t.details, back: '#account', plain: true })}<div class="f-page f-form">
    <label class="f-lbl" for="pn">${t.name}</label><input class="f-in" id="pn" autocomplete="name" maxlength="60" value="${esc(user.name)}">
    <label class="f-lbl" for="pt">${t.town}</label><input class="f-in" id="pt" autocomplete="address-level2" maxlength="40" value="${esc(user.town)}">
    <label class="f-lbl" for="pp">${t.pin}</label><input class="f-in f-pin" id="pp" inputmode="numeric" pattern="[0-9]*" autocomplete="postal-code" maxlength="6" value="${esc(user.pin)}"><p class="f-hint" id="pph"></p>
    <label class="f-lbl" for="pu">${t.upiId}</label><input class="f-in" id="pu" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="name@okhdfcbank" value="${esc(user.upi)}"><p class="f-hint" id="puh">${t.upiHint}</p>
    <label class="f-lbl" for="pa">${t.panLbl}</label><input class="f-in" id="pa" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="10" placeholder="${user.hasPan ? t.panSaved : 'ABCDE1234F'}"><p class="f-hint" id="pah">${esc(t.panHint(rupees(TDS_LIMIT)))}</p>
    <label class="f-check"><input type="checkbox" id="po" ${user.consentOffers ? 'checked' : ''}><span>${t.offers}</span></label>
    <div id="pe" aria-live="polite"></div><button class="f-btn" id="psave" type="button">${t.save}</button></div>`;
  const check = (id, hint, ok, bad, note) => {
    const el = $(id), h = $(hint);
    const run = () => { const v = el.value.trim(); const good = !v || ok(v); el.setAttribute('aria-invalid', String(!good)); h.className = `f-hint${good ? '' : ' bad'}`; h.textContent = good ? note : bad; return good; };
    el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true' || ok(el.value.trim())) run(); });
    el.addEventListener('blur', run);
    return run;
  };
  const okPin = check('#pp', '#pph', (v) => /^[1-9]\d{5}$/.test(v), t.badPin, '');
  const okUpi = check('#pu', '#puh', (v) => /^[\w.-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,64}$/.test(v), t.badUpi, t.upiHint);
  const okPan = check('#pa', '#pah', (v) => /^[A-Z]{5}\d{4}[A-Z]$/i.test(v), t.badPan, t.panHint(rupees(TDS_LIMIT)));
  $('#pp').addEventListener('input', (e) => { const v = e.target.value.replace(/\D/g, '').slice(0, 6); if (v !== e.target.value) e.target.value = v; });
  const save = $('#psave');
  save.onclick = once(save, async () => {
    if (![okPin(), okUpi(), okPan()].every(Boolean)) return;
    try {
      const body = { name: $('#pn').value, town: $('#pt').value, pin: $('#pp').value, offers: $('#po').checked, upi: $('#pu').value.trim() };
      if ($('#pa').value.trim()) body.pan = $('#pa').value.trim().toUpperCase();
      const r = await api('/api/profile', body); Object.assign(user, r.user); w = null; toast(t.saved);
      location.hash = 'account';
    } catch (e) { showError($('#pe'), e); }
  });
}

const kmBetween = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
function cachedGeo() {
  try { const g = JSON.parse(sessionStorage.getItem('loy.geo') || 'null'); if (g?.geo && Date.now() - g.at < 30 * 60e3) return g.geo; } catch { /* none */ }
  return null;
}
async function buyPage(app) {
  const t = tr(T);
  const shop = SHOPS.includes(user.role);
  const [list, dist] = await Promise.all([api('/api/where-to-buy'), shop ? api('/api/distributors').catch(() => ({ rows: [] })) : { rows: [] }]);
  const towns = list.towns || [];
  const rangeName = (slug) => (list.ranges || []).find((r) => r.slug === slug)?.name || slug;
  const findTown = (q) => { const s = String(q || '').trim().toLowerCase(); return s ? towns.find((x) => x.town.toLowerCase() === s) || towns.find((x) => x.district.toLowerCase() === s) : null; };
  let here = cachedGeo(), from = here ? 'geo' : '', range = '', open = new Set(), shown = 6;
  let centre = here || null, centreName = '';
  if (!centre) { const own = findTown(user.town); if (own) { centre = own; centreName = own.town; from = 'town'; } }

  app.innerHTML = `${famHead({ title: t.buy, sub: t.buySub, back: back === '#account' ? '#account' : '/' })}<div class="f-page f-buy">
    <div class="f-card f-wtb-find">
      <button type="button" class="f-btn line f-wtb-me" id="bme">${icon('f-nav')}<span>${t.near}</span></button>
      <p class="f-hint" id="bmsg" aria-live="polite">${t.stays}</p>
      <label class="f-wtb-or" for="bq">${t.townIn}</label>
      <input class="f-in f-search" id="bq" type="search" list="btowns" placeholder="${t.townEg}" autocomplete="off" enterkeyhint="search" value="${from === 'town' ? esc(centreName) : ''}">
      <datalist id="btowns">${towns.map((x) => `<option value="${esc(x.town)}">${esc(x.district)}</option>`).join('')}</datalist>
    </div>
    ${(list.ranges || []).length ? `<div class="f-wtb-ranges" id="br" role="group" aria-label="${t.rangeLbl}">${[['', t.all], ...list.ranges.map((r) => [r.slug, rangeName(r.slug)])].map(([s, nm]) => `<button type="button" data-r="${s}" aria-pressed="${s === range}">${esc(nm)}</button>`).join('')}</div>` : ''}
    <h2 class="f-wtb-h" id="bh"></h2>
    <div id="bl"></div>
    ${shop && dist.rows?.length ? `<details class="f-card f-wtb-dist"><summary><b>${t.dists}</b><span>${t.distsSub}</span></summary><ul class="f-list flat">${dist.rows.map((r) => `<li><span class="f-li"><b>${esc(r.name)}</b><span>${esc([r.town, r.district].filter(Boolean).join(' · '))}</span></span></li>`).join('')}</ul></details>` : ''}
    ${list.made ? `<p class="f-note">${t.listOf(dateText(list.made))}</p>` : ''}
  </div>`;

  const shopRow = (s, town) => {
    const digits = s.phone.replace(/\D/g, '');
    const msg = t.waMsg(range ? rangeName(range) : '');
    const where = encodeURIComponent([s.name, s.address || town.town, town.town].join(', '));
    return `<li class="f-wtb-shop"><b>${esc(s.name)}</b>${s.address ? `<span class="f-wtb-addr">${esc(s.address)}</span>` : ''}
      ${s.ranges.length ? `<span class="f-wtb-rng">${s.ranges.map(rangeName).map(esc).join(' · ')}</span>` : ''}
      <span class="f-wtb-acts">${digits ? `<a class="f-wtb-act" href="tel:+${digits}">${icon('f-call')}${t.call}</a><a class="f-wtb-act wa" href="https://wa.me/${digits}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${icon('whatsapp')}WhatsApp</a>` : ''}<a class="f-wtb-act" href="https://www.google.com/maps/search/?api=1&query=${where}" target="_blank" rel="noopener">${icon('f-pin')}${t.dir}</a></span></li>`;
  };
  const draw = () => {
    const rows = towns.map((x) => ({ ...x, shops: range ? x.shops.filter((s) => s.ranges.includes(range)) : x.shops, km: centre ? kmBetween(centre, x) : null })).filter((x) => x.shops.length);
    rows.sort((a, b) => (centre ? a.km - b.km : b.shops.length - a.shops.length || a.town.localeCompare(b.town)));
    $('#bh').textContent = from === 'geo' ? t.nearYou : centre ? t.nearTown(centreName) : t.most;
    if (!rows.length) { $('#bl').innerHTML = `<div class="f-card f-empty">${range ? t.noShops : t.noList}</div>`; return; }
    $('#bl').innerHTML = rows.slice(0, shown).map((x) => {
      const all = open.has(x.town) || x.shops.length <= 4;
      const dist = x.km == null ? '' : x.km < 1 ? t.here : t.km(Math.round(x.km));
      return `<section class="f-card f-wtb-town"><header><span><b>${esc(x.town)}</b><span>${esc([x.district, t.shopsN(x.shops.length)].filter(Boolean).join(' · '))}</span></span>${dist ? `<span class="f-chip quiet">${dist}</span>` : ''}</header>
        <ul>${(all ? x.shops : x.shops.slice(0, 3)).map((s) => shopRow(s, x)).join('')}</ul>
        ${all ? '' : `<button type="button" class="f-link f-wtb-all" data-open="${esc(x.town)}">${t.allShops(x.shops.length, x.town)}</button>`}</section>`;
    }).join('') + (rows.length > shown ? `<button type="button" class="f-btn line f-wtb-more" id="bmore">${t.moreTowns(rows.length - shown)}</button>` : '');
  };
  draw();

  const useGeo = (g) => { here = g; centre = g; from = 'geo'; centreName = ''; shown = 6; $('#bq').value = ''; $('#bmsg').textContent = t.stays; draw(); };
  const bme = $('#bme');
  bme.onclick = once(bme, async () => {
    $('#bmsg').textContent = t.nearBusy;
    const g = await locate(8000);
    if (!g) { $('#bmsg').textContent = t.nearNo; return; }
    try { sessionStorage.setItem('loy.geo', JSON.stringify({ geo: g, at: Date.now() })); } catch { /* private mode */ }
    useGeo(g);
  });
  // Already allowed before: find the member without asking again.
  if (!here && navigator.permissions?.query) {
    navigator.permissions.query({ name: 'geolocation' }).then(async (p) => { if (p.state === 'granted') { const g = await locate(6000); if (g && !here) useGeo(g); } }).catch(() => {});
  }
  let timer = 0;
  $('#bq').oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const q = $('#bq').value.trim().toLowerCase();
      if (!q) { centre = here; from = here ? 'geo' : ''; centreName = ''; draw(); return; }
      const hit = findTown(q) || towns.find((x) => x.town.toLowerCase().startsWith(q)) || towns.find((x) => `${x.town} ${x.district}`.toLowerCase().includes(q));
      if (hit) { centre = hit; centreName = hit.town; from = 'town'; shown = 6; draw(); }
      else { $('#bh').textContent = t.noTown; $('#bl').innerHTML = ''; }
    }, 200);
  };
  const br = $('#br');
  if (br) br.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; range = b.dataset.r; $$('#br button').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); draw(); };
  $('#bl').onclick = (e) => {
    const o = e.target.closest('[data-open]'); if (o) { open.add(o.dataset.open); draw(); return; }
    if (e.target.closest('#bmore')) { shown += 6; draw(); }
  };
}

// ======================= shops (inside the Retailer app) =======================
function shell(tabs, active) {
  $('#app').innerHTML = `<div class="wrap"><nav class="tabs" role="tablist">${tabs.map(([id, label]) => `<button role="tab" data-t="${id}" class="${id === active ? 'on' : ''}">${label}</button>`).join('')}</nav><div id="pane"></div></div>`;
  $('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; $$('.tabs button').forEach((x) => x.classList.toggle('on', x === b)); location.hash = b.dataset.t; shopRoute(); };
}
let shopRoute = () => {};

const PAYOUT = { requested: ['warn', 'Asked', '%FIRM% will check it'], approved: ['warn', 'Under process', 'Payment on the way'], on_hold: ['warn', 'On hold', '%FIRM% is checking something'], paid: ['ok', 'Paid', ''], rejected: ['bad', 'Not paid', 'Points are back in your wallet'] };
const toWhere = (k) => (k === 'upi' ? 'to UPI' : k === 'bank' ? 'to bank' : 'bill credit');
function cashOuts(list) {
  const last = list[0], st = PAYOUT[last.status] || ['ghost', last.status, ''];
  return `<details class="fold"><summary><span>Cash-outs (${list.length}) · last <b>${st[1].toLowerCase()}</b></span></summary><ul class="list">${list.map((p) => {
    const s = PAYOUT[p.status] || ['ghost', p.status, ''];
    const paid = p.status === 'paid'
      ? `<div class="small">Paid on <b>${dateText(p.paid_on || p.decided_at)}</b></div>${p.utr || p.ref ? `<div class="small muted">${p.kind === 'bill_credit' ? 'Bill no.' : 'UTR'} <span class="mono">${esc(p.utr || p.ref)}</span></div>` : ''}`
      : `${s[2] ? `<div class="small muted">${s[2]}</div>` : ''}${p.status === 'rejected' && p.ref ? `<div class="small">${esc(p.ref)}</div>` : ''}`;
    return `<li class="row top"><div class="grow"><b>${rupees(p.amount)}</b>${p.tds ? ` <span class="small muted">(TDS ${rupees(p.tds)}, you get ${rupees(p.amount - p.tds)})</span>` : ''}
      <div class="small muted">Asked ${dateText(p.created_at)} · ${toWhere(p.kind)}${p.status === 'on_hold' && (p.hold_reason || p.ref) ? ` · ${esc(p.hold_reason || p.ref)}` : ''}</div>${paid}</div><span class="chip ${s[0]}">${s[1]}</span></li>`;
  }).join('')}</ul></details>`;
}

async function wallet() {
  shell([['wallet', 'Wallet'], ['history', 'History'], ['profile', 'Profile']], location.hash.slice(1).split('?')[0] || 'wallet');
  let sw = await api('/api/my/wallet').catch((e) => ({ error: e }));
  shopRoute = async () => {
    const t = location.hash.slice(1).split('?')[0] || 'wallet';
    const lit = MORE.some((m) => m.id === t) ? 'wallet' : t; // Wallet > More pages keep Wallet lit
    $$('.tabs button').forEach((x) => x.classList.toggle('on', x.dataset.t === lit));
    const pane = $('#pane');
    if (sw.error) return showError(pane, sw.error);
    if (t === 'wallet') {
      const pendingApproval = sw.status !== 'approved';
      const min = rules.minPayout || 100;
      const coming = sw.pending + sw.waiting + sw.held;
      const kycNeed = sw.kyc?.needed && sw.kyc.status !== 'approved';
      pane.innerHTML = `${pendingApproval ? `<p class="lede">Waiting for approval. Keep scanning: scans from the last ${rules.holdDays || 7} days count.<span class="hi">मंज़ूरी के बाद पॉइंट जुड़ जाएंगे</span></p>` : ''}
      <section class="hero wallet-card">
        <div class="eyebrow">${sw.money ? 'Ready for you' : 'Ready as bill credit'}</div>
        <div class="money wc-money">${rupees(sw.available)}</div>
        <p class="wc-line">${coming ? `${rupees(coming)} on the way · ` : ''}Paid so far ${rupees(sw.paid)}${sw.requested ? ` · asked ${rupees(sw.requested)}` : ''}</p>
        ${!kycNeed && sw.money ? (sw.dest
            ? `<button class="btn wire wc-btn" id="cash-money" ${sw.available < min || pendingApproval ? 'disabled' : ''}>Send ${sw.available > 0 ? `${rupees(sw.available)} ` : ''}to my ${/@/.test(sw.dest) ? 'UPI' : 'bank'} <span class="hi">मेरे खाते में भेजें</span></button><p class="wc-note">${esc(sw.dest)} · <a href="#kyc" style="color:inherit;text-decoration:underline">Change</a></p>`
            : '<a class="btn wire wc-btn" href="#kyc">Get it in UPI or bank <span class="hi">UPI या बैंक में लें</span></a>') : ''}
        ${kycNeed ? (sw.kyc.status === 'submitted'
            ? `<button class="btn wire wc-btn" type="button" disabled>Use ${sw.available > 0 ? `${rupees(sw.available)} ` : ""}as bill credit <span class="hi">केवाईसी की जाँच हो रही है</span></button><p class="wc-note">%FIRM% is checking your KYC. The credit opens once it is approved.</p>`
            : `<a class="btn wire wc-btn" id="cash-kyc" href="#kyc">Use ${sw.available > 0 ? `${rupees(sw.available)} ` : ""}as bill credit <span class="hi">बिल में जमा करें</span></a><p class="wc-note">${sw.kyc.status === 'rejected' ? 'Your KYC needs one fix first. Tap to fix it.' : 'Tap to fill your KYC first (PAN). It takes 2 minutes.'} <span class="hi">पहले केवाईसी भरें, बस 2 मिनट</span></p>`)
          : `<button class="btn ${sw.money ? "ghost" : "wire"} wc-btn" id="cash" ${sw.available < min || pendingApproval ? 'disabled' : ''}>Use ${sw.available > 0 ? `${rupees(sw.available)} ` : ""}as bill credit${sw.available < min ? ` · from ${rupees(min)}` : ''} <span class="hi">बिल में जमा करें</span></button>`}
      </section>
      ${coming ? `<details class="fold"><summary>What is on the way</summary>
        <div class="split"><i class="a" style="flex:${sw.available || 0.001}"></i><i class="b" style="flex:${sw.pending || 0.001}"></i><i class="c" style="flex:${sw.waiting + sw.held || 0.001}"></i></div>
        <div class="legend"><span><b class="lg-ok"></b>Ready ${rupees(sw.available)}</span>${sw.pending ? `<span><b class="lg-hold"></b>${Number(rules.holdDays) > 0 ? `${rules.holdDays}-day wait` : 'Being added'} ${rupees(sw.pending)}</span>` : ''}${sw.waiting || sw.held ? `<span><b class="lg-wait"></b>${sw.waiting ? `Waits for fitting ${rupees(sw.waiting)}` : ''}${sw.waiting && sw.held ? ' · ' : ''}${sw.held ? `Being checked ${rupees(sw.held)}` : ''}</span>` : ''}</div></details>` : ''}
      ${sw.payouts.length ? cashOuts(sw.payouts) : ''}
      ${moreList()}`;
      const askFor = async (how) => {
        try { const r = await api('/api/my/payout', how ? { how } : {}); toast(`Asked for ${rupees(r.amount)}${r.tds ? ` (TDS ${rupees(r.tds)})` : ''}. %FIRM% will pay soon.`, 4000); sw = await api('/api/my/wallet'); shopRoute(); }
        catch (e) { toast(e.message, 4500); if (/KYC/.test(e.message)) location.hash = 'kyc'; else if (/UPI|PAN|bank/.test(e.message)) location.hash = 'kyc'; }
      };
      const cash = $('#cash'); if (cash) cash.onclick = once(cash, () => askFor(''));
      const money = $('#cash-money'); if (money) money.onclick = once(money, () => askFor('money'));
    } else if (t === 'history') {
      const label = { now: 'scan', later: 'when fitted', handshake: 'sale recorded', claim: 'purchase claim', change: 'gift', refund: 'gift' };
      const ST = { waiting: 'Waiting', pending: 'In hold', held: 'On hold', available: 'Ready', requested: 'Asked', paid: 'Paid', void: 'Stopped', gift: 'Spent on gift' };
      const tone = (s) => (s === 'available' || s === 'paid' ? 'ok' : s === 'held' || s === 'void' ? 'bad' : '');
      const what = (p) => (label[p] || p).replace(/^./, (c) => c.toUpperCase());
      pane.innerHTML = `<div class="pane-h"><h2>Every scan</h2><span class="small muted">${sw.history.length} entr${sw.history.length === 1 ? 'y' : 'ies'}</span></div>
        ${sw.history.length ? `<ul class="list hist">${sw.history.map((h) => `<li><div class="grow"><b class="h-name">${esc(h.product)}</b>
          <div class="h-meta">${what(h.part)} · ${dateText(h.created_at)}${h.code && !/^OPENING-/.test(h.code) ? ` · <span class="h-code">${esc(h.code)}</span>` : ''}</div>${h.reason ? `<div class="h-why">${esc(h.reason)}${h.release_at ? ` · frees ${dateText(h.release_at)}` : ''}</div>` : ''}</div>
          <div class="h-amt"><b>${rupees(h.amount)}</b><span class="h-st ${tone(h.status)}">${ST[h.status] || esc(h.status)}</span></div></li>`).join('')}</ul>`
        : `<div class="card empty empty-state">${icon('scan', 'empty-ic')}<h3>No scans yet</h3><p class="muted">Scan the code on a %BRAND% box you sell. Each one shows here.<span class="hi">हर स्कैन यहाँ दिखेगा</span></p><a class="btn" href="/scan">Scan a product <span class="hi">प्रोडक्ट स्कैन करें</span></a></div>`}`;
    } else if (MORE.some((m) => m.id === t)) {
      await morePage(t, pane, { user, rules, refresh: async () => { sw = await api('/api/my/wallet'); } });
    } else profile(pane);
  };
  window.onhashchange = shopRoute; shopRoute();
}

function staffPage() {
  const s = user.staff;
  $('#app').innerHTML = `<div class="wrap"><div class="card"><h2>${esc(s.name)}</h2><p class="muted small">Staff of <b>${esc(user.shopName || user.name)}</b> · ${esc(s.phone)}</p>
    <p class="small">You record sales and check warranties for the shop. The points go to the shop's wallet. Only the owner can cash out or change the shop's details.</p></div>
    <div class="more-list">${[['/scan?mode=sell', 'Record a sale', 'scan'], ['/check', 'Warranty check', 'shield'], ['/sales', 'Shop warranties', 'list'], ['/notices', 'Notices', 'bell']]
      .map(([h, t, i]) => `<a class="more-row" href="${h}">${icon(i)}<span class="grow"><b>${t}</b></span>${icon('chev')}</a>`).join('')}</div>
    <button class="btn ghost" id="out" style="margin-top:14px">Sign out</button></div>`;
  $('#out').onclick = async () => { await api('/api/logout', {}); location.href = '/'; };
}

// The firms a shop buys from (admin keeps the list; up to 5).
async function distributorsCard(box) {
  const [all, mine] = await Promise.all([api('/api/distributors'), api('/api/my/distributors')]).catch(() => [null, null]);
  if (!all || !all.rows.length) { box.innerHTML = ''; return; }
  const picked = new Set(mine.rows.map((r) => r.id));
  const draw = (edit) => {
    box.innerHTML = `<div class="card"><div class="row"><h3 class="grow" style="margin:0">My distributors</h3><button class="linkbtn" id="dedit">${edit ? 'Done' : 'Change'}</button></div>
      ${edit ? `<p class="small muted">Pick the firms you buy %BRAND% from (up to 5).</p><div class="chips-pick">${all.rows.map((r) => `<button type="button" data-d="${r.id}" class="${picked.has(r.id) ? 'on' : ''}" aria-pressed="${picked.has(r.id)}">${esc(r.name)}${r.town ? `<small>${esc(r.town)}</small>` : ''}</button>`).join('')}</div><div id="derr"></div>`
        : picked.size ? `<p>${all.rows.filter((r) => picked.has(r.id)).map((r) => esc(r.name)).join(', ')}</p>` : '<p class="muted small">None picked yet.</p>'}</div>`;
    $('#dedit').onclick = async () => {
      if (!edit) return draw(true);
      try { await api('/api/my/distributors', { ids: [...picked] }); toast('Saved ✓'); draw(false); } catch (e) { showError($('#derr'), e); }
    };
    box.querySelectorAll('[data-d]').forEach((b) => b.addEventListener('click', () => { const id = +b.dataset.d; picked.has(id) ? picked.delete(id) : picked.size < 5 && picked.add(id); draw(true); }));
  };
  draw(false);
}

function profile(pane) {
  pane.innerHTML = `<div class="card"><h2>${esc(user.name || roleName(user.role))}</h2><p class="muted small">${roleName(user.role)} · ${esc(user.phone)}${user.status !== 'approved' ? ` · ${user.status}` : ''}</p>
    <label class="f" for="pn">Name</label><input id="pn" value="${esc(user.name)}">
    <div class="grid2"><div><label class="f" for="pt">Town</label><input id="pt" value="${esc(user.town)}"></div><div><label class="f" for="pp">Pin code</label><input id="pp" inputmode="numeric" maxlength="6" value="${esc(user.pin)}"></div></div>
    ${EARNERS.includes(user.role) ? `<a class="more-row" href="#kyc" style="margin:10px 0">${icon('shield')}<span class="grow"><b>Where we pay you</b><span class="small muted">UPI or bank <span class="hi">केवाईसी और भुगतान</span></span></span>${icon('chev')}</a>` : ''}
    <label class="check"><input type="checkbox" id="po" ${user.consentOffers ? 'checked' : ''}> <span>Send me offers and new products</span></label>
    <div id="pe"></div><button class="btn" id="psave">Save</button></div>
    ${SHOPS.includes(user.role) ? `<div id="dists"></div><a class="more-row" href="/staff" style="margin:10px 0">${icon('users')}<span class="grow"><b>My staff</b><span class="small muted">Let your counter staff record sales with their own number</span></span>${icon('chev')}</a>` : ''}
    <button class="btn ghost" id="out">Sign out</button>
    <details class="fold"><summary>Delete my data</summary><p class="note">Removes your name, number, photos and locations. Warranty records stay without your name. <a href="/privacy">What we keep</a></p>
      <button class="btn ghost danger" id="del" style="margin-top:8px">Delete my data</button></details>`;
  const save = $('#psave');
  save.onclick = once(save, async () => {
    try { const r = await api('/api/profile', { name: $('#pn').value, town: $('#pt').value, pin: $('#pp').value, offers: $('#po').checked }); Object.assign(user, r.user); toast('Saved ✓'); }
    catch (e) { showError($('#pe'), e); }
  });
  $('#out').onclick = async () => { await api('/api/logout', {}); location.href = '/'; };
  if ($('#dists')) distributorsCard($('#dists'));
  $('#del').onclick = async () => {
    if (!confirm('Delete your details from %FIRM%? This cannot be undone.')) return;
    await api('/api/my/delete', {}); location.href = '/';
  };
}

// Which page: runs last, once every const above is set.
if (!user) location.replace(`/login?next=${encodeURIComponent('/me' + location.hash)}`);
else if (user.role === 'admin' || user.role === 'godown') location.replace('/admin');
else if (user.role === 'customer') location.replace('/'); // no customer accounts any more
else if (EARNERS.includes(user.role) && ['pending', 'rejected'].includes(user.status)) location.replace('/pending');
else if (user.staff) { bar(user); staffPage(); }
else if (isElec(user)) famMe();
else { bar(user); wallet(); }
