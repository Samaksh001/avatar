import React, { useEffect, useState } from 'react';
import { useCompany } from '../app/company';
import { AppMark, useAppName } from '../components/brand/AppMark';

export const CHOICE_KEY = 'avatar.app.choice';
export const SHOP_URL = '/r';
export const ELECTRICIAN_URL = 'https://www.example.com/?from=avatar-app';
type Choice = 'shop' | 'electrician';
const target = (c: Choice) => (c === 'shop' ? SHOP_URL : ELECTRICIAN_URL);

function remember(c: Choice | null) {
  try { if (c) localStorage.setItem(CHOICE_KEY, c); else localStorage.removeItem(CHOICE_KEY); } catch {  }
}
function stored(): Choice | null {
  try { const v = localStorage.getItem(CHOICE_KEY); return v === 'shop' || v === 'electrician' ? v : null; } catch { return null; }
}

type Lang = 'hi' | 'en';
const LANG_KEY = 'avatar.retailer.lang';
function storedLang(): Lang | null {
  try { const v = localStorage.getItem(LANG_KEY); return v === 'hi' || v === 'en' ? v : null; } catch { return null; }
}
function keepLang(l: Lang) { try { localStorage.setItem(LANG_KEY, l); } catch {  } }

const TEXT = {
  hi: {
    who: 'आप कौन हैं?', shop: 'मेरी दुकान है', shopSub: 'ऑर्डर भेजें, बिल और बकाया देखें, स्कीम',
    elec: 'मैं इलेक्ट्रीशियन हूँ', elecSub: 'QR स्कैन करें, पैसे सीधे UPI में',
    later: 'बाद में खाता पेज से "ऐप बदलें" कर सकते हैं।',
    privacy: 'प्राइवेसी नीति', del: 'खाता हटाएँ',
  },
  en: {
    who: 'Who are you?', shop: 'I run a shop', shopSub: 'Send orders, see bills and dues, schemes',
    elec: 'I am an electrician', elecSub: 'Scan the QR, get paid straight to UPI',
    later: 'You can switch later from your account page.',
    privacy: 'Privacy policy', del: 'Delete your account',
  },
} as const;

function ShopPicture() {
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
      <rect x="0" y="0" width="200" height="120" fill="#f1e8f4" />
      <rect x="30" y="34" width="140" height="80" rx="4" fill="#fff" stroke="var(--accent)" strokeWidth="3" />
      {[0, 1, 2, 3, 4, 5, 6].map((k) => (
        <path key={k} d={`M${24 + k * 22} 18h22v16c0 6-5 10-11 10s-11-4-11-10Z`} fill={k % 2 ? '#fff' : 'var(--accent)'} stroke="var(--accent)" strokeWidth="2.5" />
      ))}
      <rect x="22" y="12" width="156" height="8" rx="3" fill="#5c3367" />
      <path d="M44 62h112M44 84h112" stroke="#c9b3d0" strokeWidth="3" />
      {[50, 70, 120, 140].map((x) => <rect key={x} x={x} y="48" width="14" height="14" rx="2" fill="#E31E24" opacity="0.85" />)}
      {[56, 82, 108, 134].map((x) => (
        <g key={x}><circle cx={x} cy="75" r="6" fill="#ffd54a" stroke="#d9a400" strokeWidth="1.5" /><rect x={x - 3} y="80" width="6" height="4" fill="#9a9ca6" /></g>
      ))}
      <rect x="38" y="92" width="124" height="22" rx="3" fill="var(--accent)" />
      <rect x="86" y="98" width="28" height="10" rx="2" fill="#fff" opacity="0.9" />
    </svg>
  );
}

function ElectricianPicture() {
  return (
    <svg viewBox="0 0 200 120" className="h-full w-full" aria-hidden>
      <rect x="0" y="0" width="200" height="120" fill="#fdeaea" />
      <rect x="22" y="40" width="64" height="66" rx="6" fill="#fff" stroke="#E31E24" strokeWidth="3" />
      <g fill="#121318">
        <rect x="34" y="52" width="14" height="14" /><rect x="60" y="52" width="14" height="14" /><rect x="34" y="78" width="14" height="14" />
        <rect x="52" y="70" width="6" height="6" /><rect x="62" y="80" width="8" height="8" /><rect x="52" y="86" width="6" height="6" />
      </g>
      <path d="M40 30c0-12 28-12 28 0" fill="none" stroke="#E31E24" strokeWidth="3" />
      <circle cx="54" cy="22" r="9" fill="#ffd54a" stroke="#d9a400" strokeWidth="2" />
      <rect x="104" y="18" width="50" height="92" rx="9" fill="#121318" />
      <rect x="109" y="27" width="40" height="70" rx="3" fill="#fff" />
      <path d="M115 40h-4v-6h6M143 34h4v6M147 84v6h-6M117 90h-6v-6" fill="none" stroke="#E31E24" strokeWidth="2.5" />
      <path d="M113 62h32" stroke="#E31E24" strokeWidth="2" />
      <path d="M90 62h12" stroke="#E31E24" strokeWidth="3" strokeDasharray="3 3" />
      <circle cx="170" cy="40" r="17" fill="#1f9d55" />
      <text x="170" y="47" textAnchor="middle" fontSize="20" fontWeight="800" fill="#fff">₹</text>
      <path d="M156 66l8 8 16-18" fill="none" stroke="#1f9d55" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PictureCard({ onPick, picture, title, sub, tone }: { onPick: () => void; picture: React.ReactNode; title: string; sub: string; tone: 'plum' | 'red' }) {
  const bar = tone === 'plum' ? 'bg-[var(--accent)]' : 'bg-[#E31E24]';
  return (
    <button type="button" onClick={onPick}
      className="block w-full overflow-hidden rounded-[24px] border border-[#e3e5eb] bg-white text-left shadow-[0_10px_28px_-14px_rgba(18,19,24,0.35)] transition-transform active:scale-[0.98] focus-visible:outline focus-visible:outline-4 focus-visible:outline-[var(--accent)]/40">
      <span className="block aspect-[5/3] w-full">{picture}</span>
      <span className={`flex items-center gap-3 px-4 py-3 text-white ${bar}`}>
        <span className="min-w-0 flex-1">
          <span className="block text-[21px] font-extrabold leading-tight">{title}</span>
          <span className="mt-0.5 block text-[14px] leading-snug text-white/90">{sub}</span>
        </span>
        <span aria-hidden className="text-[28px] font-bold">›</span>
      </span>
    </button>
  );
}

function LangTile({ onPick, glyph, name, lang }: { onPick: () => void; glyph: string; name: string; lang: Lang }) {
  return (
    <button type="button" onClick={onPick} lang={lang}
      className="flex aspect-square w-full flex-col items-center justify-center gap-2 rounded-[24px] border-2 border-[#e3e5eb] bg-white shadow-[0_10px_28px_-14px_rgba(18,19,24,0.35)] transition-transform active:scale-[0.97] focus-visible:outline focus-visible:outline-4 focus-visible:outline-[var(--accent)]/40">
      <span className="grid h-20 w-20 place-items-center rounded-full bg-[#f1e8f4] text-[44px] font-extrabold text-[var(--accent)]">{glyph}</span>
      <span className="text-[22px] font-extrabold text-[#121318]">{name}</span>
    </button>
  );
}

export default function StartPage() {
  const appName = useAppName();
  const legalName = useCompany((s) => s.profile.company.legalName);
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState<Lang | null>(null);
  useEffect(() => {
    document.title = appName;
    const qs = new URLSearchParams(window.location.search);
    const pick = qs.get('pick');
    if (pick === 'shop' || pick === 'electrician') { remember(pick); window.location.replace(withLang(target(pick), storedLang())); return; }
    if (qs.get('switch')) { remember(null); setLang(storedLang()); setReady(true); return; }
    const c = stored();
    if (c) { window.location.replace(withLang(target(c), storedLang())); return; }
    setLang(storedLang());
    setReady(true);
  }, []);
  useEffect(() => { if (lang) document.documentElement.lang = lang; }, [lang]);
  const go = (c: Choice) => { remember(c); window.location.assign(withLang(target(c), lang)); };
  const pickLang = (l: Lang) => { keepLang(l); setLang(l); };
  if (!ready) return <div className="h-screen bg-[#f3f4f8]" />;

  const header = (
    <div className="flex items-center gap-3">
      <AppMark className="h-12 w-12 rounded-[14px] text-[22px]" />
      <div>
        <h1 translate="no" className="text-[22px] font-extrabold leading-tight">{lang === 'hi' && appName === 'Avatar' ? 'अवतार' : appName}</h1>
        {lang && legalName && <p className="text-[13px] text-[#686b76]">{legalName}</p>}
      </div>
    </div>
  );

  if (!lang) {
    return (
      <div className="h-screen overflow-y-auto bg-[#f3f4f8] text-[#121318]">
        <main className="mx-auto flex min-h-full max-w-[480px] flex-col px-4 pb-6 pt-8">
          {header}
          <div className="mt-10 flex flex-1 flex-col justify-center">
            <div className="grid grid-cols-2 gap-4">
              <LangTile lang="hi" glyph="अ" name="हिंदी" onPick={() => pickLang('hi')} />
              <LangTile lang="en" glyph="A" name="English" onPick={() => pickLang('en')} />
            </div>
          </div>
        </main>
      </div>
    );
  }

  const t = TEXT[lang];
  return (
    <div className="h-screen overflow-y-auto bg-[#f3f4f8] text-[#121318]">
      <main lang={lang} className="mx-auto flex min-h-full max-w-[480px] flex-col px-4 pb-6 pt-8">
        <div className="flex items-start justify-between gap-3">
          {header}
          <button type="button" onClick={() => setLang(null)}
            className="mt-1 shrink-0 rounded-full border border-[#d5d7de] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#3a3c45]">
            {lang === 'hi' ? 'A · English' : 'अ · हिंदी'}
          </button>
        </div>
        <h2 className="mt-7 text-[22px] font-extrabold">{t.who}</h2>
        <div className="mt-4 space-y-4">
          <PictureCard tone="plum" picture={<ShopPicture />} title={t.shop} sub={t.shopSub} onPick={() => go('shop')} />
          <PictureCard tone="red" picture={<ElectricianPicture />} title={t.elec} sub={t.elecSub} onPick={() => go('electrician')} />
        </div>
        <p className="mt-5 text-center text-[13px] leading-relaxed text-[#686b76]">{t.later}</p>
        <nav className="mt-auto flex justify-center gap-4 pt-6 text-[13px] font-semibold text-[#686b76]">
          <a className="underline" href="/privacy">{t.privacy}</a>
          <a className="underline" href="/delete-account">{t.del}</a>
        </nav>
      </main>
    </div>
  );
}

function withLang(url: string, l: Lang | null) {
  if (!l || !url.startsWith('http')) return url;
  return url + (url.includes('?') ? '&' : '?') + 'lang=' + l;
}
