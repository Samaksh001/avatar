import React, { FormEvent, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useAuth } from '../../app/useAuth';

/** Calls the service pages' server. A refusal keeps the whole answer in error.body. */
export async function serviceApi(path: string, init?: RequestInit): Promise<any> {
  const token = getToken();
  const response = await fetch(`/api/customer-operations${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.ok === false) throw Object.assign(new Error(body.error || 'Request failed'), { body });
  return body;
}

/** A one-time key: the server does a thing only once for the same key. Make it when the form opens. */
export const oneTimeKey = (what: string) => `${what}:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;

/** What this login may do on the service pages. The server checks the same rights again. */
export function useServiceRights() {
  const user = useAuth((s) => s.user);
  const p = useAuth((s) => s.permissions);
  const admin = user?.role === 'Admin';
  return {
    admin,
    manage: admin || !!p?.manageDispatch,
    money: admin || !!p?.manageDispatch || !!p?.manageCreditControl,
    create: admin || !!p?.manageDispatch || !!p?.createOrders,
    logins: admin || !!p?.manageUsers,
  };
}

/** Who may take this job: the technicians of its centre, or one with no fixed centre. With no centre yet, the technician brings his own. */
export const techniciansFor = <T extends Record<string, any>>(technicians: T[], job?: Record<string, any> | null) => (!job ? technicians
  : technicians.filter((t) => (job.service_centre_id ? !t.service_centre_id || Number(t.service_centre_id) === Number(job.service_centre_id) : !!t.service_centre_id)));

/** A small form inside the page that asks for a reason, in place of the browser's own box. */
export function ReasonForm({ title, label, button, optional, onSave, onCancel }: { title: string; label: string; button: string; optional?: boolean; onSave: (reason: string) => Promise<void>; onCancel: () => void }) {
  const [text, setText] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (event: FormEvent) => {
    event.preventDefault(); if (busy) return;
    if (!optional && !text.trim()) { setError('Write a reason first.'); return; }
    setBusy(true); setError('');
    try { await onSave(text.trim()); } catch (e: any) { setError(e.message || 'Could not save.'); } finally { setBusy(false); }
  };
  return <form className="space-y-2 rounded-lg border border-[var(--accent-line)] bg-[var(--accent-soft)] p-3 text-left" onSubmit={save} onClick={(e) => e.stopPropagation()}>
    <div className="text-sm font-semibold">{title}</div>
    <label className="block text-xs font-medium">{label}<input autoFocus maxLength={500} className="input mt-1 w-full" value={text} onChange={(e) => { setText(e.target.value); setError(''); }} /></label>
    {error && <div role="alert" className="text-xs font-semibold text-red-700">{error}</div>}
    <div className="flex gap-2"><button className="btn-primary text-xs" disabled={busy}>{busy ? 'Saving…' : button}</button><button type="button" className="btn-outline text-xs" disabled={busy} onClick={onCancel}>Back</button></div>
  </form>;
}
