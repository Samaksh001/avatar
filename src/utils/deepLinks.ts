
export function productHref(name: string, firm: string): string {
  return `/product-intelligence?tab=products&list=master&item=${encodeURIComponent(name)}&itemFirm=${encodeURIComponent(firm)}`;
}

export function orderHref(id: number, firm: string, number: string, status?: string | null): string {
  const p = new URLSearchParams({ order: String(id), orderFirm: firm, q: number });
  if (status && ['Cancelled', 'Rejected'].includes(status)) p.set('bucket', 'cancelled');
  return `/order-management?${p.toString()}`;
}
