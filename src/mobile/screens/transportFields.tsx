import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Field, MInput } from '../ui';
import { dispatchRepo } from '../../data/repositories/dispatchShortageRepo';
import { useAuth } from '../../app/useAuth';
import { firmTag } from '../../app/company';

export type Payer = '' | 'we' | 'party' | 'own';
export type FreightBits = { transporterName: string; station?: string; nag: string; freightAmount: string; freightPayer: Payer };
export type Rate = { company?: string; party?: string; name: string; station: string; perNag: number; bilty: number; confirmed?: boolean };

const companyOf = (firm: string) => firmTag(firm);
let cache: { who: string; at: number; rates: Promise<Rate[]> } | null = null;
const FRESH_MS = 5000;
function readCard(who: string, firm: string): Promise<Rate[]> {
  if (cache && cache.who === who && Date.now() - cache.at < FRESH_MS) return cache.rates;
  const last = cache && cache.who === who ? cache.rates : null;
  const mine = { who, at: Date.now(), rates: dispatchRepo.transportRates(firm || undefined).then((r) => r.rates || []).catch(() => {
    if (cache === mine) cache = null;
    return last || []; 
  }) };
  cache = mine;
  return mine.rates;
}
export function useRates(firm: string, party = ''): Rate[] {
  const [rates, setRates] = useState<Rate[]>([]);
  const { user, permissions } = useAuth();
  const mayRead = user?.role === 'Admin' || !!permissions?.manageDispatch;
  useEffect(() => {
    let live = true;
    if (!mayRead) return () => { live = false; };
    const one = firm && firm !== '__combined__' ? firm : '';
    const who = `${user?.id ?? ''}|${one}`;
    const last = cache && cache.who === who ? cache.rates : null;
    let fresh = false;
    last?.then((r) => { if (live && !fresh) setRates(r); });
    readCard(who, one).then((r) => { fresh = true; if (live) setRates(r); });
    return () => { live = false; };
  }, [mayRead, user?.id, firm, party]);
  const co = companyOf(firm);
  return useMemo(() => ratesForParty(rates.filter((r) => !r.company || r.company === co), party), [rates, co, party]);
}

const key = (s: string) => String(s || '').trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
export function ratesForParty<R extends { party?: string; name: string; station?: string }>(rates: R[], party = ''): R[] {
  const base = rates.filter((r) => !key(r.party || ''));
  const own = key(party) ? rates.filter((r) => key(r.party || '') === key(party)) : [];
  if (!own.length) return base;
  const ownFor = (name: string, station: string) => own.find((o) => key(o.name) === key(name) && key(o.station || '') === key(station));
  const merged = base.map((r) => { const o = ownFor(r.name, r.station || '') || ownFor(r.name, ''); return o ? { ...o, station: r.station } : r; });
  return [...merged, ...own.filter((o) => !merged.some((m) => key(m.name) === key(o.name) && key(m.station || '') === key(o.station || '')))];
}
export const cardOf = (rates: Rate[], name: string, station = '') =>
  (key(station) && rates.find((r) => key(r.name) === key(name) && key(r.station) === key(station))) || rates.find((r) => key(r.name) === key(name) && !key(r.station)) || null;
export const rateOf = (rates: Rate[], name: string, station = '') => cardOf(rates, name, station)?.perNag ?? null;
const shouldOf = (rates: Rate[], v: FreightBits) => {
  const c = cardOf(rates, v.transporterName, v.station || ''); const n = Number(v.nag);
  return c && n > 0 && v.freightPayer !== 'own' ? Math.round((c.perNag * n + (c.bilty || 0)) * 100) / 100 : null;
};
const autoOf = (rates: Rate[], v: FreightBits) => { const x = shouldOf(rates, v); return x == null ? '' : String(x); };
const stationsOf = (rates: Rate[], name: string) => rates.filter((r) => key(r.name) === key(name) && key(r.station)).map((r) => r.station);
const guessStation = (rates: Rate[], name: string, party = '') => {
  const words = ` ${key(party)} `;
  const hits = stationsOf(rates, name).filter((x) => words.includes(` ${key(x)} `));
  return hits.length === 1 ? hits[0] : '';
};
export function withAuto<T extends FreightBits>(rates: Rate[], prev: T, next: T): T {
  if (next.freightAmount !== prev.freightAmount) return next;
  const wasAuto = prev.freightAmount === '' || prev.freightAmount === autoOf(rates, prev);
  return wasAuto ? { ...next, freightAmount: autoOf(rates, next) } : next;
}

export const PAYER_OPTIONS: { key: Payer; label: string }[] = [{ key: 'we', label: 'We pay' }, { key: 'party', label: 'Party pays (to pay)' }, { key: 'own', label: 'Own vehicle' }];

const chip = (on: boolean) => `min-h-9 rounded-full border px-3 text-[12.5px] ${on ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`;

export function TransporterField<T extends FreightBits>({ value, set, rates, label = 'Transporter or driver', party = '' }: { value: T; set: (v: T) => void; rates: Rate[]; label?: string; party?: string }) {
  const names = [...new Map(rates.map((r) => [key(r.name), r.name])).values()];
  const stations = stationsOf(rates, value.transporterName);
  const card = cardOf(rates, value.transporterName, value.station || '');
  const pickName = (name: string) => {
    const keep = stationsOf(rates, name).some((x) => key(x) === key(value.station || ''));
    set(withAuto(rates, value, { ...value, transporterName: name, station: keep ? value.station : guessStation(rates, name, party) }));
  };
  const pickStation = (station: string) => set(withAuto(rates, value, { ...value, station }));
  const rateLine = card ? `₹${card.perNag} per nag${card.bilty ? ` + ₹${card.bilty} bilty` : ''}${card.confirmed === false ? ' · rate not confirmed yet' : ''}` : '';
  return (
    <>
      <Field label={label}>
        <MInput list="transport-rate-names" value={value.transporterName} onChange={(e) => pickName(e.target.value)} placeholder={rates.length ? 'Pick from the list or type' : undefined} />
        <datalist id="transport-rate-names">{names.map((n) => <option key={n} value={n} />)}</datalist>
        {!!names.length && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {names.map((n) => <button key={n} type="button" onClick={() => pickName(n)} aria-pressed={key(n) === key(value.transporterName)} className={chip(key(n) === key(value.transporterName))}>{n}</button>)}
          </div>
        )}
        {!stations.length && card && <div className="mt-1 text-[12.5px] text-[var(--text-3)]">{rateLine}</div>}
      </Field>
      {(stations.length > 0 || !!value.station) && (
        <Field label="Station">
          <MInput list="transport-rate-stations" value={value.station || ''} onChange={(e) => pickStation(e.target.value)} placeholder="Town the goods go to" />
          <datalist id="transport-rate-stations">{stations.map((x) => <option key={x} value={x} />)}</datalist>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {stations.map((x) => <button key={x} type="button" onClick={() => pickStation(x)} aria-pressed={key(x) === key(value.station || '')} className={chip(key(x) === key(value.station || ''))}>{x}</button>)}
          </div>
          <div className="mt-1 text-[12.5px] text-[var(--text-3)]">{card ? rateLine : stations.length ? 'Pick the station to get the rate.' : ''}</div>
        </Field>
      )}
    </>
  );
}

export function CityField<T extends { city?: string }>({ value, set, firm, party, pc = false }: { value: T; set: (v: T, suggested?: boolean) => void; firm: string; party: string; pc?: boolean }) {
  const [hints, setHints] = useState<{ cities: string[]; suggested: string; from: '' | 'last' | 'address' } | null>(null);
  const latest = useRef(value); latest.current = value;
  const setRef = useRef(set); setRef.current = set;
  useEffect(() => {
    let live = true;
    dispatchRepo.cities(firm, party).then((h) => {
      if (!live || !h) return;
      setHints(h);
      if (!String(latest.current.city || '').trim() && h.suggested) setRef.current({ ...latest.current, city: h.suggested }, true);
    }).catch(() => {});
    return () => { live = false; };
  }, [firm, party]);
  const city = value.city || '';
  const top = (hints?.cities || []).slice(0, 8);
  if (hints?.suggested && !top.some((c) => key(c) === key(hints.suggested))) top.unshift(hints.suggested);
  const note = hints?.suggested && key(city) === key(hints.suggested) ? (hints.from === 'last' ? 'Where this shop’s last bill went.' : 'From the shop’s address in Tally.') : '';
  if (pc) return (
    <div className="text-xs">
      <label>City (where it is going)
        <input className="input mt-1 block w-full" list="dispatch-cities" value={city} onChange={(e) => set({ ...value, city: e.target.value })} placeholder="e.g. Jaipur" />
      </label>
      <datalist id="dispatch-cities">{(hints?.cities || []).map((c) => <option key={c} value={c} />)}</datalist>
      {!!top.length && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {top.map((c) => <button key={c} type="button" onClick={() => set({ ...value, city: c })} aria-pressed={key(c) === key(city)} className={key(c) === key(city) ? 'btn-primary px-2 py-0.5 text-[11px]' : 'btn-outline px-2 py-0.5 text-[11px]'}>{c}</button>)}
        </div>
      )}
      {note && <div className="mt-1 text-[11px] text-[var(--text-4)]">{note}</div>}
    </div>
  );
  return (
    <Field label="City (where it is going)">
      <MInput list="dispatch-cities" value={city} onChange={(e) => set({ ...value, city: e.target.value })} placeholder="e.g. Jaipur" autoCapitalize="words" />
      <datalist id="dispatch-cities">{(hints?.cities || []).map((c) => <option key={c} value={c} />)}</datalist>
      {!!top.length && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {top.map((c) => <button key={c} type="button" onClick={() => set({ ...value, city: c })} aria-pressed={key(c) === key(city)} className={chip(key(c) === key(city))}>{c}</button>)}
        </div>
      )}
      {note && <div className="mt-1 text-[12.5px] text-[var(--text-3)]">{note}</div>}
    </Field>
  );
}

export function FreightFields<T extends FreightBits>({ vehicle, setVehicle, rates, payerWord = 'Party pays (to pay)' }: { vehicle: T; setVehicle: (v: T) => void; rates: Rate[]; payerWord?: string }) {
  const set = (next: T) => setVehicle(withAuto(rates, vehicle, next));
  const card = cardOf(rates, vehicle.transporterName, vehicle.station || '');
  const n = Number(vehicle.nag);
  const should = shouldOf(rates, vehicle);
  const typed = Number(vehicle.freightAmount);
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nag (packages)"><MInput inputMode="numeric" value={vehicle.nag} onChange={(e) => set({ ...vehicle, nag: e.target.value.replace(/[^0-9]/g, '') })} placeholder="e.g. 6" /></Field>
        <Field label="Freight ₹"><MInput inputMode="decimal" value={vehicle.freightAmount} onChange={(e) => set({ ...vehicle, freightAmount: e.target.value.replace(/[^0-9.]/g, '') })} placeholder="e.g. 450" /></Field>
      </div>
      {should != null && vehicle.freightPayer !== 'own' && (
        <div className="-mt-1 text-[12.5px] text-[var(--text-3)]">
          {n} nag × ₹{card?.perNag}{card?.bilty ? ` + ₹${card.bilty} bilty` : ''} = ₹{should.toLocaleString('en-IN')}
          {vehicle.freightAmount && typed !== should ? <span className="font-semibold text-[var(--warn,#b45309)]"> · you typed ₹{typed.toLocaleString('en-IN')} ({typed > should ? '+' : '−'}₹{Math.abs(Math.round(typed - should)).toLocaleString('en-IN')})</span> : null}
        </div>
      )}
      <div>
        <div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">Who pays the freight?</div>
        <div className="flex flex-wrap gap-2">
          {PAYER_OPTIONS.map((p) => (
            <button key={p.key} type="button" onClick={() => set({ ...vehicle, freightPayer: vehicle.freightPayer === p.key ? '' : p.key })} aria-pressed={vehicle.freightPayer === p.key}
              className={`min-h-11 rounded-full border px-3.5 text-[13.5px] font-medium ${vehicle.freightPayer === p.key ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}>{p.key === 'party' ? payerWord : p.label}</button>
          ))}
        </div>
      </div>
    </>
  );
}
