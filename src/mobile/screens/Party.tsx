import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { canOpenOrder } from '../canOpen';
import { useAsync } from '../../app/useAsync';
import { ledgerRepo } from '../../data/repositories';
import { inrDrCr, inrExact } from '../../utils/format';
import { IconReceipt, IconUsers, IconBook, IconBoard, IconChat } from '../../components/ui/Icons';
import { EmptyState, InlineError, Skeleton } from '../ui';
import { PeriodBar } from '../PeriodBar';
import { usePeriod, periodRange } from '../period';
import { BillSheet, balanceWords, useCompanyKey } from '../owner';
import StatementSheet from '../StatementSheet';
import { AccountEntries, BalanceBar, entryLabel } from '../AccountEntries';
import { retailerIdFor } from '../retailerId';
import { ShopAccount } from '../../components/retailer/ShopAccount';
import { useRegisterRefresh } from '../usePullToRefresh';

interface Line { date: string; voucherNo: string; voucherType: string; debit: number; credit: number; amount: number; balance: number; firm: string; voucherId: number; narration?: string }
interface Statement { opening: number; closing: number; totalDebit: number; totalCredit: number; lines: Line[] }
interface Ledger { name: string; group: string; firm: string; mobile?: string; balance?: number; salesman?: string; kind?: string }

const drcr = (n: number) => inrDrCr(n);
const digits = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length === 10 ? `91${d}` : d; };

function Action({ label, onClick, icon, href }: { label: string; onClick?: () => void; icon: React.ReactNode; href?: string }) {
  const cls = 'flex min-h-[72px] flex-1 flex-col items-center justify-center gap-1 rounded-[var(--r-md)] text-[12.5px] font-medium text-[var(--text-2)] active:bg-[var(--surface-3)]';
  const inner = <><span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]">{icon}</span>{label}</>;
  return href ? <a href={href} className={cls}>{inner}</a> : <button onClick={onClick} className={cls}>{inner}</button>;
}

const PhoneIcon = () => <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z" /></svg>;
const ChatIcon = () => <svg viewBox="0 0 24 24" width={19} height={19} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"><path d="M21 11.5a8.4 8.4 0 0 1-12.4 7.4L3 21l2.1-5.4A8.4 8.4 0 1 1 21 11.5z" /></svg>;

export default function Party() {
  const [params] = useSearchParams();
  const nav = useNavigate();
  const app = useApp();
  const { user, permissions } = useAuth();
  const keyFor = useCompanyKey();
  const firm = params.get('firm') || String(app.firm);
  const name = params.get('name') || '';
  const period = usePeriod((s) => s.period);
  const range = periodRange(period);
  const [statementOpen, setStatementOpen] = useState(false);
  const [bill, setBill] = useState<{ firm: string; id: number; title: string } | null>(null);

  const ledger = useAsync(async () => {
    const res = await ledgerRepo.search(firm, name);
    const rows = (res?.rows || []) as Ledger[];
    return rows.find((r) => r.name === name) || rows.find((r) => r.name.toLowerCase() === name.toLowerCase()) || null;
  }, [firm, name]);
  const statement = useAsync<Statement>(() => ledgerRepo.statement(firm, name, range), [firm, name, range.from, range.to]);
  useRegisterRefresh(() => { ledger.reload(); statement.reload(); });

  const l = ledger.data;
  const mobile = l?.mobile || '';
  const balance = Number(l?.balance ?? 0);
  const b = balanceWords(balance);
  const company = app.companies.find((c) => c.key === firm);
  const sameFirm = firm === app.firm && firm !== '__combined__';
  const salesman = l?.salesman && !/^\(no salesman\)$/i.test(l.salesman) ? l.salesman : '';
  const s = statement.data;

  return (
    <div className="space-y-4 pb-2">
      <section className="rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--surface)] px-4 pb-2 pt-4 shadow-[var(--sh-1)]">
        <h2 className="font-[family-name:var(--f-display)] text-[19px] font-semibold leading-snug text-[var(--text)]">{name}</h2>
        <div className="mt-0.5 text-[13px] text-[var(--text-3)]">{[l?.group, salesman, firm === '__combined__' ? l?.firm : null].filter(Boolean).join(' · ') || (ledger.loading ? '…' : '')}</div>
        <div className={`mt-3 font-[family-name:var(--f-display)] text-[26px] font-semibold leading-tight tabular-nums ${b.tone}`}>{ledger.loading ? '…' : b.text}</div>
        <div className="text-[12px] text-[var(--text-4)]">balance today, as Tally last synced</div>
        <div className="mt-3 flex gap-1 border-t border-[var(--border-soft)] pt-2">
          {mobile && <Action label="Call" icon={<PhoneIcon />} href={`tel:${mobile}`} />}
          {mobile && <Action label="WhatsApp" icon={<ChatIcon />} href={`https://wa.me/${digits(mobile)}`} />}
          <Action label="Statement" icon={<IconBook width={19} height={19} />} onClick={() => setStatementOpen(true)} />
          {sameFirm && l?.kind !== 'supplier' && canOpenOrder(user, permissions) && <Action label="Order" icon={<IconReceipt width={19} height={19} />} onClick={() => nav(`/m/order?retailer=${encodeURIComponent(name)}`)} />}
          {sameFirm && l?.kind !== 'supplier' && <Action label="Boards" icon={<IconBoard width={19} height={19} />} onClick={() => nav(`/m/advertisement?retailer=${encodeURIComponent(name)}`)} />}
          {l?.kind !== 'supplier' && <Action label="Chat" icon={<IconChat width={19} height={19} />} onClick={() => nav(`/m/chat?shop=${encodeURIComponent(name)}`)} />}
          {company && l?.kind === 'customer' && <Action label="Profile" icon={<IconUsers width={19} height={19} />} onClick={() => nav(`/m/retailer/${retailerIdFor(company.name, name)}`)} />}
        </div>
      </section>

      {company && l?.kind === 'customer' && <ShopAccount id={retailerIdFor(company.name, name)} />}

      <PeriodBar />

      {statement.loading ? <Skeleton rows={6} /> : statement.error ? <InlineError error={statement.error} onRetry={statement.reload} /> : s && (
        <>
          <section className="grid grid-cols-2 overflow-hidden rounded-[var(--r-lg)] border border-[var(--border-soft)] bg-[var(--border-soft)]" style={{ gap: 1 }}>
            {[
              { label: 'Opening', value: drcr(s.opening) },
              { label: 'Closing', value: drcr(s.closing) },
              { label: 'Billed (Dr)', value: inrExact(s.totalDebit) },
              { label: 'Received (Cr)', value: inrExact(s.totalCredit) },
            ].map((x) => (
              <div key={x.label} className="bg-[var(--surface)] px-4 py-2.5">
                <div className="text-[12px] text-[var(--text-3)]">{x.label}</div>
                <div className="text-[15.5px] font-semibold tabular-nums text-[var(--text)]">{x.value}</div>
              </div>
            ))}
          </section>
          {s.lines.length === 0 ? <EmptyState title="No entries in this period" sub="Step the period back, or pick a longer one." />
            : <AccountEntries key={`${name}-${range.from}-${range.to}`} lines={s.lines} opening={s.opening} onOpen={(line) => setBill({ firm: keyFor(line.firm), id: Number(line.voucherId), title: entryLabel(line) })} />}
        </>
      )}

      { }
      {s && !statement.loading && <BalanceBar label="Closing balance" balance={s.closing} className="sticky bottom-[calc(68px+env(safe-area-inset-bottom))] z-20 -mx-1 rounded-[var(--r-md)] border border-[var(--border)] shadow-[var(--sh-2)]" />}

      <StatementSheet open={statementOpen} onClose={() => setStatementOpen(false)} firm={firm} firmName={company?.name || firm} ledgerName={name} mobile={mobile || null} />
      <BillSheet firmKey={bill?.firm || firm} voucherId={bill?.id ?? null} title={bill?.title} onClose={() => setBill(null)} />
    </div>
  );
}
