
export const READY_HOLD = ['High outstanding', 'Overdue bills', 'Over credit limit', 'Cheque bounced', 'Promise not kept'];
export const READY_CANCEL = ['Duplicate order', 'Shop cancelled', 'Wrong shop', 'Rates not agreed', 'Not in stock', 'Made by mistake'];

const plain = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').replace(/\.$/, '').toLowerCase();
export const readyReason = (text, list) => list.find((r) => plain(r) === plain(text)) || '';

/** What the office wrote for the shop, or one of the ready-made reasons. A reason typed for the office is never passed on. */
export const shopCancelReason = (order) => String(order?.shop_message || '').trim().slice(0, 300) || readyReason(order?.rejection_reason, READY_CANCEL);

export const shopHoldReason = ({ told, reason } = {}) => String(told || '').trim().slice(0, 300) || readyReason(reason, READY_HOLD) || 'Payment due';

export const shopWroteIt = (createdBy) => /^(Retailer app|WhatsApp retailer):/i.test(String(createdBy || '').trim());
export const shopProblem = (complaint, createdBy) => (Number(complaint?.shop_reads_problem) || shopWroteIt(createdBy) ? String(complaint?.issue_text || '').replace(/^Warranty claim:\s*/, '') : '');
export const shopClosingNote = (complaint) => String(complaint?.shop_message || '').trim().slice(0, 600);

export const shopBoardNote = (r) => (/^Shop app:/i.test(String(r?.requested_by_name || '').trim()) ? String(r?.reason || '') : '');
export const shopBoardAnswer = (r) => String(r?.shop_message || '').trim().slice(0, 600);
