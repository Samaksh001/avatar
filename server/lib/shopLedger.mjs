const STAFF_GROUP = /\b(staff|employees?|salary|salaries|wages)\b/i;
const STAFF_NAME = /\b(staff|salary|salaries|wages)\b/i;
const GOODS_ACCOUNT = /\bgoods\b/i; 
const CARRIER = /\b(transport|transporters?|roadlines?|carriers?|logistics|cargo)\b/i;
const CARRIER_PLACE = /\btransport\s+nagar\b/i; 
const SHOP_CODE = /^\s*\d{4,6}/; 
const CARE_OF = /\bc\s*[/\\]\s*o\b/i; 

export function isStaffAccount(ledger) {
  const name = String(ledger?.name || '');
  if (CARE_OF.test(name)) return false;
  if (STAFF_NAME.test(name)) return true;
  if (!STAFF_GROUP.test(String(ledger?.ledgerGroupPath || ledger?.group || ''))) return false;
  return !SHOP_CODE.test(name) || GOODS_ACCOUNT.test(name);
}
export function isCarrierAccount(ledger) {
  const name = String(ledger?.name || '');
  return CARRIER.test(name) && !CARRIER_PLACE.test(name) && !SHOP_CODE.test(name);
}
export function isShopAccount(ledger) {
  return !!ledger?.isCustomer && !isStaffAccount(ledger) && !isCarrierAccount(ledger);
}

const PROJECT_NAME = /\bproject\b/i;
export function isProjectAccount(ledger) {
  return PROJECT_NAME.test(String(ledger?.name || ''));
}
