import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { useApp } from '../../app/store';
import { NAV } from '../../app/nav';
import { readable, saveCompany, useCompany, type CompanyProfile, type FirmRow } from '../../app/company';
import { ALWAYS_ON, DEFAULT_PROFILE, ROLE_KEYS, VOUCHER_CLASSES, WORD_KEYS, brandText, wordText } from '../../../server/lib/companyProfileCore.mjs';
import { Btn, Card, Hero, Note, Spinner, lakh, n0 } from '../expenses/look';
import { Dialog, Toasts, toast } from '../priceBook/ui';
import { Field, TextField, Tick, grid, smallLogo } from './form';
import { CLASS_NAMES, loadTallyNames, previewVouchers, type Preview, type TallyNames } from './tallyApi';

type Tab = 'company' | 'firms' | 'brand' | 'tally' | 'rules' | 'menus' | 'roles';
const TABS: { key: Tab; label: string }[] = [
  { key: 'company', label: 'Company' }, { key: 'firms', label: 'Firms' }, { key: 'brand', label: 'Brand & items' }, { key: 'tally', label: 'Tally names' },
  { key: 'rules', label: 'Money & service rules' }, { key: 'menus', label: 'Menus & words' }, { key: 'roles', label: 'Roles' },
];
const SUB: Record<Tab, string> = {
  company: 'The name, logo and colour people see, and the contact details printed on papers.',
  firms: 'Short names, order and which firms get a button.',
  brand: 'Tell the app which items are your own brand.',
  tally: 'Match your Tally voucher types, and say how orders are written into Tally.',
  rules: 'Days, fees and limits used in alerts and lists.',
  menus: 'Hide what you do not use, and use your own words.',
  roles: 'The names people see for each role. Rights do not change.',
};

/** What is typed on the page. Numbers stay as typed text until Save checks them. */
interface Draft {
  app: CompanyProfile['app']; company: CompanyProfile['company'];
  firms: { key: string; name: string; short: string; hidden: boolean }[];
  brand: { mode: string; name: string; words: string; groups: string[]; otherWords: string; shopsSeeOnlyOwn: boolean };
  tallyOrder: CompanyProfile['tallyOrder']; voucherClasses: Record<string, string>;
  nums: Record<string, string>; townShorts: string;
  modulesOff: string[]; words: Record<string, string>; roleNames: Record<string, string>;
}
const PARTS: Record<Tab, (keyof Draft)[]> = {
  company: ['app', 'company'], firms: ['firms'], brand: ['brand'], tally: ['tallyOrder', 'voucherClasses'], rules: ['nums', 'townShorts'], menus: ['modulesOff', 'words'], roles: ['roleNames'],
};
interface NumRule { group: 'money' | 'service' | 'field'; field: string; label: string; help: string; min: number; max: number; unit: string; clear?: boolean }
const NUMS: NumRule[] = [
  { group: 'money', field: 'creditDays', label: 'Credit days', help: 'Used when neither the bill nor the shop has its own days.', min: 0, max: 365, unit: 'days' },
  { group: 'money', field: 'inactiveDays', label: 'Inactive after', help: 'A shop or item with no sale for this long is called inactive.', min: 7, max: 730, unit: 'days' },
  { group: 'money', field: 'minBillValue', label: 'Smallest bill that counts', help: 'Smaller bills do not count in task goals. 0 counts every bill.', min: 0, max: 10000000, unit: 'rupees' },
  { group: 'service', field: 'visitEveryDays', label: 'Visit each service centre every', help: 'Used for the next visit date of a centre.', min: 1, max: 365, unit: 'days' },
  { group: 'service', field: 'safetyDays', label: 'Extra spare stock to keep', help: 'Extra days of spares a centre should hold.', min: 0, max: 180, unit: 'days' },
  { group: 'service', field: 'slaHours', label: 'Time to close a complaint', help: 'After this a complaint is past its time.', min: 1, max: 720, unit: 'hours' },
  { group: 'service', field: 'lateDays', label: 'Complaint is late after', help: 'Late complaints are shown in red.', min: 1, max: 90, unit: 'days' },
  { group: 'service', field: 'feeTown', label: 'Visit fee in town', help: 'Filled in by itself on a new home visit.', min: 0, max: 100000, unit: 'rupees' },
  { group: 'service', field: 'feeOutside', label: 'Visit fee outside town', help: 'For a visit outside the town.', min: 0, max: 100000, unit: 'rupees' },
  { group: 'field', field: 'visitRadiusMetres', label: 'Distance allowed from the shop', help: 'A visit started farther away is marked.', min: 20, max: 20000, unit: 'metres' },
  { group: 'field', field: 'mapLat', label: 'Map centre, latitude', help: 'Empty = the map finds your shops by itself.', min: -90, max: 90, unit: '', clear: true },
  { group: 'field', field: 'mapLng', label: 'Map centre, longitude', help: 'Empty = the map finds your shops by itself.', min: -180, max: 180, unit: '', clear: true },
  { group: 'field', field: 'mapZoom', label: 'Map zoom', help: '5 shows India, 12 shows a town.', min: 2, max: 18, unit: '', clear: true },
];
const splitWords = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

function draftOf(p: CompanyProfile, firms: FirmRow[]): Draft {
  return {
    app: { ...p.app }, company: { ...p.company },
    firms: firms.map((f) => ({ key: f.key, name: f.name, short: p.firms[f.key]?.short || '', hidden: f.hidden })),
    brand: { ...p.brand, words: p.brand.words.join(', '), otherWords: p.brand.otherWords.join(', '), groups: [...p.brand.groups] },
    tallyOrder: { ...p.tallyOrder }, voucherClasses: { ...p.voucherClasses },
    nums: Object.fromEntries(NUMS.map((r) => [r.field, String((p[r.group] as Record<string, unknown>)[r.field] ?? '')])),
    townShorts: Object.entries(p.field.townShorts || {}).map(([k, v]) => `${k} = ${v}`).join(', '),
    modulesOff: [...p.modulesOff].sort(), words: { ...p.words }, roleNames: { ...p.roleNames },
  };
}

function patchOf(tab: Tab, d: Draft, p: CompanyProfile): Parameters<typeof saveCompany>[0] {
  if (tab === 'company') return { app: d.app, company: d.company };
  if (tab === 'firms') {
    if (d.firms.length && d.firms.every((f) => f.hidden)) throw new Error('Keep at least one firm showing.');
    // Firms whose books are not here today keep their saved names.
    return { firms: { ...p.firms, ...Object.fromEntries(d.firms.map((f, i) => [f.key, { short: f.short.trim(), order: i + 1, hidden: f.hidden }])) } };
  }
  if (tab === 'brand') return { brand: { ...d.brand, mode: d.brand.mode as CompanyProfile['brand']['mode'], words: splitWords(d.brand.words), otherWords: splitWords(d.brand.otherWords) } };
  if (tab === 'tally') return { tallyOrder: d.tallyOrder, voucherClasses: d.voucherClasses };
  if (tab === 'menus') return { modulesOff: d.modulesOff, words: d.words };
  if (tab === 'roles') return { roleNames: d.roleNames };
  const out: Record<string, Record<string, number | null>> = { money: {}, service: {}, field: {} };
  for (const r of NUMS) {
    const typed = d.nums[r.field].trim();
    if (!typed && r.clear) { out[r.group][r.field] = null; continue; }
    const v = Number(typed);
    if (!typed || !Number.isFinite(v) || v < r.min || v > r.max) throw new Error(`${r.label}: type a number from ${n0(r.min)} to ${n0(r.max)}.`);
    out[r.group][r.field] = v;
  }
  if ((out.field.mapLat == null) !== (out.field.mapLng == null)) throw new Error('Fill both latitude and longitude, or leave both empty.');
  const towns = splitWords(d.townShorts).map((x) => x.split('=').map((y) => y.trim()));
  if (towns.some((t) => t.length !== 2 || !t[0] || !t[1])) throw new Error('Short town names: write each one as SHORT = Town, with a comma between them.');
  return { ...out, field: { ...out.field, townShorts: Object.fromEntries(towns) } };
}

// Kept when the person leaves with the Back button, so what was typed is still here when they return.
let kept: { tab: Tab; draft: Draft; seen: CompanyProfile } | null = null;

export default function CompanySettingsPage() {
  const role = useAuth((s) => s.user?.role);
  if (role !== 'Admin') return <Note tone="warn">Only an Admin can open the company settings.</Note>;
  return <Settings />;
}

function Settings() {
  const { profile, firms, loaded } = useCompany();
  const refresh = useApp((s) => s.refresh);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') as Tab;
  const tab: Tab = TABS.some((t) => t.key === asked) ? asked : 'company';
  const saved = useMemo(() => draftOf(profile, firms), [profile, firms]);
  const [draft, setDraft] = useState<Draft>(() => (kept && kept.tab === tab ? kept.draft : saved));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [leaveTo, setLeaveTo] = useState<string | null>(null);
  const [tally, setTally] = useState<TallyNames | null>(null);
  const [tallyError, setTallyError] = useState('');

  const dirty = PARTS[tab].some((k) => JSON.stringify(draft[k]) !== JSON.stringify(saved[k]));
  const last = useRef({ dirty, tab, draft, saved });
  // The settings this draft was made from. Save sends only what is different from them.
  const seen = useRef(kept && kept.tab === tab ? kept.seen : profile);
  const startFrom = (d: Draft) => { seen.current = useCompany.getState().profile; setDraft(d); };
  // New values from the server come in, unless the person is in the middle of typing.
  useEffect(() => {
    const before = last.current;
    if (before.saved !== saved && !before.dirty) startFrom(saved);
  }, [saved]);
  useEffect(() => { last.current = { dirty, tab, draft, saved }; });
  useEffect(() => { kept = null; return () => { const l = last.current; kept = l.dirty ? { tab: l.tab, draft: l.draft, seen: seen.current } : null; }; }, []);

  useEffect(() => {
    if (!dirty) return undefined;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || a.target === '_blank' || a.hasAttribute('download') || e.ctrlKey || e.metaKey || e.shiftKey || a.origin !== window.location.origin) return;
      e.preventDefault(); e.stopPropagation();
      setLeaveTo(a.pathname + a.search);
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => { window.removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, [dirty]);

  const readTally = useCallback(async () => {
    try { const r = await loadTallyNames(); setTally(r); setTallyError(''); return r; } catch (e) { setTallyError((e as Error).message); return null; }
  }, []);
  useEffect(() => { if (tab === 'tally' || tab === 'brand') readTally(); }, [tab, readTally]);
  // After a change to the voucher types the books are read again. The figures refresh when that is done.
  const reloading = !!tally?.reloading;
  useEffect(() => {
    if (!reloading) return undefined;
    const t = setInterval(async () => { const r = await readTally(); if (r && !r.reloading) { refresh(); toast('The books are read again. All figures now use your settings.'); } }, 1500);
    return () => clearInterval(t);
  }, [reloading, readTally, refresh]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => { setError(''); setDraft((d) => ({ ...d, [k]: v })); };
  const go = (to: string) => {
    const next = to.startsWith('/company-settings') ? new URLSearchParams(to.split('?')[1] || '').get('tab') : null;
    startFrom(saved); setError(''); setLeaveTo(null); last.current.dirty = false;
    if (to.startsWith('/company-settings')) setParams(next ? { tab: next } : {}); else navigate(to);
  };
  const pickTab = (t: Tab) => { if (t === tab) return; if (dirty) setLeaveTo(`/company-settings?tab=${t}`); else go(`/company-settings?tab=${t}`); };

  const save = async () => {
    setError(''); setBusy(true);
    try {
      const changed = await saveCompany(patchOf(tab, draft, seen.current), seen.current);
      const s = useCompany.getState();
      const fresh = draftOf(s.profile, s.firms);
      startFrom(fresh); last.current = { ...last.current, dirty: false };
      if (changed.includes('voucherClasses') || changed.includes('brand')) setTally((t) => (t ? { ...t, reloading: true } : t));
      toast(changed.includes('voucherClasses') || changed.includes('brand') ? 'Saved. The books are being read again; this takes a moment.' : 'Saved. Everybody sees it the next time they open the app.');
      return true;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  };

  if (!loaded) return <Spinner />;
  const body = { draft, set, tally, tallyError };
  return (
    <div className="pb" style={{ display: 'grid', gap: 14 }}>
      <Hero<Tab> eyebrow="Control" title="Company settings" sub={SUB[tab]} tabs={TABS} tab={tab} onTab={pickTab} />
      {reloading && <Note tone="warn">The books are being read again with your new settings. Figures may still be the old ones for a moment.</Note>}
      {tab === 'company' && <CompanyTab {...body} />}
      {tab === 'firms' && <FirmsTab {...body} />}
      {tab === 'brand' && <BrandTab {...body} saved={saved} />}
      {tab === 'tally' && <TallyTab {...body} saved={saved} />}
      {tab === 'rules' && <RulesTab {...body} />}
      {tab === 'menus' && <MenusTab {...body} />}
      {tab === 'roles' && <RolesTab {...body} />}
      <div className="pb-card" style={{ position: 'sticky', bottom: 8, zIndex: 5, padding: 12, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', boxShadow: '0 -4px 18px rgba(0,0,0,.06)' }}>
        <Btn tone="primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving...' : 'Save'}</Btn>
        {dirty && <Btn disabled={busy} onClick={() => { startFrom(saved); setError(''); }}>Undo changes</Btn>}
        <span role={error ? 'alert' : undefined} style={{ fontSize: 'var(--t-sm)', color: error ? 'var(--bad)' : 'var(--text-3)' }}>{error || (dirty ? 'You have changes that are not saved.' : 'Everything is saved.')}</span>
      </div>
      {tab === 'company' && <CopyCard profile={profile} />}
      {leaveTo && (
        <Dialog title="Save your changes first?" onClose={() => setLeaveTo(null)} footer={<>
          <Btn onClick={() => setLeaveTo(null)}>Stay here</Btn>
          <Btn tone="danger" onClick={() => go(leaveTo)}>Leave without saving</Btn>
          <Btn tone="primary" disabled={busy} onClick={async () => { const to = leaveTo; if (await save()) { setLeaveTo(null); if (to.startsWith('/company-settings')) setParams({ tab: new URLSearchParams(to.split('?')[1]).get('tab') || 'company' }); else navigate(to); } else setLeaveTo(null); }}>Save and go</Btn>
        </>}>
          <p>What you changed on this tab is not saved yet.</p>
        </Dialog>
      )}
      <Toasts />
    </div>
  );
}

interface TabProps { draft: Draft; set: <K extends keyof Draft>(k: K, v: Draft[K]) => void; tally: TallyNames | null; tallyError: string }

const COLOURS = [['Standard', ''], ['Green', '#15803d'], ['Blue', '#1d4ed8'], ['Red', '#b91c1c'], ['Orange', '#c2410c'], ['Teal', '#0f766e'], ['Black', '#334155']];

function CompanyTab({ draft, set }: TabProps) {
  const { app, company } = draft;
  const [logoError, setLogoError] = useState('');
  const okColour = !app.accent || /^#[0-9a-f]{6}$/i.test(app.accent);
  const colour = okColour && app.accent ? `rgb(${readable(app.accent.toLowerCase()).join(' ')})` : '#7a4788';
  const co = (k: keyof CompanyProfile['company']) => ({ value: company[k], onChange: (v: string) => set('company', { ...company, [k]: v }) });
  const pick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    try { setLogoError(''); set('app', { ...app, logo: await smallLogo(file) }); } catch (err) { setLogoError((err as Error).message); }
  };
  const mark = (size: number) => (app.logo
    ? <img src={app.logo} alt="" style={{ width: size, height: size, objectFit: 'contain' }} />
    : <span style={{ width: size, height: size, borderRadius: size / 4, background: colour, color: '#fff', display: 'grid', placeItems: 'center', fontWeight: 700 }}>{(app.name.trim()[0] || 'A').toUpperCase()}</span>);
  return (
    <>
      <div style={{ display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))' }}>
        <Card title="App look" pad>
          <div style={{ display: 'grid', gap: 14 }}>
            <TextField label="App name" help="Shown on the menu, login page, browser tab and phone apps." maxLength={40} value={app.name} onChange={(name) => set('app', { ...app, name })} />
            <TextField label="Small line under the name" maxLength={40} value={app.tagline} onChange={(tagline) => set('app', { ...app, tagline })} />
            <Field label="Colour" help="Very light colours are made darker, so white text can be read on them.">
              <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                <input type="color" aria-label="Pick a colour" value={okColour && app.accent ? app.accent : '#7a4788'} onChange={(e) => set('app', { ...app, accent: e.target.value })} style={{ width: 40, height: 32, padding: 2, border: '1px solid var(--border)', borderRadius: 6, background: 'var(--surface)' }} />
                <input className="pb-input" aria-label="Colour code" placeholder="#15803d" value={app.accent} onChange={(e) => set('app', { ...app, accent: e.target.value.trim() })} style={{ width: 100 }} />
              </span>
            </Field>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {COLOURS.map(([name, code]) => <Btn key={name} small onClick={() => set('app', { ...app, accent: code })}><i style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 9, marginRight: 6, background: code || '#7a4788' }} />{name}</Btn>)}
            </div>
            <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
              {mark(56)}
              <div style={{ display: 'grid', gap: 6 }}>
                <span style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
                  <input type="file" aria-label="Pick a logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={pick} style={{ fontSize: 'var(--t-sm)', maxWidth: 230 }} />
                  {app.logo && <Btn small onClick={() => set('app', { ...app, logo: '' })}>Remove logo</Btn>}
                </span>
                <span style={{ fontSize: 'var(--t-tiny)', color: logoError ? 'var(--bad)' : 'var(--text-3)' }}>{logoError || 'Any picture. It is made small here, before it is saved.'}</span>
              </div>
            </div>
          </div>
        </Card>
        <Card title="How it will look" sub="Only a preview until you save." pad>
          <div data-preview style={{ border: '1px solid var(--border)', borderRadius: 12, overflow: 'hidden', background: 'var(--surface)' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', padding: 14, borderBottom: '1px solid var(--border-soft)' }}>
              {mark(34)}
              <div><b translate="no">{app.name || 'App name'}</b><div style={{ fontSize: 10, letterSpacing: '.12em', color: 'var(--text-3)' }}>{app.tagline}</div></div>
            </div>
            <div style={{ padding: 14, display: 'grid', gap: 10, fontSize: 'var(--t-sm)' }}>
              <span style={{ borderLeft: `3px solid ${colour}`, paddingLeft: 8, color: colour, fontWeight: 600 }}>Dashboard</span>
              <span style={{ paddingLeft: 11, color: 'var(--text-2)' }}>Sales</span>
              <span style={{ justifySelf: 'start', background: colour, color: '#fff', borderRadius: 8, padding: '7px 14px', fontWeight: 600 }}>Sign in</span>
            </div>
          </div>
          {!okColour && <p style={{ color: 'var(--bad)', fontSize: 'var(--t-sm)' }}>A colour code looks like #15803d.</p>}
        </Card>
      </div>
      <Card title="Company details" sub="Used on papers, the shop app and the service app. Tax invoices still take the name, address and GSTIN from Tally." pad>
        <div style={grid}>
          <TextField label="Company name on papers" placeholder={app.name} {...co('legalName')} />
          <TextField label="What you sell" help='For example "hardware" or "electrical goods". Electrical help shows only for electrical firms.' {...co('trade')} />
          <TextField label="Phone" inputMode="tel" {...co('phone')} />
          <TextField label="WhatsApp number" inputMode="tel" {...co('whatsapp')} />
          <TextField label="Email" type="email" {...co('email')} />
          <TextField label="Website" placeholder="https://" {...co('website')} />
          <TextField label="State" {...co('state')} />
          <TextField label="Address" wide {...co('address')} />
        </div>
        {!company.phone && !company.whatsapp && <p style={{ margin: '12px 0 0', fontSize: 'var(--t-sm)', color: 'var(--warn)' }}>No phone or WhatsApp number yet: shops will not see how to reach you.</p>}
      </Card>
    </>
  );
}

function CopyCard({ profile }: { profile: CompanyProfile }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [ready, setReady] = useState<Partial<CompanyProfile> | null>(null);
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ companySettings: 1, profile }, null, 2)], { type: 'application/json' }));
    a.download = 'company-settings.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const read = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    setError(''); setText('');
    try {
      const j = JSON.parse(await file.text());
      if (j?.companySettings !== 1 || typeof j.profile !== 'object' || !j.profile) throw new Error();
      setReady(j.profile);
    } catch { setError('This is not a company settings file.'); }
  };
  return (
    <Card title="Copy of these settings" sub="Keep a copy, or use the same settings on another computer. There are no passwords in it." pad>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <Btn onClick={download}>Download a copy</Btn>
        <label style={{ fontSize: 'var(--t-sm)' }}>Load a copy <input type="file" accept="application/json,.json" onChange={read} style={{ maxWidth: 230 }} /></label>
        <span style={{ fontSize: 'var(--t-sm)', color: error ? 'var(--bad)' : 'var(--text-3)' }}>{error || text}</span>
      </div>
      {ready && (
        <Dialog title="Use this copy?" onClose={() => setReady(null)} footer={<><Btn onClick={() => setReady(null)}>Cancel</Btn>
          <Btn tone="primary" onClick={async () => { const p = ready; setReady(null); try { await saveCompany(p); setText('Loaded and saved.'); } catch (e) { setError((e as Error).message); } }}>Replace my settings</Btn></>}>
          <p>All settings on this page will be replaced by the ones for {ready.app?.name || 'the other company'}.</p>
        </Dialog>
      )}
    </Card>
  );
}

function FirmsTab({ draft, set }: TabProps) {
  const rows = draft.firms;
  const autoName = useCompany((s) => s.firms);
  const label = (f: Draft['firms'][number]) => f.short.trim() || (autoName.find((x) => x.key === f.key)?.short || f.name);
  const change = (i: number, part: Partial<Draft['firms'][number]>) => set('firms', rows.map((f, n) => (n === i ? { ...f, ...part } : f)));
  const move = (i: number, by: number) => { const next = [...rows]; const [f] = next.splice(i, 1); next.splice(i + by, 0, f); set('firms', next); };
  const shown = rows.filter((f) => !f.hidden);
  if (!rows.length) return <Note tone="warn">No company books are open yet. Connect Tally first, then come back.</Note>;
  return (
    <>
      <Card title="Your firms" sub="The full name comes from Tally. The short name is what people see on buttons.">
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr><th>Name in Tally</th><th>Short name</th><th>Order</th><th>Show</th></tr></thead>
            <tbody>{rows.map((f, i) => (
              <tr key={f.key}>
                <td>{f.name}</td>
                <td><input className="pb-input" aria-label={`Short name of ${f.name}`} maxLength={20} placeholder={label({ ...f, short: '' })} value={f.short} onChange={(e) => change(i, { short: e.target.value })} style={{ width: 160 }} /></td>
                <td style={{ whiteSpace: 'nowrap' }}><Btn small disabled={i === 0} title="Move up" onClick={() => move(i, -1)}>Up</Btn> <Btn small disabled={i === rows.length - 1} title="Move down" onClick={() => move(i, 1)}>Down</Btn></td>
                <td><Tick checked={!f.hidden} onChange={(on) => change(i, { hidden: !on })}>Show</Tick></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </Card>
      <Card title="Buttons on every page" pad>
        {shown.length > 1
          ? <div className="pb-seg"><button className="on">All firms</button>{shown.map((f) => <button key={f.key}>{label(f)}</button>)}</div>
          : <p style={{ margin: 0, fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>With one firm there are no firm buttons.</p>}
        {rows.some((f) => f.hidden) && <p style={{ margin: '10px 0 0', fontSize: 'var(--t-sm)', color: 'var(--text-3)' }}>A hidden firm only loses its button. Its figures still count in All firms.</p>}
      </Card>
    </>
  );
}

function BrandTab({ draft, set, tally, tallyError, saved }: TabProps & { saved: Draft }) {
  const b = draft.brand;
  // The count is for the saved settings, so it is hidden while a change is not saved or the books are being read.
  const count = tally && !tally.reloading && b.mode === 'match' && JSON.stringify(b) === JSON.stringify(saved.brand) ? tally.brandItems : undefined;
  const put = (part: Partial<Draft['brand']>) => set('brand', { ...b, ...part });
  const [find, setFind] = useState('');
  const groups = [...new Set([...b.groups, ...(tally?.stockGroups || []).map((g) => g.toLowerCase().replace(/\s+/g, ' ').trim())])].sort();
  const nameOf = (g: string) => tally?.stockGroups.find((x) => x.toLowerCase().replace(/\s+/g, ' ').trim() === g) || g;
  const modes = [['match', 'Some items are our own brand'], ['all', 'Every item is our own brand'], ['none', 'We have no brand of our own']];
  return (
    <>
      <Card title="Your own brand" sub="Own-brand share, targets and suggestions use this." pad>
        <div role="radiogroup" aria-label="Own brand" style={{ display: 'grid', gap: 4, marginBottom: 14 }}>
          {modes.map(([key, text]) => <label key={key} style={{ display: 'flex', gap: 8, fontSize: 'var(--t-sm)', padding: '4px 0' }}><input type="radio" name="brand-mode" checked={b.mode === key} onChange={() => put({ mode: key })} style={{ accentColor: 'var(--accent)' }} />{text}</label>)}
        </div>
        {b.mode !== 'none' && (
          <div style={grid}>
            <TextField label="Brand name" help={`Shown as "${b.name || 'Own brand'} sales" and "${b.name || 'Own brand'} share".`} maxLength={40} value={b.name} onChange={(name) => put({ name })} />
            {b.mode === 'match' && <TextField label="Words in the item name" help="Separate with commas. An item with one of these words is your brand." value={b.words} onChange={(words) => put({ words })} />}
            <TextField label="Other brands you sell" help="Separate with commas. Used to spot other brands in item names." value={b.otherWords} onChange={(otherWords) => put({ otherWords })} />
          </div>
        )}
        {b.mode !== 'none' && <div style={{ marginTop: 10 }}><Tick checked={b.shopsSeeOnlyOwn} onChange={(shopsSeeOnlyOwn) => put({ shopsSeeOnlyOwn })}>Shops see only our own brand in the shop app</Tick></div>}
        {!!count?.items && (count.own
          ? <Note>{n0(count.own)} of {n0(count.items)} items in Tally count as your brand.</Note>
          : <Note tone="warn">None of the {n0(count.items)} items in Tally count as your brand, so own-brand sales and service cost stay at zero. Tick your stock groups below, or type a word that is in the item names.</Note>)}
        {b.mode === 'none' && <Note>Own-brand cards and shares are hidden. All sales are shown together. Buying, minimum stock and Product plan cover all products.</Note>}
      </Card>
      {b.mode === 'match' && (
        <Card title="Stock groups that are your brand" sub="From Tally. Tick the main groups that hold your own items." pad right={<input className="pb-input" aria-label="Find a group" placeholder="Find a group" value={find} onChange={(e) => setFind(e.target.value)} />}>
          {tallyError && <Note tone="bad">{tallyError}</Note>}
          {!tally && !tallyError && <Spinner />}
          <div style={{ ...grid, gap: 2, maxHeight: 300, overflowY: 'auto' }}>
            {groups.filter((g) => g.includes(find.toLowerCase())).map((g) => <Tick key={g} checked={b.groups.includes(g)} onChange={(on) => put({ groups: on ? [...b.groups, g] : b.groups.filter((x) => x !== g) })}>{nameOf(g)}</Tick>)}
          </div>
        </Card>
      )}
    </>
  );
}

function TallyTab({ draft, set, tally, tallyError, saved }: TabProps & { saved: Draft }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [find, setFind] = useState('');
  const picked = draft.voucherClasses;
  const changed = JSON.stringify(picked) !== JSON.stringify(saved.voucherClasses);
  useEffect(() => {
    setPreview(null); setPreviewError('');
    if (!changed) return undefined;
    let on = true;
    const t = setTimeout(() => previewVouchers(picked).then((p) => on && setPreview(p)).catch((e) => on && setPreviewError(e.message)), 400);
    return () => { on = false; clearTimeout(t); };
  }, [changed, picked]);
  const choose = (key: string, cls: string) => { const next = { ...picked }; if (cls) next[key] = cls; else delete next[key]; set('voucherClasses', next); };
  const o = draft.tallyOrder;
  const ord = (k: keyof CompanyProfile['tallyOrder']) => ({ value: o[k], onChange: (v: string) => set('tallyOrder', { ...o, [k]: v }) });
  const used = tally?.voucherTypes.filter((v) => v.count > 0 || picked[v.key]) || [];
  const types = [...used, ...(tally?.voucherTypes.filter((v) => !used.includes(v)) || [])].filter((v) => v.name.toLowerCase().includes(find.toLowerCase()));
  const unknown = used.filter((v) => v.guess === 'OTHER' && !picked[v.key]);
  return (
    <>
      <Card title="Voucher types in your Tally" sub="The app picked a kind for each type. Change it if a type is really something else." right={<input className="pb-input" aria-label="Find a voucher type" placeholder="Find a type" value={find} onChange={(e) => setFind(e.target.value)} />}>
        {tallyError && <div style={{ padding: 14 }}><Note tone="bad">{tallyError}</Note></div>}
        {!tally && !tallyError && <Spinner />}
        {!!unknown.length && <div style={{ padding: 14 }}><Note tone="warn">The app does not know {unknown.length === 1 ? 'this type' : 'these types'} and does not count {unknown.length === 1 ? 'it' : 'them'}: {unknown.slice(0, 6).map((v) => v.name).join(', ')}. Pick a kind below.</Note></div>}
        {tally && (
          <div style={{ overflow: 'auto', maxHeight: 420 }}>
            <table className="pb-table">
              <thead><tr><th>Voucher type</th><th className="num">Entries</th><th className="num">Total value</th><th>Kind</th></tr></thead>
              <tbody>{types.map((v) => (
                <tr key={v.key}>
                  <td>{v.name}{v.parent && v.parent !== v.name && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>under {v.parent}</div>}</td>
                  <td className="num">{n0(v.count)}</td><td className="num">{v.count ? lakh(v.amount) : '—'}</td>
                  <td><select className="pb-input" aria-label={`Kind of ${v.name}`} value={picked[v.key] || ''} onChange={(e) => choose(v.key, e.target.value)}>
                    <option value="">{`Picked by the app: ${CLASS_NAMES[v.guess] || v.guess}`}</option>
                    {VOUCHER_CLASSES.map((c) => <option key={c} value={c}>{CLASS_NAMES[c] || c}</option>)}
                  </select></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Card>
      {changed && (
        <Card title="What this does to total sales" sub="Before you save. Returns are already taken off." pad>
          {previewError ? <Note tone="bad">{previewError}</Note> : !preview ? <Spinner /> : (
            <div data-voucher-preview className="pb-facts" style={{ marginTop: 0 }}>
              <div className="pb-fact"><b>{lakh(preview.now.amount)}</b><span>Now</span></div>
              <div className="pb-fact"><b>{lakh(preview.next.amount)}</b><span>After saving</span></div>
              <div className="pb-fact"><b style={{ color: preview.change < 0 ? 'var(--bad)' : preview.change > 0 ? 'var(--ok)' : undefined }}>{preview.change > 0 ? '+' : ''}{lakh(preview.change)}</b><span>{preview.change ? 'Change' : 'No change in sales'}</span></div>
            </div>
          )}
        </Card>
      )}
      <Card title="Orders written into Tally" sub="These names must match Tally exactly. Nothing is sent to Tally by saving here." pad>
        <div style={grid}>
          <TextField label="Order voucher type" list={tally?.voucherTypes.filter((v) => v.cls === 'SALES_ORDER' || /order/i.test(v.name)).map((v) => v.name)} {...ord('voucherType')} />
          <TextField label="Sales ledger" help="Empty = the ledger last used for the item." list={tally?.salesLedgers} {...ord('salesLedger')} />
          <TextField label="Godown" help="Empty = the godown Tally uses by itself." list={tally?.godowns} {...ord('godown')} />
          <TextField label="Narration starts with" help="The order number is added after it." placeholder={brandText('Avatar BI order')} {...ord('narration')} />
        </div>
        <p style={{ margin: '12px 0 0', fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>Example narration: <b>{`${o.narration || brandText('Avatar BI order')} SO-1001`}</b></p>
      </Card>
    </>
  );
}

function RulesTab({ draft, set }: TabProps) {
  const block = (group: NumRule['group'], title: string, sub: string) => (
    <Card title={title} sub={sub} pad>
      <div style={grid}>
        {NUMS.filter((r) => r.group === group).map((r) => (
          <TextField key={r.field} label={r.unit ? `${r.label} (${r.unit})` : r.label} help={r.help} type="number" inputMode="decimal" min={r.min} max={r.max} step={r.clear ? 'any' : 1}
            value={draft.nums[r.field]} onChange={(v) => set('nums', { ...draft.nums, [r.field]: v })} />
        ))}
        {group === 'field' && <TextField wide label="Short town names" help="For fare sheets that write a town in short. Example: KTA = Kota, AJM = Ajmer" value={draft.townShorts} onChange={(v) => set('townShorts', v)} />}
      </div>
    </Card>
  );
  return <>{block('money', 'Money', "A bill's own due days and a shop's own days always come first.")}{block('service', 'Service', 'For complaints, service centres and visit fees.')}{block('field', 'Visits and map', 'For salesmen in the market.')}</>;
}

function MenusTab({ draft, set }: TabProps) {
  const off = new Set(draft.modulesOff);
  const look = { ...DEFAULT_PROFILE, words: Object.fromEntries(Object.entries(draft.words).filter(([, v]) => v.trim())) };
  const say = (label: string) => wordText(brandText(label), look);
  const flip = (to: string, on: boolean) => set('modulesOff', (on ? draft.modulesOff.filter((x) => x !== to) : [...draft.modulesOff, to]).sort());
  const seen = new Set<string>();
  const sections = NAV.map((s) => ({ title: s.title, items: s.items.filter((i) => { if (ALWAYS_ON.includes(i.to) || seen.has(i.to)) return false; seen.add(i.to); return true; }) })).filter((s) => s.items.length);
  return (
    <>
      <Card title="Your own words" sub="Used in menus, page titles, column names and tabs. Leave empty to keep our word." pad>
        <div style={grid}>{WORD_KEYS.map((w) => <TextField key={w} label={`${w} is called`} placeholder={w} maxLength={30} value={draft.words[w] || ''} onChange={(v) => { const next = { ...draft.words, [w]: v }; if (!v) delete next[w]; set('words', next); }} />)}</div>
        <p style={{ margin: '12px 0 0', fontSize: 'var(--t-sm)', color: 'var(--text-2)' }}>Preview: <b>{WORD_KEYS.map((w) => NAV.flatMap((s) => [s.title, ...s.items.map((i) => i.label)]).find((l) => l.includes(w)) || `${w} name`).map(say).join(' · ')}</b></p>
      </Card>
      <Card title="Pages in use" sub="An unticked page leaves the menu, the phone and the search for everybody. Its data is kept." pad>
        <div style={{ display: 'grid', gap: 18, gridTemplateColumns: 'repeat(auto-fill, minmax(min(230px, 100%), 1fr))' }}>
          {sections.map((s) => (
            <div key={s.title}>
              <div className="pb-eyebrow">{say(s.title)}</div>
              {s.items.map((i) => <Tick key={i.to} checked={!off.has(i.to)} onChange={(on) => flip(i.to, on)}>{say(i.label)}</Tick>)}
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}

function RolesTab({ draft, set }: TabProps) {
  return (
    <Card title="Role names" sub="Only the name changes. What each role may open is set on the People page." pad>
      <div style={grid}>{ROLE_KEYS.map((r) => <TextField key={r} label={`${r} is called`} placeholder={r} maxLength={30} value={draft.roleNames[r] || ''} onChange={(v) => { const next = { ...draft.roleNames, [r]: v }; if (!v) delete next[r]; set('roleNames', next); }} />)}</div>
    </Card>
  );
}
