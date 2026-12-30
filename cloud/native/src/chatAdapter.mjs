import * as Chat from '../../../server/lib/chat.mjs';
import * as Iam from '../../../server/lib/iamDirectory.mjs';

const READ_PATHS = new Set(['/api/chat/conversations', '/api/chat/unread', '/api/chat/payments', '/api/chat/people']);
export function isChatReadPath(pathname) {
  return READ_PATHS.has(pathname) || /^\/api\/chat\/conversations\/\d+\/messages$/.test(pathname);
}
const WRITE_PATHS = new Set(['/api/chat/direct', '/api/chat/groups', '/api/chat/conversations']);
export function isChatWritePath(pathname) {
  return WRITE_PATHS.has(pathname)
    || /^\/api\/chat\/groups\/\d+\/(?:members|leave|delete)$/.test(pathname)
    || /^\/api\/chat\/conversations\/\d+\/(?:messages|payment)$/.test(pathname)
    || /^\/api\/chat\/payments\/\d+\/status$/.test(pathname);
}

function id(value, label) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw new Error(`Invalid ${label}`);
  return n;
}

export function queryChatRead({ pathname, query, user }) {
  if (pathname === '/api/chat/conversations') return Chat.listConversations({ user });
  if (pathname === '/api/chat/unread') return Chat.unreadCount({ user });
  if (pathname === '/api/chat/payments') return Chat.paymentInbox({ user, status: query.status, firm: query.firm });
  if (pathname === '/api/chat/people') {
    return { rows: Iam.listUsers().filter((u) => u.active && u.id !== user?.id).map((u) => ({ id: u.id, name: u.name, role: u.role })) };
  }
  const messages = pathname.match(/^\/api\/chat\/conversations\/(\d+)\/messages$/);
  if (messages) return Chat.listMessages({ user, conversationId: id(messages[1], 'conversation id'), limit: query.limit, beforeId: query.beforeId });
  return undefined;
}

export function queryChatWrite({ pathname, body, user }) {
  if (pathname === '/api/chat/direct') return Chat.openDirect({ user, otherUserId: body?.userId });
  if (pathname === '/api/chat/groups') return Chat.createGroup({ user, title: body?.title, memberIds: body?.memberIds });
  const members = pathname.match(/^\/api\/chat\/groups\/(\d+)\/members$/);
  if (members) return Chat.addToGroup({ user, conversationId: id(members[1], 'conversation id'), userIds: body?.userIds });
  const leave = pathname.match(/^\/api\/chat\/groups\/(\d+)\/leave$/);
  if (leave) return Chat.leaveGroup({ user, conversationId: id(leave[1], 'conversation id') });
  const del = pathname.match(/^\/api\/chat\/groups\/(\d+)\/delete$/);
  if (del) return Chat.deleteGroup({ user, conversationId: id(del[1], 'conversation id') });
  const message = pathname.match(/^\/api\/chat\/conversations\/(\d+)\/messages$/);
  if (message) return Chat.sendMessage({ user, conversationId: id(message[1], 'conversation id'), body: body?.body, replyToId: body?.replyToId, attachment: body?.attachment || null });
  const payment = pathname.match(/^\/api\/chat\/conversations\/(\d+)\/payment$/);
  if (payment) {
    return Chat.reportPayment({
      user, conversationId: id(payment[1], 'conversation id'), body: body?.body, firm: body?.firm,
      retailer: body?.retailer, amount: body?.amount, mode: body?.mode, reference: body?.reference,
      collectedOn: body?.collectedOn, attachment: body?.attachment || null,
    });
  }
  const status = pathname.match(/^\/api\/chat\/payments\/(\d+)\/status$/);
  if (status) return Chat.settlePayment({ user, messageId: id(status[1], 'message id'), status: body?.status, note: body?.note });
  return undefined;
}

export function getChatAttachment({ user, messageId }) {
  return Chat.attachmentFor({ user, messageId: id(messageId, 'message id') });
}
