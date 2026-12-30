import React from 'react';
import { Link } from 'react-router-dom';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { orderManagementRepo } from '../../data/repositories/orderManagementRepo';
import { shop360Href } from '../../components/tasks/AssignTaskModal';
import { inr, displayDate } from '../../utils/format';
import { orderHref } from '../../utils/deepLinks';

export function OrderPeek({ orderId, firm, onClose }: { orderId: number; firm: string; onClose: () => void }) {
  const { data, loading, error, reload } = useAsync(() => orderManagementRepo.detail(orderId, firm), [orderId, firm]);
  const order = data?.order;
  const items = data?.items || [];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <h3 className="text-sm font-semibold">{order ? `Order ${order.order_number}` : 'Order'}</h3>
          <button className="btn-ghost text-xs" onClick={onClose}>Close</button>
        </div>
        {loading && <Loading />}
        {error && <ErrorState error={error} onRetry={reload} />}
        {data && !order && <p className="text-sm text-[var(--text-4)]">{data.error || 'This order was not found. It may belong to another company.'}</p>}
        {order && (
          <div className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">
              <span className="text-[var(--text-4)]">Shop</span><span className="font-medium">{order.retailer_ledger_name}</span>
              <span className="text-[var(--text-4)]">Salesman</span><span>{order.salesman || '—'}</span>
              <span className="text-[var(--text-4)]">Date</span><span>{displayDate(order.order_date)}</span>
              <span className="text-[var(--text-4)]">Status</span><span className="font-medium">{order.status}</span>
              <span className="text-[var(--text-4)]">Value</span><span>{inr(order.total_amount)}</span>
              {order.approval_status && <><span className="text-[var(--text-4)]">Approval</span><span>{order.approval_status}</span></>}
              {order.payment_status && <><span className="text-[var(--text-4)]">Payment</span><span>{order.payment_status}</span></>}
              {order.stock_check_status && <><span className="text-[var(--text-4)]">Stock</span><span>{order.stock_check_status}</span></>}
            </div>
            {items.length > 0 && (
              <div className="rounded border border-[var(--border)]">
                <div className="border-b border-[var(--border)] px-3 py-1.5 text-xs font-medium text-[var(--text-3)]">{items.length} item{items.length === 1 ? '' : 's'}</div>
                <div className="max-h-56 overflow-y-auto">
                  {items.map((it) => (
                    <div key={it.id} className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-3 py-1.5 text-xs last:border-0">
                      <span className="min-w-0 flex-1 break-words">{it.display_product_name || it.stock_item_name}</span>
                      <span className="shrink-0 text-[var(--text-3)]">
                        {it.ordered_qty}{it.unit ? ` ${it.unit}` : ''}
                        {it.shortage_qty > 0 ? ` · short ${it.shortage_qty}` : ''}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Link className="btn-outline text-xs" to={orderHref(Number(order.id) || orderId, order.firm || firm, order.order_number, order.status)} onClick={onClose}>Approve or change it in Orders</Link>
              <Link className="btn-outline text-xs" to={shop360Href(order.firm || firm, order.retailer_ledger_name, 'Orders & Dispatch')} onClick={onClose}>Open shop</Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
