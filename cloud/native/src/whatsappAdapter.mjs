import * as WA from '../../../server/lib/whatsappConnectCore.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';

const READ_PATHS = new Set([
  '/api/whatsapp/inbox', '/api/whatsapp/unknown', '/api/whatsapp/handovers', '/api/whatsapp/intents',
  '/api/whatsapp/templates', '/api/whatsapp/send-log', '/api/whatsapp/settings', '/api/whatsapp/phone-index-audit',
  '/api/whatsapp/reminders',
  '/api/whatsapp/drafts',
]);
const CONVERSATION_DETAIL_RE = /^\/api\/whatsapp\/conversations\/(\d+)$/;
const STATEMENT_PREVIEW_RE = /^\/api\/whatsapp\/conversations\/(\d+)\/statement-preview$/;
const REMINDER_PREVIEW_RE = /^\/api\/whatsapp\/conversations\/(\d+)\/reminder-preview$/;
export const isWhatsAppReadPath = (pathname) => READ_PATHS.has(pathname)
  || /^\/api\/whatsapp\/messages\/\d+\/trace$/.test(pathname)
  || CONVERSATION_DETAIL_RE.test(pathname) || STATEMENT_PREVIEW_RE.test(pathname) || REMINDER_PREVIEW_RE.test(pathname);

const WRITE_EXACT = new Set(['/api/whatsapp/templates', '/api/whatsapp/settings', '/api/whatsapp/rebuild-index']);
const WRITE_PATTERNS = [
  /^\/api\/whatsapp\/conversations\/\d+\/assign$/, /^\/api\/whatsapp\/conversations\/\d+\/mode$/, /^\/api\/whatsapp\/conversations\/\d+\/resolve$/,
  /^\/api\/whatsapp\/conversations\/\d+\/link$/, /^\/api\/whatsapp\/conversations\/\d+\/block$/,
  /^\/api\/whatsapp\/handovers\/\d+\/resolve$/, /^\/api\/whatsapp\/intents\/\d+\/review$/, /^\/api\/whatsapp\/templates\/\d+\/delete$/,
];
export const isWhatsAppWritePath = (pathname) => WRITE_EXACT.has(pathname) || WRITE_PATTERNS.some((re) => re.test(pathname));

export function queryWhatsAppRead({ database, url, actor }) {
  if (!isWhatsAppReadPath(url.pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if (url.pathname === '/api/whatsapp/settings' && !actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    if (url.pathname === '/api/whatsapp/reminders' && !actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted');
    const statementPreview = STATEMENT_PREVIEW_RE.exec(url.pathname);
    if (statementPreview) {
      if (!actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted');
      return WA.previewStatementCore({ conversationId: Number(statementPreview[1]), from: url.searchParams.get('from'), to: url.searchParams.get('to') });
    }
    const reminderPreview = REMINDER_PREVIEW_RE.exec(url.pathname);
    if (reminderPreview) {
      if (!actorHasCapability(actor, 'manageCreditControl')) throw new Error('Not permitted');
      return WA.previewPaymentReminderCore({ conversationId: Number(reminderPreview[1]) });
    }
    const conversationDetail = CONVERSATION_DETAIL_RE.exec(url.pathname);
    if (conversationDetail) return WA.getConversationDetail(Number(conversationDetail[1]));
    if (url.pathname === '/api/whatsapp/reminders') return WA.listPaymentReminders({ limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined });
    if (url.pathname === '/api/whatsapp/drafts') return WA.listOrderDrafts({ status: url.searchParams.get('status'), search: url.searchParams.get('search'), limit: url.searchParams.get('limit'), offset: url.searchParams.get('offset') });
    if (url.pathname === '/api/whatsapp/inbox') return WA.listInbox({ filter: url.searchParams.get('filter'), search: url.searchParams.get('search') });
    if (url.pathname === '/api/whatsapp/unknown') return WA.listUnknownNumbers();
    const ownFirm = url.searchParams.get('firm') || null;
    const withFirm = (result) => ({ ...result, rows: (result?.rows || []).map((row) => ({ ...row, firm: ownFirm })) });
    if (url.pathname === '/api/whatsapp/handovers') return withFirm(WA.listHandovers({ status: url.searchParams.get('status') }));
    if (url.pathname === '/api/whatsapp/intents') return withFirm(WA.listIntents({ lowOnly: url.searchParams.get('lowOnly') === '1' || url.searchParams.get('lowOnly') === 'true' }));
    if (url.pathname === '/api/whatsapp/templates') return WA.listTemplates();
    if (url.pathname === '/api/whatsapp/send-log') return WA.listSendLog({ limit: url.searchParams.get('limit') ? Number(url.searchParams.get('limit')) : undefined });
    if (url.pathname === '/api/whatsapp/settings') return { ok: true, settings: WA.getSettings() };
    if (url.pathname === '/api/whatsapp/phone-index-audit') return WA.getPhoneIndexAudit();
    const trace = url.pathname.match(/^\/api\/whatsapp\/messages\/(\d+)\/trace$/);
    return WA.getMessageTrace(Number(trace[1]));
  });
}

const MANAGE_USERS_ONLY = new Set(['/api/whatsapp/templates', '/api/whatsapp/settings']);
export function queryWhatsAppWrite({ database, pathname, body, actor, warehouse }) {
  if (!isWhatsAppWritePath(pathname)) return undefined;
  return withScopedMetaDb(database, () => {
    if ((MANAGE_USERS_ONLY.has(pathname) || /^\/api\/whatsapp\/templates\/\d+\/delete$/.test(pathname)) && !actorHasCapability(actor, 'manageUsers')) throw new Error('Not permitted');
    const author = actor?.name || actor?.email || 'cloud-user';
    if (pathname === '/api/whatsapp/templates') return WA.addTemplate({ ...body, author });
    if (pathname === '/api/whatsapp/settings') return WA.saveSettingsCore(body, author);
    if (pathname === '/api/whatsapp/rebuild-index') return withScopedWarehouse(warehouse, () => WA.rebuildPhoneIndexCore({ author }));
    const assign = pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/assign$/); if (assign) return WA.assignConversation({ conversationId: Number(assign[1]), staff: body.staff, author });
    const mode = pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/mode$/); if (mode) return WA.setMode({ conversationId: Number(mode[1]), mode: body.mode, author });
    const resolve = pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/resolve$/); if (resolve) return WA.resolveConversation({ conversationId: Number(resolve[1]), author });
    const link = pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/link$/); if (link) return WA.linkRetailer({ conversationId: Number(link[1]), retailerLedgerId: body.retailerLedgerId, firm: body.firm, retailerLedgerName: body.retailerLedgerName, author });
    const block = pathname.match(/^\/api\/whatsapp\/conversations\/(\d+)\/block$/); if (block) return WA.blockContact({ conversationId: Number(block[1]), author });
    const handoverResolve = pathname.match(/^\/api\/whatsapp\/handovers\/(\d+)\/resolve$/); if (handoverResolve) return WA.resolveHandover({ id: Number(handoverResolve[1]), author });
    const intentReview = pathname.match(/^\/api\/whatsapp\/intents\/(\d+)\/review$/); if (intentReview) return WA.reviewIntent({ id: Number(intentReview[1]), author });
    const templateDelete = pathname.match(/^\/api\/whatsapp\/templates\/(\d+)\/delete$/); return WA.deleteTemplate({ id: Number(templateDelete[1]) });
  });
}
