import React, { useEffect, useMemo, useState } from 'react';
import { useAsync } from '../app/useAsync';
import { ledgerRepo } from '../data/repositories';
import { presetToRange } from '../utils/dateRanges';
import { dateToYmd, displayDate, inrDrCr, inrExact } from '../utils/format';
import { openWhatsApp, shareFile } from './share';
import { statementPdf, type Statement } from './statementPdf';
import { BigButton, BottomSheet, EmptyState, FilterChips, InlineError, Notice, Skeleton } from './ui';
import { BillSheet } from './owner';
import { shopCall } from './offline/shopCache';
import { AccountEntries, BalanceBar, entryLabel } from './AccountEntries';

type Period = 'month' | 'quarter' | 'year' | 'lastYear';
const PERIODS: { key: Period; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'Last 3 months' },
  { key: 'year', label: 'This year' },
  { key: 'lastYear', label: 'Last year' },
];
const MESSAGE_LINES = 40;

function rangeFor(period: Period) {
  const today = dateToYmd(new Date());
  const cap = (r: { from: string; to: string } | null) => (r ? { from: r.from, to: r.to > today ? today : r.to } : r);
  if (period === 'month') return cap(presetToRange('thisMonth'));
  if (period === 'year') return cap(presetToRange('thisFY'));
  if (period === 'lastYear') return cap(presetToRange('lastFY'));
  const now = new Date();
  return { from: dateToYmd(new Date(now.getFullYear(), now.getMonth() - 2, 1)), to: today };
}

function balanceText(n: number): string {
  return inrDrCr(n);
}

export function statementMessage({ ledgerName, firmName, from, to, statement }: { ledgerName: string; firmName: string; from: string; to: string; statement: Statement }): string {
  const shown = statement.lines.slice(-MESSAGE_LINES);
  const first = shown[0];
  const openingShown = first ? first.balance - first.amount : statement.opening;
  const skipped = statement.lines.length - shown.length;
  return [
    `*${ledgerName}*`,
    `Account statement${firmName ? ` · ${firmName}` : ''}`,
    `${displayDate(from)} to ${displayDate(to)}`,
    '',
    skipped > 0 ? `Balance brought forward: ${balanceText(openingShown)} (${skipped} earlier entries)` : `Opening balance: ${balanceText(openingShown)}`,
    ...shown.map((line) => `${displayDate(line.date)}  ${entryLabel(line)}  ${line.debit ? `Dr ${inrExact(line.debit)}` : `Cr ${inrExact(line.credit)}`}`),
    '',
    `Closing balance: *${balanceText(statement.closing)}*`,
    '',
    'Please check and confirm. Thank you.',
  ].join('\n');
}

export const statementRange = (period: Period) => rangeFor(period);

const fileNameFor = (ledgerName: string, to: string) => `Statement ${ledgerName.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)} ${displayDate(to)}.pdf`;

export default function StatementSheet({ open, onClose, firm, firmName, ledgerName, mobile }: {
  open: boolean; onClose: () => void; firm: string; firmName: string; ledgerName: string; mobile?: string | null;
}) {
  const [period, setPeriod] = useState<Period>('year');
  const range = useMemo(() => rangeFor(period), [period]);
  const { data, loading, error, reload } = useAsync<Statement | null>(
    () => (open && firm && ledgerName && range ? shopCall(`${firm}::${ledgerName}`, `statement:${range.from}:${range.to}`, () => ledgerRepo.statement(firm, ledgerName, range)) : Promise.resolve(null)),
    [open, firm, ledgerName, range?.from, range?.to],
  );
  const lines = data?.lines || [];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: 'blue' | 'amber' | 'green'; text: string } | null>(null);
  const [bill, setBill] = useState<{ firm: string; id: number; title: string } | null>(null);

  const [ready, setReady] = useState<{ key: string; bytes: Uint8Array } | null>(null);
  const pdfKey = data && range ? `${ledgerName}|${range.from}|${range.to}|${lines.length}|${data.closing}` : '';
  useEffect(() => {
    if (!open || !data || !range) return;
    let live = true;
    statementPdf({ ledgerName, firmName, from: range.from, to: range.to, statement: data })
      .then((bytes) => { if (live) setReady({ key: pdfKey, bytes }); })
      .catch(() => {  });
    return () => { live = false; };
  }, [open, pdfKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sendPdf() {
    if (!data || !range) return;
    setBusy(true); setNote(null);
    try {
      const bytes = ready?.key === pdfKey ? ready.bytes : await statementPdf({ ledgerName, firmName, from: range.from, to: range.to, statement: data });
      const outcome = await shareFile(bytes, fileNameFor(ledgerName, range.to), 'application/pdf', `${ledgerName} · account statement ${displayDate(range.from)} to ${displayDate(range.to)}`);
      if (outcome === 'downloaded') setNote({ tone: 'green', text: 'The PDF is saved on this phone. Open WhatsApp, pick the contact and attach it.' });
      else if (outcome === 'linked') setNote({ tone: 'green', text: 'WhatsApp opened with a link to the PDF. Pick the contact and send.' });
      else if (outcome === 'unsupported') setNote({ tone: 'amber', text: 'This phone could not share the PDF. Check the internet and try again, or send the text for now.' });
    } catch (e: any) {
      setNote({ tone: 'amber', text: `Could not make the PDF: ${String(e?.message || e)}` });
    } finally { setBusy(false); }
  }

  function sendText() {
    if (!data || !range) return;
    openWhatsApp(null, statementMessage({ ledgerName, firmName, from: range.from, to: range.to, statement: data }));
  }

  return (
    <BottomSheet open={open} onClose={onClose} title="Account statement"
      footer={(
        <div className="space-y-2">
          {data && !loading && <BalanceBar label="Closing balance" balance={data.closing} className="-mx-4 -mt-3 border-b border-[var(--border-soft)]" />}
          <BigButton onClick={() => void sendPdf()} disabled={!data || loading || busy}>{busy ? 'Making the PDF…' : 'Send PDF'}</BigButton>
          <button type="button" onClick={sendText} disabled={!data || loading} className="min-h-11 w-full text-center text-[13.5px] font-semibold text-[var(--accent-text)] disabled:opacity-40">Send as text instead</button>
        </div>
      )}>
      <div className="space-y-3">
        <div className="text-[13px] text-[var(--text-3)]">{ledgerName}{firmName ? ` · ${firmName}` : ''}{mobile ? ` · their number in Tally: ${mobile}` : ''}</div>
        <FilterChips options={PERIODS} value={period} onChange={setPeriod} />
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {loading ? <Skeleton rows={6} /> : error ? <InlineError error={error} onRetry={reload} /> : !data ? null : (
          <>
            <div className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)]" style={{ gap: 1 }}>
              <div className="bg-[var(--surface)] px-3.5 py-2.5">
                <div className="text-[12px] text-[var(--text-3)]">Opening</div>
                <div className="mt-0.5 text-[16px] font-semibold tabular-nums">{balanceText(data.opening)}</div>
              </div>
              <div className="bg-[var(--surface)] px-3.5 py-2.5">
                <div className="text-[12px] text-[var(--text-3)]">Closing</div>
                <div className={`mt-0.5 text-[16px] font-semibold tabular-nums ${data.closing < -0.5 ? 'text-[var(--bad)]' : ''}`}>{balanceText(data.closing)}</div>
              </div>
            </div>
            {lines.length === 0 ? <EmptyState title="No entries in this period" sub="Pick a longer period to see older bills and payments." /> : (
              <AccountEntries key={`${ledgerName}-${range?.from}-${range?.to}`} lines={lines} opening={data.opening} onOpen={(line) => setBill({ firm: line.firm || firm, id: Number(line.voucherId), title: entryLabel(line) })} />
            )}
          </>
        )}
      </div>
      <BillSheet firmKey={bill?.firm || firm} voucherId={bill?.id ?? null} title={bill?.title} onClose={() => setBill(null)} />
    </BottomSheet>
  );
}
