import { orderManagementRepo } from '../repositories/orderManagementRepo';
import { systemRepo } from '../repositories/systemRepo';
import { inr } from '../../utils/format';
import { useAuth } from '../../app/useAuth';

export interface TallyExportOutcome { ok: boolean; message: string; voucher?: string; approved?: boolean }

const OFFICE_OFF = /not reachable|not running|could not be (started|located)|did not become ready|has not answered|did not answer|no answer|office PC|^50[234]$/i;
/** Tally cannot be reached now: put the approved order in the send line, which keeps trying. */
async function queueForTally(orderId: number, firm: string): Promise<TallyExportOutcome> {
  const q: any = await orderManagementRepo.tallySend(orderId, firm).catch((e) => ({ ok: false, error: String(e?.message || e) }));
  return q?.ok
    ? { ok: true, approved: true, message: 'approved. The office PC or Tally is off, so it waits in the line and goes into Tally by itself when the PC is back.' }
    : { ok: false, approved: true, message: `approved, but it is not in Tally: ${q?.error || 'the office PC is off'}. Open the order later and press "Send to Tally".` };
}

export async function approveAndPushToTally({
  orderId, firm, retailerName, itemCount, totalAmount, onStatus, confirmPush = (summary: string) => window.confirm(summary),
}: {
  orderId: number;
  firm: string;
  retailerName: string;
  itemCount: number;
  totalAmount: number;
  onStatus: (message: string) => void;
  confirmPush?: (summary: string) => boolean;
}): Promise<TallyExportOutcome> {
  onStatus('Approving order…');
  const ap: any = await orderManagementRepo.approve(orderId, firm, 'Auto-approved for direct Tally export', { sendToTally: false });
  if (ap && ap.ok === false) return { ok: false, approved: false, message: ap.error || 'Approval failed' };
  try { return await pushApproved(); } catch (e: any) {
    const text = String(e?.message || e);
    if (OFFICE_OFF.test(text)) return queueForTally(orderId, firm);
    return { ok: false, approved: true, message: `approved, but it did not reach Tally: ${text}. Open the order and press "Send to Tally".` };
  }

  async function pushApproved(): Promise<TallyExportOutcome> {

  if (useAuth.getState().isCloud) {
    return { ok: true, approved: true, message: 'approved and on its way to Tally. The order shows the Tally voucher once the office PC has written it.' };
  }

  onStatus('Checking the Tally Sync bridge…');
  try { await systemRepo.startBridge(); } catch {  }

  onStatus('Validating with Tally bridge (dry-run)…');
  const dry: any = await orderManagementRepo.tallyDryRun(orderId, firm);
  if (dry?.ok === false || dry?.valid === false || (Array.isArray(dry?.errors) && dry.errors.length)) {
    const why = [dry?.error, ...(dry?.errors || []).map((x: any) => (typeof x === 'string' ? x : x?.message || ''))].filter(Boolean).join('; ') || 'validation error';
    if (OFFICE_OFF.test(why)) return queueForTally(orderId, firm);
    return { ok: false, approved: true, message: `approved, but Tally would not take it: ${why}. Fix it and press "Send to Tally" in the order.` };
  }

  const summary = `Party: ${retailerName}\nVoucher: ${dry?.resolvedVoucherType || 'Sales Order'} ${dry?.resolvedVoucherNumber || ''}\nItems: ${itemCount} · Total: ${inr(totalAmount)}\n\nPush this OPTIONAL Sales Order into Tally now?`;
  if (!confirmPush(summary)) return { ok: true, approved: true, message: 'approved, not sent to Tally. Open the order and press "Send to Tally" when you want it there.' };

  onStatus('Pushing to Tally…');
  const push: any = await orderManagementRepo.tallyPush(orderId, firm);
  const voucher = push?.tallyVoucherNumber || push?.voucherNumber || push?.result?.voucherNumber || dry?.resolvedVoucherNumber || '';
  if (push?.ok === false || push?.recorded === 'Failed') {
    if (OFFICE_OFF.test(String(push?.error || ''))) return queueForTally(orderId, firm);
    return { ok: false, approved: true, message: `approved, but Tally refused it: ${push?.error || 'see the order'}.` };
  }
  return { ok: true, approved: true, message: `approved and in Tally${voucher ? ` as ${voucher}` : ''}.`, voucher };
  }
}
