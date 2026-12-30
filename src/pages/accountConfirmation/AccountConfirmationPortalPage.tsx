import React, { useEffect, useState } from 'react';
import { AppMark } from '../../components/brand/AppMark';

const BASE ='/api/public/account-confirmation';

interface InvitationSummary {
  ok: boolean; error?: string; requestId?: number; statementNumber?: string | null;
  firm?: string; cutoffDate?: string | null; phoneHint?: string | null; otpVerified?: boolean; status?: string;
}
interface StatementEntry {
  id: number; seq: number; entry_date: string; voucher_type: string; voucher_number: string;
  debit_paise: number; credit_paise: number; running_balance_paise: number;
}
interface StatementResult {
  ok: boolean; error?: string;
  request?: { id: number; status: string; firm: string; retailerLedgerName: string };
  snapshot?: {
    statement_number: string; period_start: string; period_end: string; cutoff_date: string; cutoff_time: string;
    opening_balance_paise: number; closing_balance_paise: number; total_debit_paise: number; total_credit_paise: number;
    entries: StatementEntry[];
  };
}
interface TermsResult { ok: boolean; error?: string; terms?: { id: number; version: string; title: string; content: string; legalReviewStatus: string } }
interface PrivacyNoticeResult { ok: boolean; content?: string; status?: string }
interface DisputeDraft { checked: boolean; disputedAmountPaise: number; category: string; explanation: string }
interface PhoneRequestSummary { requestId: number | null; firm: string; retailerLedgerName: string; statementNumber: string | null; cutoffDate: string | null; status: string; ready: boolean }
const DESIGNATIONS = ['Owner', 'Partner', 'Manager', 'Accountant', 'Authorized Staff'];
const DISPUTE_CATEGORIES = [
  { value: 'already_paid', label: 'Already paid, not reflected' },
  { value: 'wrong_amount', label: 'Amount is incorrect' },
  { value: 'not_received', label: 'Goods/items not received' },
  { value: 'duplicate', label: 'Duplicate entry' },
  { value: 'other', label: 'Other' },
];

const money = (paise: number) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmtYmd = (v?: string | null) => (v && v.length === 8 ? `${v.slice(6, 8)}-${v.slice(4, 6)}-${v.slice(0, 4)}` : v || '—');

async function postJson<T>(path: string, body: any): Promise<T> {
  const res = await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

export function AccountConfirmationPortalPage() {
  const token = new URLSearchParams(window.location.search).get('token') || '';
  const phoneMode = !token;
  const sessionKey = token ? `acp_session_${token}` : 'acp_session_phone';

  const [loading, setLoading] = useState(true);
  const [invitation, setInvitation] = useState<InvitationSummary | null>(null);
  const [privacyNotice, setPrivacyNotice] = useState<PrivacyNoticeResult | null>(null);
  const [challengeId, setChallengeId] = useState<number | null>(null);
  const [otpSent, setOtpSent] = useState(false);
  const [otpChannel, setOtpChannel] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [sessionToken, setSessionToken] = useState<string | null>(() => sessionStorage.getItem(sessionKey));

  const [phoneInput, setPhoneInput] = useState('');
  const [phoneNormalized, setPhoneNormalized] = useState<string | null>(() => sessionStorage.getItem(`${sessionKey}_phone`));
  const [phoneOtpSent, setPhoneOtpSent] = useState(false);
  const [phoneCode, setPhoneCode] = useState('');
  const [phoneRequests, setPhoneRequests] = useState<PhoneRequestSummary[] | null>(null);
  const [phoneChallengeId, setPhoneChallengeId] = useState<number | null>(null);
  const [statement, setStatement] = useState<StatementResult | null>(null);
  const [terms, setTerms] = useState<TermsResult['terms'] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [actionMode, setActionMode] = useState<'view' | 'select-disputes' | 'authorize-full' | 'authorize-partial'>('view');
  const [disputeDrafts, setDisputeDrafts] = useState<Record<number, DisputeDraft>>({});
  const [showTerms, setShowTerms] = useState(false);
  const [authorizedName, setAuthorizedName] = useState('');
  const [authorizedDesignation, setAuthorizedDesignation] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; status?: string; error?: string; disputeId?: number } | null>(null);
  const [evidenceUploaded, setEvidenceUploaded] = useState<string[]>([]);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const uploadEvidence = async (file: File) => {
    if (!result?.disputeId || !sessionToken) return;
    setEvidenceBusy(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${BASE}/disputes/${result.disputeId}/attachments`, { method: 'POST', headers: { Authorization: `Bearer ${sessionToken}` }, body: form }).then((r) => r.json());
      if (res.ok) setEvidenceUploaded((prev) => [...prev, file.name]);
      else setError(res.error || 'Could not upload the file.');
    } finally { setEvidenceBusy(false); }
  };

  useEffect(() => {
    if (!token) { setLoading(false); return; }
    fetch(`${BASE}/invitation?token=${encodeURIComponent(token)}`).then((r) => r.json()).then((data: InvitationSummary) => {
      setInvitation(data);
      setLoading(false);
    }).catch(() => { setInvitation({ ok: false, error: 'Could not reach the server. Please check your connection and try again.' }); setLoading(false); });
  }, [token]);

  useEffect(() => {
    fetch(`${BASE}/privacy-notice`).then((r) => r.json()).then((data: PrivacyNoticeResult) => { if (data.ok) setPrivacyNotice(data); }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!sessionToken) return;
    fetch(`${BASE}/terms`, { headers: { Authorization: `Bearer ${sessionToken}` } }).then((r) => r.json()).then((data: TermsResult) => { if (data.ok) setTerms(data.terms || null); });
  }, [sessionToken]);

  useEffect(() => {
    if (!sessionToken) return;
    fetch(`${BASE}/statement`, { headers: { Authorization: `Bearer ${sessionToken}` } }).then((r) => r.json()).then((data: StatementResult) => {
      if (!data.ok) { sessionStorage.removeItem(sessionKey); setSessionToken(null); return; }
      setStatement(data);
    });
  }, [sessionToken]); // eslint-disable-line

  const requestOtp = async () => {
    setBusy(true); setError(null);
    try {
      const res = await postJson<{ ok: boolean; error?: string; challengeId?: number; channel?: string; retryAfterSec?: number }>('/otp/request', { token });
      if (!res.ok) { setError(res.error || 'Could not send a verification code.'); return; }
      setChallengeId(res.challengeId || null);
      setOtpChannel(res.channel || null);
      setOtpSent(true);
    } finally { setBusy(false); }
  };

  const verifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await postJson<{ ok: boolean; error?: string; sessionToken?: string }>('/otp/verify', { token, challengeId, code: code.trim() });
      if (!res.ok || !res.sessionToken) { setError(res.error || 'Verification failed.'); return; }
      sessionStorage.setItem(sessionKey, res.sessionToken);
      setSessionToken(res.sessionToken);
    } finally { setBusy(false); }
  };

  const requestPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      const res = await postJson<{ ok: boolean; error?: string; challengeId?: number; channel?: string; phone?: string; maskedPhone?: string }>('/phone/otp/request', { phone: phoneInput });
      if (!res.ok) { setError(res.error || 'Could not send a verification code.'); return; }
      setPhoneChallengeId(res.challengeId || null);
      setOtpChannel(res.channel || null);
      setPhoneNormalized(res.phone || null);
      setPhoneOtpSent(true);
    } finally { setBusy(false); }
  };

  const verifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNormalized) return;
    setBusy(true); setError(null);
    try {
      const res = await postJson<{ ok: boolean; error?: string }>('/phone/otp/verify', { phone: phoneNormalized, challengeId: phoneChallengeId, code: phoneCode.trim() });
      if (!res.ok) { setError(res.error || 'Verification failed.'); return; }
      sessionStorage.setItem(`${sessionKey}_phone`, phoneNormalized);
      const list = await fetch(`${BASE}/phone/requests?phone=${encodeURIComponent(phoneNormalized)}&challengeId=${phoneChallengeId}`).then((r) => r.json()) as { ok: boolean; error?: string; requests?: PhoneRequestSummary[] };
      if (!list.ok) { setError(list.error || 'Could not load your confirmations.'); return; }
      if ((list.requests || []).length === 0) { setError('No account was found for this phone number. Please contact the Avatar office.'); return; }
      const ready = list.requests!.filter((r) => r.ready);
      if (ready.length === 1 && list.requests!.length === 1) { await selectPhoneRequest(ready[0].requestId!, phoneNormalized); return; }
      setPhoneRequests(list.requests!);
    } finally { setBusy(false); }
  };

  const selectPhoneRequest = async (requestId: number, phoneOverride?: string) => {
    const phone = phoneOverride || phoneNormalized;
    if (!phone) return;
    setBusy(true); setError(null);
    try {
      const res = await postJson<{ ok: boolean; error?: string; sessionToken?: string }>('/phone/select', { phone, challengeId: phoneChallengeId, requestId });
      if (!res.ok || !res.sessionToken) { setError(res.error || 'Could not open this confirmation.'); return; }
      sessionStorage.setItem(sessionKey, res.sessionToken);
      setSessionToken(res.sessionToken);
    } finally { setBusy(false); }
  };

  const toggleDispute = (entryId: number, maxPaise: number) => {
    setDisputeDrafts((prev) => {
      const existing = prev[entryId];
      if (existing?.checked) { const { [entryId]: _drop, ...rest } = prev; return rest; }
      return { ...prev, [entryId]: { checked: true, disputedAmountPaise: maxPaise, category: 'already_paid', explanation: '' } };
    });
  };
  const updateDraft = (entryId: number, patch: Partial<DisputeDraft>) => setDisputeDrafts((prev) => ({ ...prev, [entryId]: { ...prev[entryId], ...patch } }));
  const disputedTotal = Object.values(disputeDrafts).reduce((sum, d) => sum + (d.checked ? d.disputedAmountPaise : 0), 0);

  const submitConfirmation = async () => {
    if (!sessionToken) return;
    setBusy(true); setError(null);
    const base = { authorizedName, authorizedDesignation, termsAccepted };
    try {
      if (actionMode === 'authorize-full') {
        const res = await fetch(`${BASE}/confirm/full`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }, body: JSON.stringify(base) }).then((r) => r.json());
        setResult(res); if (!res.ok) setError(res.error || 'Could not submit.');
      } else {
        const disputedItems = Object.entries(disputeDrafts).filter(([, d]) => d.checked).map(([entryId, d]) => ({
          entryId: Number(entryId), disputedAmountPaise: d.disputedAmountPaise, category: d.category, explanation: d.explanation,
        }));
        const res = await fetch(`${BASE}/confirm/partial`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sessionToken}` }, body: JSON.stringify({ ...base, disputedItems }) }).then((r) => r.json());
        setResult(res); if (!res.ok) setError(res.error || 'Could not submit.');
      }
    } finally { setBusy(false); }
  };

  if (loading) {
    return <Shell privacyNotice={privacyNotice}><p className="text-sm text-[var(--text-3)]">Loading…</p></Shell>;
  }
  if (!phoneMode && !invitation?.ok) {
    return <Shell privacyNotice={privacyNotice}><p className="text-sm text-red-500">{invitation?.error || 'This confirmation link is invalid.'}</p></Shell>;
  }

  if (statement?.ok && statement.snapshot) {
    const s = statement.snapshot;

    if (result?.ok) {
      return (
        <Shell privacyNotice={privacyNotice}>
          <h1 className="mb-1 text-lg font-bold text-[var(--text)]">{result.status === 'Confirmed' ? 'Statement confirmed' : 'Response submitted'}</h1>
          <p className="text-sm text-[var(--text-3)]">
            {result.status === 'Confirmed'
              ? `Thank you. You have confirmed the balance of ${money(s.closing_balance_paise)} for statement ${s.statement_number}.`
              : `Thank you. Your response has been recorded, with the disputed item(s) flagged for the Avatar team to review. The rest of the statement stands confirmed.`}
          </p>
          {result.disputeId && (
            <div className="mt-4 rounded-lg border border-[var(--border)] p-3">
              <p className="text-xs font-medium text-[var(--text-2)]">Have a receipt, payment screenshot, or other proof for your disputed item(s)? You can attach it here.</p>
              {evidenceUploaded.length > 0 && (
                <ul className="mt-1.5 space-y-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">{evidenceUploaded.map((n, i) => <li key={i}>✓ {n} uploaded</li>)}</ul>
              )}
              <label className="mt-2 inline-block cursor-pointer text-xs font-medium text-[var(--accent-text)]">
                {evidenceBusy ? 'Uploading…' : '+ Attach a file (photo or PDF)'}
                <input type="file" className="hidden" disabled={evidenceBusy} accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadEvidence(f); e.target.value = ''; }} />
              </label>
              {error && <p className="mt-1 text-xs text-red-500">{error}</p>}
            </div>
          )}
          <p className="mt-3 text-xs text-[var(--text-4)]">If you have any questions, please contact the Avatar office.</p>
        </Shell>
      );
    }

    if (actionMode === 'authorize-full' || actionMode === 'authorize-partial') {
      return (
        <Shell wide privacyNotice={privacyNotice}>
          <h1 className="mb-1 text-lg font-bold text-[var(--text)]">{actionMode === 'authorize-full' ? 'Confirm statement' : 'Submit dispute'}</h1>
          <p className="mb-4 text-sm text-[var(--text-4)]">
            {actionMode === 'authorize-full'
              ? `You are confirming the full balance of ${money(s.closing_balance_paise)}.`
              : `You are confirming the statement except for ${Object.values(disputeDrafts).filter((d) => d.checked).length} disputed item(s) totalling ${money(disputedTotal)}.`}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs">Your name<input className="input mt-1 block w-full" value={authorizedName} onChange={(e) => setAuthorizedName(e.target.value)} /></label>
            <label className="text-xs">Your capacity
              <select className="input mt-1 block w-full" value={authorizedDesignation} onChange={(e) => setAuthorizedDesignation(e.target.value)}>
                <option value="">Select…</option>
                {DESIGNATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
            </label>
          </div>

          {terms && (
            <div className="mt-4 rounded-lg border border-[var(--border)] p-3">
              <button type="button" className="text-xs font-semibold text-[var(--accent-text)]" onClick={() => setShowTerms((v) => !v)}>{showTerms ? 'Hide terms ▲' : 'Read terms ▼'}</button>
              {showTerms && <pre className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-3)]">{terms.content}</pre>}
              {terms.legalReviewStatus !== 'approved' && <p className="mt-1 text-[10px] text-amber-600 dark:text-amber-400">Draft terms — pending formal legal review.</p>}
              <label className="mt-2 flex items-start gap-2 text-xs">
                <input type="checkbox" className="mt-0.5" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} />
                <span>I have read and agree to the terms above.</span>
              </label>
            </div>
          )}

          {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
          <div className="mt-4 flex gap-2">
            <button className="btn-outline" disabled={busy} onClick={() => { setActionMode(actionMode === 'authorize-full' ? 'view' : 'select-disputes'); setError(null); }}>Back</button>
            <button className="btn-primary flex-1" disabled={busy || !authorizedName.trim() || !authorizedDesignation || !termsAccepted} onClick={submitConfirmation}>{busy ? 'Submitting…' : 'Submit'}</button>
          </div>
        </Shell>
      );
    }

    return (
      <Shell wide privacyNotice={privacyNotice}>
        <div className="mb-4">
          <h1 className="text-lg font-bold text-[var(--text)]">Account Statement</h1>
          <p className="text-sm text-[var(--text-4)]">{statement.request?.retailerLedgerName} · {statement.request?.firm}</p>
        </div>
        <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <SummaryBox label="Opening" value={money(s.opening_balance_paise)} />
          <SummaryBox label="Total Debit" value={money(s.total_debit_paise)} />
          <SummaryBox label="Total Credit" value={money(s.total_credit_paise)} />
          <SummaryBox label="Closing (Payable)" value={money(s.closing_balance_paise)} tone="strong" />
        </div>
        <p className="mb-3 text-xs text-[var(--text-4)]">Statement {s.statement_number} · Period {fmtYmd(s.period_start)} to {fmtYmd(s.period_end)} · As of {fmtYmd(s.cutoff_date)} {s.cutoff_time}</p>
        {statement.request?.status && statement.request.status !== 'Sent' && statement.request.status !== 'Draft' && (
          <div className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
            This statement's status is <strong>{statement.request.status}</strong>. You already submitted a response.
          </div>
        )}
        <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-[var(--border)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              {actionMode === 'select-disputes' && <th className="px-2 py-1.5"></th>}
              <th className="px-2 py-1.5">Date</th><th className="px-2 py-1.5">Type / No.</th>
              <th className="px-2 py-1.5 text-right">Debit</th><th className="px-2 py-1.5 text-right">Credit</th><th className="px-2 py-1.5 text-right">Balance</th>
            </tr></thead>
            <tbody>
              {s.entries.map((e) => {
                const draft = disputeDrafts[e.id];
                const rowMax = e.debit_paise || e.credit_paise || 0;
                return (
                  <React.Fragment key={e.id}>
                    <tr className="border-b border-[var(--border)] last:border-0">
                      {actionMode === 'select-disputes' && (
                        <td className="px-2 py-1.5"><input type="checkbox" checked={!!draft?.checked} disabled={!rowMax} onChange={() => toggleDispute(e.id, rowMax)} /></td>
                      )}
                      <td className="px-2 py-1.5">{fmtYmd(e.entry_date)}</td>
                      <td className="px-2 py-1.5">{e.voucher_type}{e.voucher_number ?` / ${e.voucher_number}` : ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{e.debit_paise ? money(e.debit_paise) : ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{e.credit_paise ? money(e.credit_paise) : ''}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums">{money(e.running_balance_paise)}</td>
                    </tr>
                    {actionMode === 'select-disputes' && draft?.checked && (
                      <tr className="border-b border-[var(--border)] bg-[var(--surface-2)]">
                        <td colSpan={6} className="px-2 py-2">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <label className="text-[11px]">Disputed amount
                              <input type="number" className="input mt-0.5 block w-full" min={0} max={rowMax / 100} step="0.01"
                                value={draft.disputedAmountPaise / 100}
                                onChange={(ev) => updateDraft(e.id, { disputedAmountPaise: Math.max(0, Math.min(rowMax, Math.round(Number(ev.target.value) * 100))) })} />
                            </label>
                            <label className="text-[11px]">Reason
                              <select className="input mt-0.5 block w-full" value={draft.category} onChange={(ev) => updateDraft(e.id, { category: ev.target.value })}>
                                {DISPUTE_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                              </select>
                            </label>
                            <label className="text-[11px]">Details (optional)
                              <input className="input mt-0.5 block w-full" value={draft.explanation} onChange={(ev) => updateDraft(e.id, { explanation: ev.target.value })} />
                            </label>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
              {s.entries.length === 0 && <tr><td colSpan={6} className="px-2 py-4 text-center text-[var(--text-4)]">No transactions in this period.</td></tr>}
            </tbody>
          </table>
        </div>

        {(!statement.request?.status || statement.request.status === 'Sent' || statement.request.status === 'Draft') && (
          <div className="mt-4">
            {actionMode === 'view' && (
              <div className="flex flex-col gap-2 sm:flex-row">
                <button className="btn-primary flex-1" onClick={() => setActionMode('authorize-full')}>Confirm statement in full</button>
                <button className="btn-outline flex-1" onClick={() => setActionMode('select-disputes')}>Dispute specific items</button>
              </div>
            )}
            {actionMode === 'select-disputes' && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] p-3">
                <div className="text-xs text-[var(--text-3)]">{Object.values(disputeDrafts).filter((d) => d.checked).length} item(s) selected · Total disputed: <span className="font-semibold text-[var(--text)]">{money(disputedTotal)}</span></div>
                <div className="flex gap-2">
                  <button className="btn-outline text-xs" onClick={() => { setActionMode('view'); setDisputeDrafts({}); }}>Cancel</button>
                  <button className="btn-primary text-xs" disabled={disputedTotal <= 0} onClick={() => setActionMode('authorize-partial')}>Continue</button>
                </div>
              </div>
            )}
          </div>
        )}
        <p className="mt-4 text-xs text-[var(--text-4)]">If you have any questions about this statement, please contact the Avatar office.</p>
      </Shell>
    );
  }

  if (phoneMode) {
    if (phoneRequests) {
      return (
        <Shell privacyNotice={privacyNotice}>
          <h1 className="mb-1 text-lg font-bold text-[var(--text)]">Select a statement</h1>
          <p className="mb-4 text-sm text-[var(--text-4)]">We found {phoneRequests.length} account(s) for this phone number.</p>
          <div className="space-y-2">
            {phoneRequests.map((r) => (
              <button
                key={`${r.firm}::${r.retailerLedgerName}`}
                className={`flex w-full items-center justify-between rounded-lg border p-3 text-left ${r.ready ? 'border-[var(--border)] hover:bg-[var(--surface-2)]' : 'cursor-default border-dashed border-[var(--border)] opacity-70'}`}
                disabled={busy || !r.ready}
                onClick={() => r.ready && selectPhoneRequest(r.requestId!)}
              >
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">{r.firm}</div>
                  <div className="text-xs text-[var(--text-4)]">
                    {r.ready ? <>Statement {r.statementNumber || '—'} · As of {fmtYmd(r.cutoffDate)} · {r.status}</> : 'Statement not ready yet — please contact the office'}
                  </div>
                </div>
                {r.ready && <span className="text-xs text-[var(--text-4)]">View →</span>}
              </button>
            ))}
          </div>
          {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
        </Shell>
      );
    }
    if (phoneOtpSent) {
      return (
        <Shell privacyNotice={privacyNotice}>
          <h1 className="mb-1 text-lg font-bold text-[var(--text)]">Enter verification code</h1>
          <p className="mb-4 text-sm text-[var(--text-4)]">
            {otpChannel === 'manual'
              ? 'The Avatar team will call you shortly with your verification code.'
              : `A code was sent to your phone number.`}
          </p>
          <form onSubmit={verifyPhoneOtp}>
            <label className="label">6-digit code</label>
            <input className="input mt-1 mb-3 w-full tracking-[0.3em]" inputMode="numeric" maxLength={6} autoFocus value={phoneCode} onChange={(e) => setPhoneCode(e.target.value.replace(/\D/g, ''))} />
            {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
            <button className="btn-primary w-full" type="submit" disabled={busy || phoneCode.length !== 6}>{busy ? 'Verifying…' : 'Verify'}</button>
          </form>
          <button className="btn-outline mt-2 w-full text-xs" disabled={busy} onClick={requestPhoneOtp}>Resend code</button>
        </Shell>
      );
    }
    return (
      <Shell privacyNotice={privacyNotice}>
        <h1 className="mb-1 text-lg font-bold text-[var(--text)]">Confirm your account statement</h1>
        <p className="mb-4 text-sm text-[var(--text-4)]">Enter your registered mobile number to securely view and confirm your account balance with Avatar.</p>
        <form onSubmit={requestPhoneOtp}>
          <label className="label">Mobile number</label>
          <input className="input mt-1 mb-3 w-full" inputMode="numeric" maxLength={10} placeholder="10-digit mobile number" autoFocus value={phoneInput} onChange={(e) => setPhoneInput(e.target.value.replace(/\D/g, ''))} />
          {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
          <button className="btn-primary w-full" type="submit" disabled={busy || phoneInput.length !== 10}>{busy ? 'Sending…' : 'Send verification code'}</button>
        </form>
      </Shell>
    );
  }

  const inv = invitation as InvitationSummary;

  if (otpSent) {
    return (
      <Shell privacyNotice={privacyNotice}>
        <h1 className="mb-1 text-lg font-bold text-[var(--text)]">Enter verification code</h1>
        <p className="mb-4 text-sm text-[var(--text-4)]">
          {otpChannel === 'manual'
            ? 'The Avatar team will call you shortly with your verification code.'
            : `A code was sent to your phone ending ${inv.phoneHint}.`}
        </p>
        <form onSubmit={verifyOtp}>
          <label className="label">6-digit code</label>
          <input className="input mt-1 mb-3 w-full tracking-[0.3em]" inputMode="numeric" maxLength={6} autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
          <button className="btn-primary w-full" type="submit" disabled={busy || code.length !== 6}>{busy ? 'Verifying…' : 'Verify'}</button>
        </form>
        <button className="btn-outline mt-2 w-full text-xs" disabled={busy} onClick={requestOtp}>Resend code</button>
      </Shell>
    );
  }

  return (
    <Shell privacyNotice={privacyNotice}>
      <h1 className="mb-1 text-lg font-bold text-[var(--text)]">Confirm your account statement</h1>
      <p className="mb-4 text-sm text-[var(--text-4)]">
        Statement {inv.statementNumber} from {inv.firm}, as of {fmtYmd(inv.cutoffDate)}.
        To view your balance securely, we'll verify your phone number ending <strong>{inv.phoneHint}</strong>.
      </p>
      {error && <p className="mb-2 text-sm text-red-500">{error}</p>}
      <button className="btn-primary w-full" disabled={busy} onClick={requestOtp}>{busy ? 'Sending…' : 'Send verification code'}</button>
    </Shell>
  );
}

function SummaryBox({ label, value, tone }: { label: string; value: string; tone?: 'strong' }) {
  return (
    <div className="rounded-lg border border-[var(--border)] p-2.5">
      <div className="text-[10px] uppercase tracking-wide text-[var(--text-4)]">{label}</div>
      <div className={`mt-0.5 text-sm font-semibold tabular-nums ${tone === 'strong' ? 'text-[var(--accent-text)]' : 'text-[var(--text)]'}`}>{value}</div>
    </div>
  );
}

function Shell({ children, wide, privacyNotice }: { children: React.ReactNode; wide?: boolean; privacyNotice?: PrivacyNoticeResult | null }) {
  const [showPrivacy, setShowPrivacy] = useState(false);
  return (
    <div className="grid min-h-screen place-items-start justify-center bg-[var(--bg)] p-6 pt-16">
      <div className={`card w-full p-8 ${wide ? 'max-w-3xl' : 'max-w-sm'}`}>
        <div className="mb-6 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">Avatar Account Confirmation</h2>
          </div>
        </div>
        {children}
        {privacyNotice?.content && (
          <div className="mt-6 border-t border-[var(--border)] pt-3">
            <button type="button" className="text-[11px] font-medium text-[var(--text-4)] underline decoration-dotted hover:text-[var(--text-2)]" onClick={() => setShowPrivacy((v) => !v)}>
              {showPrivacy ? 'Hide privacy notice ▲' : 'Privacy notice ▼'}
            </button>
            {showPrivacy && (
              <>
                {privacyNotice.status !== 'approved' && <p className="mt-2 text-[10px] text-amber-600 dark:text-amber-400">Draft notice — pending formal legal review.</p>}
                <pre className="mt-2 max-h-56 overflow-y-auto whitespace-pre-wrap text-[11px] leading-relaxed text-[var(--text-3)]">{privacyNotice.content}</pre>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
