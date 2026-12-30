import React, { useEffect, useState } from 'react';
import { BigButton, Field, InlineError, MCard, MInput, MTextarea, Notice, SectionTitle, Skeleton } from '../mobile/ui';
import { api, SignedOut } from './api';
import { langOfProfile, tr, useLang, useT } from './lang';
import { useLoad, type SignedOutFn } from './shared';
import { useCompany, useElectrical } from '../app/company';

const SHOP_TYPES = ['Electrical shop', 'Lighting showroom', 'Hardware & sanitary', 'Electrician / contractor', 'Builder supply', 'Other'];
const ANY_SHOP_TYPES = ['Shop', 'Wholesaler', 'Showroom', 'Contractor', 'Other'];
const SIZES = ['Small counter', 'Medium shop', 'Big shop', 'Showroom with display'];
const CUSTOMERS = ['Homes', 'Electricians', 'Builders', 'Shops', 'Offices', 'Government work', 'Hotels', 'Farms'];
const SELLS = ['LED lights', 'Panels & downlights', 'Decorative lights', 'Outdoor & street lights', 'Fans', 'Water heaters', 'Appliances', 'Switches & sockets', 'MCB & DB', 'Wires & cables', 'Pipes & conduit', 'Solar', 'Inverters'];
const BANDS = ['Under ₹50,000', '₹50,000 – 2 lakh', '₹2 – 5 lakh', '₹5 – 10 lakh', 'Over ₹10 lakh'];
const INTERESTS = ['New products', 'Schemes & gifts', 'Credit', 'Product training', 'Display material', 'Fast delivery', 'Electrician meets'];
const LANGS = ['Hindi', 'English', 'Hinglish'];
const HILL_LANG = 'Kumaoni / Garhwali'; // spoken in Uttarakhand only

function Chips({ options, value, onChange, multi }: { options: string[]; value: string | string[]; onChange: (v: any) => void; multi?: boolean }) {
  const t = useT();
  const has = (o: string) => (multi ? (value as string[] || []).includes(o) : value === o);
  const toggle = (o: string) => {
    if (!multi) return onChange(value === o ? '' : o);
    const cur = new Set((value as string[]) || []);
    if (cur.has(o)) cur.delete(o); else cur.add(o);
    onChange([...cur]);
  };
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button key={o} type="button" onClick={() => toggle(o)} aria-pressed={has(o)}
          className={`rounded-full border px-3 py-1.5 text-[13px] font-semibold ${has(o) ? 'border-[var(--accent)] bg-[var(--accent)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{t(o)}</button>
      ))}
    </div>
  );
}

export function ProfileScreen({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const electrical = useElectrical();
  const state = useCompany((s) => s.profile.company.state);
  const loaded = useLoad(() => api.profile(), [], onSignedOut);
  const [p, setP] = useState<Record<string, any>>({});
  const [consent, setConsent] = useState(false);
  const { lang, t, line, setLang } = useLang();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'green' | 'red' | 'amber'; text: string } | null>(null);
  useEffect(() => { if (loaded.data) { setP(loaded.data.profile || {}); setConsent(!!loaded.data.consentAt); } }, [loaded.data]);
  const set = (k: string) => (v: any) => setP((cur) => ({ ...cur, [k]: v }));
  const text = (k: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => <MInput value={p[k] || ''} onChange={(e) => set(k)(e.target.value)} {...props} />;

  function locate() {
    if (!navigator.geolocation) { setMsg({ tone: 'amber', text: t('This phone cannot share its location.') }); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => { setP((cur) => ({ ...cur, lat: pos.coords.latitude, lng: pos.coords.longitude, locationAt: new Date().toISOString() })); setMsg({ tone: 'green', text: t('Location added. Save to keep it.') }); },
      () => setMsg({ tone: 'amber', text: t('Location was not shared. You can allow it in the phone settings and try again.') }),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }
  async function save() {
    setBusy(true); setMsg(null);
    try { const r = await api.saveProfile(p, consent); const l = langOfProfile(p.language); if (l) setLang(l); setMsg({ tone: 'green', text: tr(l || lang, 'Saved. Your profile is {p}% complete.', { p: r.complete }) }); loaded.reload(); }
    catch (e: any) { if (e instanceof SignedOut) onSignedOut(); else setMsg({ tone: 'red', text: e?.message || 'Could not save.' }); }
    finally { setBusy(false); }
  }

  if (loaded.loading && !loaded.data) return <Skeleton rows={8} />;
  if (loaded.error) return <InlineError error={loaded.error} onRetry={loaded.reload} />;
  return (
    <div className="space-y-4 pb-6">
      <MCard className="space-y-2 p-4">
        <div className="text-[16px] font-bold">{t('Tell Avatar about your shop')}</div>
        <p className="text-[13px] text-[var(--text-3)]">{t('So we can show you the right products and schemes, plan deliveries and wish you on your days. Fill only what you like.')} {loaded.data ? t('Done: {p}%', { p: loaded.data.complete }) : ''}</p>
        <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-3)]"><div className="h-full bg-[var(--accent)]" style={{ width: `${loaded.data?.complete || 0}%` }} /></div>
      </MCard>

      <div className="space-y-3">
        <SectionTitle>{t('You')}</SectionTitle>
        <Field label={t("Owner's name")}>{text('ownerName')}</Field>
        <Field label={t('Who places orders (if someone else)')}>{text('contactName')}</Field>
        <Field label={t('WhatsApp number')}>{text('whatsapp', { inputMode: 'tel' })}</Field>
        <Field label={t('Email')}>{text('email', { inputMode: 'email', autoCapitalize: 'none' })}</Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('Birthday')}>{text('birthday', { type: 'date' })}</Field>
          <Field label={t('Anniversary')}>{text('anniversary', { type: 'date' })}</Field>
        </div>
        <Field label={t('Language you prefer')}><Chips options={!state || /uttarakhand/i.test(state) || p.language === HILL_LANG ? [...LANGS, HILL_LANG] : LANGS} value={p.language || ''} onChange={set('language')} /></Field>
        <Field label={t('Best time to call')}>{text('bestTime', { placeholder: t('e.g. 11 am to 1 pm') })}</Field>
      </div>

      <div className="space-y-3">
        <SectionTitle>{t('Your shop')}</SectionTitle>
        <Field label={t('Type of shop')}><Chips options={electrical ? SHOP_TYPES : ANY_SHOP_TYPES} value={p.shopType || ''} onChange={set('shopType')} /></Field>
        <Field label={t('Size')}><Chips options={SIZES} value={p.shopSize || ''} onChange={set('shopSize')} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('People working')}>{text('staff', { inputMode: 'numeric' })}</Field>
          <Field label={t('Years in business')}>{text('yearsInBusiness', { inputMode: 'numeric' })}</Field>
        </div>
        <Field label={t('Who buys from you')}><Chips multi options={electrical ? CUSTOMERS : CUSTOMERS.filter((c) => c !== 'Electricians')} value={p.customers || []} onChange={set('customers')} /></Field>
        {electrical && <Field label={t('Electricians who buy from you (about)')}>{text('electricians', { inputMode: 'numeric' })}</Field>}
        {electrical && <Field label={t('What you sell')}><Chips multi options={SELLS} value={p.sells || []} onChange={set('sells')} /></Field>}
        <Field label={t('Brands you keep')}>{text('brands', electrical ? { placeholder: t('e.g. Havells, Syska, Anchor') } : {})}</Field>
        <Field label={t(electrical ? 'Electrical goods you buy in a month (all suppliers)' : 'Goods you buy in a month (all suppliers)')}><Chips options={BANDS} value={p.monthlyPurchase || ''} onChange={set('monthlyPurchase')} /></Field>
        <Field label={t('What would help you most')}><Chips multi options={electrical ? INTERESTS : INTERESTS.filter((c) => c !== 'Electrician meets')} value={p.interests || []} onChange={set('interests')} /></Field>
        <Field label={t('Shop location')}>
          <div className="flex items-center gap-2">
            <button type="button" onClick={locate} className="rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold text-[var(--accent-text)]">{t("Use my shop's location")}</button>
            <span className="text-[12px] text-[var(--text-3)]">{t(p.lat ? 'Added' : 'Only when you tap; helps delivery')}</span>
          </div>
        </Field>
        <Field label={t('Anything else')}>{<MTextarea rows={2} value={p.notes || ''} onChange={(e) => set('notes')(e.target.value)} />}</Field>
      </div>

      { }
      <label className={`flex items-start gap-3 rounded-[var(--r-lg)] border bg-[var(--surface)] p-3 ${consent ? 'border-[var(--border)]' : 'border-[var(--warn)]'}`}>
        <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />
        <span className="text-[12.5px] leading-relaxed text-[var(--text-2)]">{t('I agree to share these details with Avatar Electricals to get products, offers, schemes, deliveries and messages suited to my shop. Avatar will not sell them. I can change or remove them here, or ask my salesman to delete them.')}</span>
      </label>
      {msg && <Notice tone={msg.tone}>{line(msg.text)}</Notice>}
      <BigButton onClick={save} disabled={busy || !consent}>{busy ? t('Saving…') : t('Save my shop details')}</BigButton>
      {!consent && <p className="text-center text-[12.5px] font-semibold text-[var(--warn)]">↑ {t('Tick the box above to save')}</p>}
    </div>
  );
}
