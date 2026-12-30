import React, { useState } from 'react';
import { getAdapter } from '../../config/dataSource';
import { waHref } from '../../components/tasks/AssignTaskModal';
import { isoToTimeAgo } from '../../utils/format';

export type WantShop = { id: number; shop: string; town?: string; mobile?: string; ownerName?: string; salesman?: string };
type Hit = { accountId: number; last: string };
type Kind = 'available' | 'ask';

const shopName = (s: string) => s.replace(/^\d+\s+/, '');
const KINDS: [Kind, string][] = [['available', 'Now in stock'], ['ask', 'Ask what they need']];
const textFor = (kind: Kind, query: string, owner: string) => {
  const hello = owner ? `Namaste ${owner} ji,` : 'Namaste,';
  return kind === 'available'
    ? `${hello} you looked for "${query}" in our app. It is now available. Reply here or order it in the app.`
    : `${hello} you looked for "${query}" in our app and did not find it. Tell us what you need (item, brand, size, how many) and we will help.`;
};

let cache: { at: number; list: Promise<Record<string, Hit[]>> } | null = null;
const loadAll = () => {
  if (!cache || Date.now() - cache.at > 5 * 60_000) {
    cache = { at: Date.now(), list: getAdapter().get<{ ok: boolean; byQuery: Record<string, Hit[]> }>('/retailer-insights/not-found-shops', { days: 30 })
      .then((r) => r.byQuery || {})
      .catch((e) => { cache = null; throw e; }) };
  }
  return cache.list;
};

async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true; } catch {  }
  try {
    const box = document.createElement('textarea');
    box.value = text; box.style.position = 'fixed'; box.style.opacity = '0';
    document.body.appendChild(box); box.select();
    const ok = document.execCommand('copy'); box.remove(); return ok;
  } catch { return false; }
}

export function NotFoundShops({ query, byId, whatsappOf }: { query: string; byId: Map<number, WantShop>; whatsappOf: (accountId: number) => string }) {
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind>('ask');
  const [note, setNote] = useState('');

  const toggle = () => {
    const next = !open; setOpen(next);
    if (next && !hits) loadAll().then((all) => { setHits(all[query] || []); setError(''); }).catch((e) => setError(e?.message || 'Could not load the shops.'));
  };
  const rows = (hits || []).map((h) => {
    const s = byId.get(h.accountId);
    const phone = whatsappOf(h.accountId) || s?.mobile || '';
    return { ...h, name: shopName(s?.shop || `Login ${h.accountId}`), town: s?.town || '', phone, owner: String(s?.ownerName || '').trim().split(/\s+/)[0] || '' };
  });
  const copy = async () => {
    const lines = [`Looked for, not found: "${query}"`, ...rows.map((r) => [r.name, r.town, r.phone || 'no number'].filter(Boolean).join(' - '))];
    setNote((await copyText(lines.join('\n'))) ? `Copied ${rows.length} shop${rows.length === 1 ? '' : 's'}.` : 'Could not copy. Select the list and copy it by hand.');
  };

  return (
    <div className="w-full">
      <button type="button" className="text-xs font-semibold text-[var(--accent-text)] hover:underline" onClick={toggle}>{open ? 'Hide shops' : 'Message these shops'}</button>
      {open && (
        <div className="mt-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-3">
          {error ? <p className="text-xs text-[var(--bad)]">{error}</p> : !hits ? <p className="text-xs text-[var(--text-4)]">Loading…</p> : rows.length === 0 ? <p className="text-xs text-[var(--text-4)]">No shop found for this search.</p> : (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--text-4)]">Message:</span>
                {KINDS.map(([k, label]) => (
                  <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-full border px-2.5 py-0.5 text-xs ${kind === k ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]' : 'border-[var(--border)] text-[var(--text-2)]'}`}>{label}</button>
                ))}
                <button type="button" className="btn-outline ml-auto text-xs" onClick={copy}>Copy list</button>
              </div>
              {kind === 'available' && <p className="mb-2 text-[11px] text-[var(--text-4)]">Pick this only when the item is really in stock.</p>}
              <ul className="divide-y divide-[var(--border)]">{rows.map((r) => {
                const href = waHref(r.phone, textFor(kind, query, r.owner));
                return (
                  <li key={r.accountId} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                    <span className="min-w-0"><span className="font-semibold text-[var(--text)]">{r.name}</span><span className="text-[var(--text-4)]">{[r.town, isoToTimeAgo(r.last)].filter(Boolean).map((x) => ` · ${x}`).join('')}</span></span>
                    {href ? <a href={href} target="_blank" rel="noreferrer" className="shrink-0 font-semibold text-[var(--accent-text)] hover:underline">WhatsApp</a> : <span className="shrink-0 text-[var(--text-4)]">No number</span>}
                  </li>
                );
              })}</ul>
              {note && <p className="mt-2 text-[11px] text-[var(--text-4)]">{note}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
