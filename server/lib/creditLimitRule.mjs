export function isOverCreditLimit(outstanding, creditLimit) {
  if (creditLimit == null || creditLimit === '') return false;
  const limit = Number(creditLimit);
  if (!Number.isFinite(limit)) return false;
  return (Number(outstanding) || 0) > limit;
}
