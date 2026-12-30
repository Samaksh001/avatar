const SALESMAN_SCOPED_READS = new Set([
  '/api/credit-control/outstanding-risk', '/api/credit-control/payment-holds', '/api/credit-control/promises',
  '/api/dispatch/orders', '/api/dispatch/bills', '/api/shortages', '/api/sales-targets', '/api/orders', '/api/schemes/retailer-items',
  '/api/tasks', '/api/advertisement/requests',
  '/api/retailers', '/api/geo-distribution/my-area',
]);

export function isSalesmanScopedRead(pathname) {
  return SALESMAN_SCOPED_READS.has(pathname) || /^\/api\/schemes\/\d+\/(progress|items)$/.test(pathname);
}
