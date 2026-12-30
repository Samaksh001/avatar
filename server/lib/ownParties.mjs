import { interCompanyTest } from './priceBook/firms.mjs';
import { isOwnFirmName } from './ownFirm.mjs';
import { ledgerKind } from './ledgerKinds.mjs';

export function ownFirmTest() {
  try { return interCompanyTest(); } catch { return isOwnFirmName; }
}

const hasGroupList = (wh) => !!wh?.ledgerHier?.parent?.size;

export function isShopLedger(wh, led) {
  if (!led) return false;
  const k = ledgerKind(wh, led);
  return k === 'debtor' || ((k === 'orphan' || (k === '' && !hasGroupList(wh))) && !!led.isCustomer);
}
export function isSupplierLedger(wh, led) {
  if (!led) return false;
  const k = ledgerKind(wh, led);
  return k === 'creditor' || ((k === '' || k === 'orphan') && !!led.isSupplier);
}
