export const COMBINED = '__combined__';

/** The only company in the books (old years and test copies do not count), or '' when there are more. */
export function onlyCompany(companies) {
  const current = (companies || []).filter((c) => c?.name && !c.oldBooks && !/\btesting\b/i.test(c.name));
  return current.length === 1 ? current[0].name : '';
}

export function isCombined(firm) {
  return !firm || String(firm).trim() === COMBINED;
}

export function requireSingleFirm(firm, whatIsBeingCreated = 'this') {
  if (isCombined(firm)) {
    throw new Error(`Choose a company before creating ${whatIsBeingCreated}. "All Firms (Combined)" is a view, not a company, so a record saved against it would belong to neither.`);
  }
  return String(firm).trim();
}

export function refuseCombined(firm, whatIsBeingCreated = 'this') {
  if (isCombined(firm)) {
    return { ok: false, error: `Choose a company before creating ${whatIsBeingCreated}. "All Firms (Combined)" is a view, not a company, so a record saved against it would belong to neither.` };
  }
  return null;
}

export function inferFirmFromRetailer(retailerLedgerName, warehouses) {
  if (!retailerLedgerName || !Array.isArray(warehouses)) return null;
  const wanted = String(retailerLedgerName).trim().toLowerCase();
  const owners = warehouses.filter((wh) =>
    (wh.ledgersArr || []).some((l) => String(l.name || '').trim().toLowerCase() === wanted));
  return owners.length === 1 ? owners[0].firm : null;
}

const SELF_ATTRIBUTING_ROLES = new Set(['Salesman']);

export function resolveOrderSalesman({ user, requestedSalesman, profileFor }) {
  const requested = String(requestedSalesman || '').trim();
  if (!user || !SELF_ATTRIBUTING_ROLES.has(user.role)) {
    return { ok: true, salesman: requested || null, serverDerived: false };
  }
  const profile = typeof profileFor === 'function' ? profileFor(user.id) : null;
  const own = String(profile?.linkedLedgerGroup || profile?.salesmanName || user.name || '').trim();
  const mine = new Set([profile?.linkedLedgerGroup, profile?.salesmanName, user.name, user.username]
    .map((v) => String(v || '').trim().toLowerCase()).filter(Boolean));
  return {
    ok: true,
    salesman: own || null,
    serverDerived: true,
    ...(requested && !mine.has(requested.toLowerCase()) ? { overrode: requested } : {}),
  };
}

const COMBINED_WRITE_ALLOWED = [
  /^\/api\/auth\//,
  /^\/api\/me\/preferences$/, // a person's own screen settings, not a company record
  /^\/api\/native\//,
  /^\/api\/iam\//,
  /^\/api\/sync(\/|$)/,
  /^\/api\/sync-control\//,
  /^\/api\/ai\//,
  /^\/api\/ai-command-centre\//,
  /^\/api\/ai-order-writer\/(parse|parse-chat|log)/,
  /^\/api\/comparative$/,
  /^\/api\/price-levels\//,
  /^\/api\/geo-market\//,
  /^\/api\/geo-distribution\//,
  /^\/api\/market-intelligence\//,
  /^\/api\/retailer-prestige\//,
  /^\/api\/retailers\/(formula-recalculate|score-weights)/,
  /^\/api\/orders\/price-lookup-batch$/,
  /^\/api\/account-confirmation\/(campaigns\/preview|reminders\/run|otp\/provider-test|public-url\/test)$/,
  /^\/api\/sales-targets\/(sync-tally-ledger)$/,
  /^\/api\/chat\//,
  /preview$/,
  /recalculate$/,
];

export function combinedWriteAllowed(pathname) {
  const path = String(pathname || '').split('?')[0];
  return COMBINED_WRITE_ALLOWED.some((pattern) => pattern.test(path));
}

export function combinedWriteRefusal(pathname) {
  return {
    ok: false,
    error: 'Choose a company first. "All Firms (Combined)" is a way of looking at all your companies together, not a company of its own, so a record saved against it would belong to none of them and could never reach Tally.',
    combinedRefused: String(pathname || ''),
  };
}
