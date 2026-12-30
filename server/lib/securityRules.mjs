import { sniffType } from './imageCheck.mjs';

const NOT_SIGNED_IN = Object.freeze({ status: 401, error: 'Not authenticated' });
const NOT_PERMITTED = Object.freeze({ status: 403, error: 'Not permitted' });
const isAdmin = (user) => user?.role === 'Admin';

export function normalHost(value) {
  return String(value || '').split(',')[0].trim().toLowerCase().replace(/:\d+$/, '');
}
export function tunnelLockBlocks({ host, forwardedHost, publicHost, path }) {
  const pub = normalHost(publicHost);
  if (!pub) return false; 
  if (path === '/api/whatsapp/webhook') return false;
  const h = normalHost(host);
  const fwd = normalHost(forwardedHost);
  if (h === pub) return true;
  if (fwd && fwd !== h) return true;
  return false;
}

export function moduleWriteRefusal({ user, method, hasCapability, pageOpen = false }) {
  const m = String(method || 'GET').toUpperCase();
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return null;
  if (!user) return NOT_SIGNED_IN;
  if (isAdmin(user) || hasCapability || pageOpen) return null;
  return NOT_PERMITTED;
}

export function orderActionRefusal({ user, order, hasPerm, inScope }) {
  if (!user) return NOT_SIGNED_IN;
  if (isAdmin(user)) return null;
  if (!hasPerm) return NOT_PERMITTED;
  if (order && inScope === false) return { status: 403, error: 'Not permitted to change this order' };
  return null;
}

export const MAX_LINE_QTY = 1_000_000;
export const MAX_LINE_RATE = 10_000_000;
export function orderItemsNumberError(items) {
  for (const it of items || []) {
    const name = it?.stockItemName || '?';
    const q = Number(it?.quantity);
    const r = Number(it?.rate);
    if (it?.quantity == null || it?.quantity === '' || !Number.isFinite(q) || !(q > 0)) return `Item "${name}": quantity must be a number greater than 0`;
    if (it?.rate == null || it?.rate === '' || !Number.isFinite(r) || !(r >= 0)) return `Item "${name}": rate must be a number of 0 or more`;
    if (q > MAX_LINE_QTY) return `Item "${name}": the quantity is too large. A line can be ${MAX_LINE_QTY.toLocaleString('en-IN')} at most.`;
    if (r > MAX_LINE_RATE) return `Item "${name}": the rate is too large. It can be ₹${MAX_LINE_RATE.toLocaleString('en-IN')} at most.`;
  }
  return null;
}

/** team: the people this login looks after (a Set or list of ids), or null for everyone. */
export function taskStatusRefusal({ user, task, canCreateTasks, team = null }) {
  if (!user) return NOT_SIGNED_IN;
  if (!task) return null;
  const assignee = Number(task.assigned_to_user_id);
  if (isAdmin(user)) return null;
  if (canCreateTasks) {
    const ids = team === null ? null : new Set([...team].map(Number));
    if (ids === null || !assignee || ids.has(assignee) || assignee === Number(user.id)) return null;
    return { status: 403, error: 'This task belongs to another team.' };
  }
  if (Number.isInteger(assignee) && assignee > 0 && assignee === Number(user.id)) return null;
  return { status: 403, error: 'Only the person this task is assigned to can change it' };
}

export const BOOKS_LOADING_REFUSAL = Object.freeze({ status: 503, code: 'BOOKS_LOADING', error: 'The books are still loading. Try again in a minute.' });
export const SCOPE_CHECK_FAILED = Object.freeze({ status: 500, error: 'Could not check just now whether this is yours, so nothing was changed. Try again in a minute.' });
export function refusalWithScope(rule, check, onError = null) {
  const first = rule(true);
  if (first) return first;
  if (!rule(false)) return null; 
  let inScope;
  try { inScope = !!check(); } catch (e) {
    if (e?.code === 'BOOKS_LOADING') return BOOKS_LOADING_REFUSAL;
    onError?.(e);
    return SCOPE_CHECK_FAILED;
  }
  return rule(inScope);
}

export function retailerWriteRefusal({ user, decoded, firmOpen, inScope, needScope }) {
  if (!user) return NOT_SIGNED_IN;
  if (!decoded || !decoded.firm) return { status: 400, error: 'bad retailer id' };
  if (isAdmin(user)) return null;
  if (!firmOpen) return { status: 403, error: 'Firm access denied' };
  if (needScope && inScope === false) return { status: 403, error: 'Not permitted to change this retailer' };
  return null;
}

const PROMISE_FAIL_ONLY_KEYS = new Set(['promise_status', 'failure_reason', 'firm', 'author', 'approved_by']);
export function promiseStatusRefusal({ user, promise, patch, canManageCredit, inScope }) {
  if (!user) return NOT_SIGNED_IN;
  if (isAdmin(user) || canManageCredit) return null;
  if (!promise) return null; 
  const p = patch && typeof patch === 'object' ? patch : {};
  const failOnly = p.promise_status === 'Failed' && Object.keys(p).every((k) => PROMISE_FAIL_ONLY_KEYS.has(k));
  if (!failOnly) return { status: 403, error: 'Approving or closing a promise needs the credit control permission' };
  if (inScope === false) return { status: 403, error: 'Not permitted to change this promise' };
  return null;
}
export function promiseStatusPatch(user, body) {
  const patch = { ...(body && typeof body === 'object' ? body : {}) };
  delete patch.approved_by;
  delete patch.author;
  patch.author = user?.name || null;
  if (patch.approval_status != null) patch.approved_by = user?.name || null;
  return patch;
}

export function syncTallyTarget(user, body) {
  if (!isAdmin(user)) return { ip: undefined, port: undefined };
  return { ip: body?.ip, port: body?.port };
}

export const CHAT_IMAGE_TYPES = Object.freeze({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' });
export function chatImageType(headBytes) {
  if (!headBytes || !headBytes.length) return null;
  const mime = sniffType(headBytes);
  const ext = CHAT_IMAGE_TYPES[mime];
  return ext ? { mime, ext } : null;
}
export function chatServeHeaders(headBytes, name) {
  const t = chatImageType(headBytes);
  const safeName = encodeURIComponent(String(name || (t ? 'photo' : 'file')));
  return t
    ? { 'Content-Type': t.mime, 'Content-Disposition': `inline; filename="${safeName}"`, 'X-Content-Type-Options': 'nosniff' }
    : { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${safeName}"`, 'X-Content-Type-Options': 'nosniff' };
}
