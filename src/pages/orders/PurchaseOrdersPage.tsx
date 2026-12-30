import React from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { orderService } from '../../services';
import { PageHeader } from '../../components/filters/Filters';
import { Loading, ErrorState, DataUnavailable } from '../../components/common/States';

export default function PurchaseOrdersPage() {
  const { firm } = useApp();
  const { data, loading, error, reload } = useAsync(() => orderService.purchaseOrders(firm), [firm]);
  return (
    <div className="space-y-4">
      <PageHeader title="Pending Purchase Orders" subtitle="From synced purchase orders" />
      {loading && <Loading />}
      {error && <ErrorState error={error} onRetry={reload} />}
      {data && !loading && <DataUnavailable message={data.warning || 'No purchase order data available in synced export.'} />}
    </div>
  );
}
