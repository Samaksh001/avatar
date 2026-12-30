import React, { useState } from 'react';
import { getToken } from '../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../lib/cloudCsrfHeader';
import { shareFile } from './share';

export async function fetchInvoicePdf(firm: string, voucherId: number | string): Promise<Uint8Array> {
  const token = getToken();
  const res = await fetch(`/api/voucher/${encodeURIComponent(firm)}/${encodeURIComponent(String(voucherId))}/invoice.pdf`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
  });
  if (!res.ok) { const body = await res.json().catch(() => ({})); throw new Error(body.error || 'Could not make the invoice PDF.'); }
  return new Uint8Array(await res.arrayBuffer());
}

export type BillKind = 'invoice' | 'credit' | 'debit';
export function billKind(v: { cls?: string; type?: string }): BillKind | null {
  const t = String(v.cls || v.type || '');
  if (/credit\s*note/i.test(t)) return 'credit';
  if (/debit\s*note/i.test(t)) return 'debit';
  return /^sales\b(?!\s*order)/i.test(t) ? 'invoice' : null;
}
const KIND_WORD: Record<BillKind, string> = { invoice: 'invoice', credit: 'credit note', debit: 'debit note' };
const FILE_WORD: Record<BillKind, string> = { invoice: 'Invoice', credit: 'Credit Note', debit: 'Debit Note' };

export const invoiceFileName = (no: string, party: string, kind: BillKind = 'invoice') =>
  `${FILE_WORD[kind]} ${String(no || '').replace(/[\\/:*?"<>|]+/g, '-')} ${String(party || '').replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 50)}.pdf`;

export function InvoicePdfButton({ firm, voucherId, no, party, amountText, kind = 'invoice' }: { firm: string; voucherId: number; no: string; party: string; amountText?: string; kind?: BillKind }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const word = KIND_WORD[kind];
  async function send() {
    setBusy(true); setNote('');
    try {
      const outcome = await shareFile(await fetchInvoicePdf(firm, voucherId), invoiceFileName(no, party, kind), 'application/pdf', `${party} · ${word} ${no}${amountText ? ` · ${amountText}` : ''}`);
      if (outcome === 'downloaded') setNote(`The ${word} is saved on this phone. Open WhatsApp, pick the contact and attach it.`);
      else if (outcome === 'linked') setNote(`WhatsApp opened with a link to the ${word}. Pick the contact and send.`);
      else if (outcome === 'unsupported') setNote('This phone could not share the PDF. Check the internet and try again.');
    } catch (e: any) { setNote(e?.message || `Could not make the ${word} PDF.`); }
    finally { setBusy(false); }
  }
  return (
    <div>
      <button type="button" onClick={() => void send()} disabled={busy}
        className="min-h-12 w-full rounded-[var(--r-md)] bg-[var(--accent)] px-4 text-[15px] font-semibold text-white disabled:opacity-60">
        {busy ? `Making the ${word}…` : `Send ${word} PDF`}
      </button>
      {note && <div className="mt-1 text-[12px] text-[var(--text-3)]">{note}</div>}
    </div>
  );
}
