import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { ledgerService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { DataTable } from '../../components/tables/DataTable';
import { lastSyncLabel } from '../../utils/downloadName';
import { Loading, ErrorState, WarningBanner } from '../../components/common/States';
import { inr } from '../../utils/format';

export default function CashBankPage() {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => ledgerService.cashBank(firm), [firm]);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  return (
    <div className="space-y-4">
      <PageHeader title="Cash & Bank" subtitle={`Closing balances of cash and bank ledgers · ${lastSyncLabel(data?.asOf)}`} />
      <WarningBanner warnings={['These are the ledgers under Cash-in-Hand, Bank Accounts and Bank OD A/c in Tally. The balance is the closing balance of the ledger at the last sync.']} />
      <div className="card p-4"><p className="label">Total Cash & Bank</p><p className="mt-1 text-2xl font-bold text-[var(--text)]">{inr(data?.total?.amount || 0)}</p></div>
      <DataTable
        exportName="cash-bank"
        exportTitle="Cash and bank balances"
        exportPeriod={lastSyncLabel(data?.asOf)}
        compareLabel="Cash / Bank Balances"
        rows={rows}
        initialSort={[{ id: 'balance', desc: true }]}
        totalRow={{ name: 'TOTAL', balance: inr(data?.total?.amount || 0) }}
        columns={[
          { key: 'name', header: 'Ledger' },
          { key: 'group', header: 'Group' },
          { key: 'firm', header: 'Firm' },
          { key: 'balance', header: 'Balance', align: 'right', render: (r: any) => <span className={`font-medium ${r.balance < 0 ? 'text-red-500' : ''}`}>{inr(r.balance)}</span> },
        ]}
      />
    </div>
  );
}
