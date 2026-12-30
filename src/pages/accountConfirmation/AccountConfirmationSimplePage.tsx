import React, { useEffect, useState } from 'react';
import { useApp } from '../../app/store';
import { accountConfirmationRepo } from '../../data/repositories/accountConfirmationRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import type { ConfirmationRequest } from '../../types/accountConfirmation';
import type { RetailerRow } from '../../types/retailer';
import { PageHeader } from '../../components/filters/Filters';
import { StaleSyncOverride, isStaleSyncError } from './StaleSyncOverride';


const STATUS_TONE: Record<string, string> = {
  Confirmed: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  Reconciled: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Disputed: 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300',
  Sent: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  Viewed: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
  Draft: 'bg-[var(--surface-3)] text-[var(--text-3)]',
  Expired: 'bg-[var(--surface-3)] text-[var(--text-3)]',
};
const STATUS_LABEL: Record<string, string> = {
  Sent: 'Not accessed yet', Viewed: 'Accessed', Confirmed: 'Accepted', Reconciled: 'Accepted (reconciled)',
  Disputed: 'Disputed', Draft: 'Not accessed yet', Expired: 'Expired',
};
const maskPhone = (p: string | null) => (p ? `••••••${p.slice(-4)}` : '—');
const fmtDt = (v: string | null) => (v ? new Date(v).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');

function LinkCard() {
  const [copied, setCopied] = useState(false);
  const link = `${window.location.origin}/confirm-account`;
  const copy = () => {
    navigator.clipboard.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };
  return (
    <div className="card mb-6 p-5">
      <h2 className="mb-1 text-sm font-semibold text-[var(--text-2)]">Your confirmation link</h2>
      <p className="mb-3 text-xs text-[var(--text-4)]">
        Share this one link — over WhatsApp, SMS, or printed on the statement itself. It never changes and never
        expires. Anyone who opens it enters their own phone number, verifies with an OTP, and sees only their own
        account — the one Avatar statement they're on file for.
      </p>
      <div className="flex items-center gap-2">
        <code className="flex-1 truncate rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs">{link}</code>
        <button className="btn-primary text-xs" onClick={copy}>{copied ? 'Copied!' : 'Copy link'}</button>
      </div>
    </div>
  );
}

function PrepareStatementCard({ firm }: { firm: string }) {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState<RetailerRow[]>([]);
  const [picked, setPicked] = useState<RetailerRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string; stale?: boolean } | null>(null);

  useEffect(() => {
    if (!search.trim() || firm === '__combined__') { setResults([]); return; }
    const t = setTimeout(() => {
      retailerRepo.list({ firm, search: search.trim(), limit: 8 }).then((r) => setResults(r.rows || [])).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [search, firm]);

  const generate = async (staleReason?: string) => {
    if (!picked) return;
    setBusy(true); setMessage(null);
    try {
      const res = await accountConfirmationRepo.generateSnapshot({ firm, retailerLedgerName: picked.ledgerName, ...(staleReason ? { forceStale: true, staleOverrideReason: staleReason } : {}) });
      if (!res.ok) { setMessage({ ok: false, text: res.error || 'Could not make the statement.', stale: isStaleSyncError(res) }); return; }
      setMessage({ ok: true, text: `Statement ready — ${res.statementNumber}. The link will now work for this retailer's phone number.` });
    } catch (e: any) { setMessage({ ok: false, text: e.message || 'Could not make the statement.', stale: isStaleSyncError(e) }); }
    finally { setBusy(false); }
  };

  return (
    <div className="card mb-6 p-5">
      <h2 className="mb-1 text-sm font-semibold text-[var(--text-2)]">Prepare a statement</h2>
      <p className="mb-3 text-xs text-[var(--text-4)]">
        Before a retailer's phone number will work on the link above, generate their statement here at least once.
        It reads real Tally data at the moment you click — do this again any time to refresh it.
      </p>
      {firm === '__combined__' ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">Pick a single firm above (not Combined) to prepare a statement.</p>
      ) : (
        <>
          <div className="relative">
            <input
              className="input w-full"
              placeholder="Search retailer by name…"
              value={picked ? picked.ledgerName : search}
              onChange={(e) => { setPicked(null); setSearch(e.target.value); setMessage(null); }}
            />
            {!picked && results.length > 0 && (
              <div className="absolute z-10 mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-pop">
                {results.map((r) => (
                  <button key={r.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-[var(--surface-2)]" onClick={() => { setPicked(r); setResults([]); }}>
                    {r.ledgerName}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button className="btn-primary mt-3 text-sm" disabled={!picked || busy} onClick={() => generate()}>
            {busy ? 'Generating…' : 'Generate statement'}
          </button>
          {message && message.stale
            ? <StaleSyncOverride message={message.text} busy={busy} onGo={(reason) => generate(reason)} />
            : message && <p className={`mt-2 text-xs ${message.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>{message.text}</p>}
        </>
      )}
    </div>
  );
}

export default function AccountConfirmationSimplePage() {
  const { companies, firm: appFirm } = useApp();
  const [firm, setFirm] = useState(appFirm && appFirm !== '__combined__' ? appFirm : (companies[0]?.key || ''));
  const [rows, setRows] = useState<ConfirmationRequest[]>([]);
  const [loading, setLoading] = useState(false);

  const load = () => {
    if (!firm || firm === '__combined__') { setRows([]); return; }
    setLoading(true);
    accountConfirmationRepo.latestPerRetailer(firm).then((r) => setRows(r.rows || [])).catch(() => setRows([])).finally(() => setLoading(false));
  };
  useEffect(load, [firm]);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Account Confirmation"
        subtitle="One link, self-service. A retailer verifies their own phone by OTP and confirms or disputes their own statement — nothing else."
        right={
          <select className="input py-1 text-xs" value={firm} onChange={(e) => setFirm(e.target.value)}>
            {companies.filter((c) => c.key !== '__combined__').map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
          </select>
        }
      />

      <LinkCard />
      <PrepareStatementCard firm={firm} />

      <div className="card overflow-hidden p-0">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <h2 className="text-sm font-semibold text-[var(--text-2)]">Activity</h2>
          <button className="btn-ghost text-xs" onClick={load}>{loading ? 'Loading…' : 'Refresh'}</button>
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--text-4)]">
              <th className="px-3 py-2 font-medium">Retailer</th>
              <th className="px-3 py-2 font-medium">Phone</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Accessed</th>
              <th className="px-3 py-2 font-medium">Resolved</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-2">{r.retailer_ledger_name}</td>
                <td className="px-3 py-2 text-[var(--text-3)]">{maskPhone(r.phone_normalized)}</td>
                <td className="px-3 py-2">
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${STATUS_TONE[r.status] || 'bg-[var(--surface-3)] text-[var(--text-3)]'}`}>
                    {STATUS_LABEL[r.status] || r.status}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs text-[var(--text-4)]">{fmtDt(r.otp_verified_at || r.viewed_at)}</td>
                <td className="px-3 py-2 text-xs text-[var(--text-4)]">{fmtDt(r.resolved_at)}</td>
              </tr>
            ))}
            {!loading && rows.length === 0 && (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-sm text-[var(--text-4)]">No activity yet for this firm.</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
