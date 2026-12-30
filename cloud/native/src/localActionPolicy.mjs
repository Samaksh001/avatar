import { safeSegment } from '../../shared/bridgeProtocol.mjs';

const encoder = new TextEncoder();
const ACTION_TYPES = Object.freeze({
  TALLY_SYNC: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 4 * 1024 }),
  TALLY_SALES_ORDER_DRY_RUN: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 64 * 1024 }),
  TALLY_SALES_ORDER_PUSH: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 64 * 1024, gate: 'tally-gate-3' }),
  TALLY_READBACK: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 4 * 1024 }),
  OLLAMA_REQUEST: Object.freeze({ roles: ['owner', 'admin', 'member'], maxPayloadBytes: 16 * 1024 }),
  LOCAL_EXPORT: Object.freeze({ roles: ['owner', 'admin', 'member'], maxPayloadBytes: 16 * 1024 }),
  SYNC_STATUS_READ: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 2 * 1024 }),
  SYNC_SETTINGS_WRITE: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 2 * 1024 }),
  TALLY_TEST: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 1 * 1024 }),
  SYNC_CONTROL_WRITE: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 1 * 1024 }),
  WHATSAPP_SEND: Object.freeze({ roles: ['owner', 'admin', 'member'], maxPayloadBytes: 8 * 1024 }),
  WHATSAPP_ADMIN: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 8 * 1024 }),
  LOCAL_UPLOAD: Object.freeze({ roles: ['owner', 'admin', 'member'], maxPayloadBytes: 1.9 * 1024 * 1024 }),
  ACCOUNT_CONFIRMATION_ADMIN: Object.freeze({ roles: ['owner', 'admin'], maxPayloadBytes: 2 * 1024 }),
});
const TERMINAL = new Set(['succeeded', 'failed', 'uncertain', 'cancelled', 'expired']);
const COMPLETION = new Set(['succeeded', 'failed', 'uncertain']);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,191}$/;
const MAX_EXPIRY_SECONDS = 24 * 60 * 60;
const MIN_EXPIRY_SECONDS = 60;
const DEFAULT_EXPIRY_SECONDS = 60 * 60;

export const LOCAL_ACTION_TYPES = Object.freeze(Object.keys(ACTION_TYPES));
export const LOCAL_ACTION_TERMINAL_STATUSES = TERMINAL;
export const LOCAL_ACTION_COMPLETION_STATUSES = COMPLETION;
export const LOCAL_ACTION_LEASE_SECONDS = 10 * 60;
export const LOCAL_ACTION_IDLE_POLL_SECONDS = 60;

function fail(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

function jsonValue(value, { depth = 0, maximumDepth = 6, maxStringLength = 8_000 } = {}) {
  if (depth > maximumDepth) fail('Action payload is nested too deeply');
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    if (value.length > maxStringLength) fail('Action payload string is too long', 413);
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail('Action payload contains an invalid number');
    return value;
  }
  if (Array.isArray(value)) {
    if (value.length > 100) fail('Action payload array is too large', 413);
    return value.map((item) => jsonValue(item, { depth: depth + 1, maximumDepth, maxStringLength }));
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length > 100) fail('Action payload object is too large', 413);
    return Object.fromEntries(keys.sort().map((key) => {
      if (!/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(key)) fail('Action payload contains an invalid field name');
      return [key, jsonValue(value[key], { depth: depth + 1, maximumDepth, maxStringLength })];
    }));
  }
  fail('Action payload contains an unsupported value');
}

function objectPayload(value, type, { maxStringLength } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(`${type} payload must be an object`);
  return jsonValue(value, { maxStringLength });
}

function exactKeys(value, allowed, type) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${type} payload contains an unsupported field`);
}

function orderId(value, type) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result <= 0) fail(`${type} requires a positive stored orderId`);
  return result;
}

function nonEmptyText(value, label, maximum) {
  const result = String(value || '').trim();
  if (!result || result.length > maximum) fail(`Invalid ${label}`);
  return result;
}

function positiveInt(value, label) {
  const result = Number(value);
  if (!Number.isSafeInteger(result) || result <= 0) fail(`Invalid ${label}`);
  return result;
}

function signedInt(value, label) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) fail(`Invalid ${label}`);
  return result;
}
function nonNegativeInt(value, label) {
  const result = signedInt(value, label);
  if (result < 0) fail(`Invalid ${label}`);
  return result;
}
function whatsappSendPayload(payload, type) {
  exactKeys(payload, ['op', 'conversationId', 'text', 'from', 'to', 'templateName', 'language', 'components', 'force', 'phone', 'author', 'company', 'link', 'statementNumber', 'closingBalancePaise', 'daysSinceSent'], type);
  return {
    op: payload.op,
    ...(payload.conversationId === undefined ? {} : { conversationId: positiveInt(payload.conversationId, 'conversationId') }),
    ...(payload.text === undefined ? {} : { text: nonEmptyText(payload.text, 'message text', 4000) }),
    ...(payload.from === undefined ? {} : { from: nonEmptyText(payload.from, 'from date', 20) }),
    ...(payload.to === undefined ? {} : { to: nonEmptyText(payload.to, 'to date', 20) }),
    ...(payload.templateName === undefined ? {} : { templateName: nonEmptyText(payload.templateName, 'template name', 160) }),
    ...(payload.language === undefined ? {} : { language: nonEmptyText(payload.language, 'template language', 20) }),
    ...(payload.components === undefined ? {} : { components: payload.components }),
    ...(payload.force === undefined ? {} : { force: !!payload.force }),
    ...(payload.phone === undefined ? {} : { phone: nonEmptyText(payload.phone, 'phone', 20) }),
    ...(payload.author === undefined ? {} : { author: nonEmptyText(payload.author, 'author', 160) }),
    ...(payload.company === undefined ? {} : { company: nonEmptyText(payload.company, 'company', 240) }),
    ...(payload.link === undefined ? {} : { link: nonEmptyText(payload.link, 'invitation link', 500) }),
    ...(payload.statementNumber === undefined ? {} : { statementNumber: nonEmptyText(payload.statementNumber, 'statement number', 80) }),
    ...(payload.closingBalancePaise === undefined ? {} : { closingBalancePaise: signedInt(payload.closingBalancePaise, 'closing balance') }),
    ...(payload.daysSinceSent === undefined ? {} : { daysSinceSent: nonNegativeInt(payload.daysSinceSent, 'days since sent') }),
  };
}

function optionalText(value, label, maximum) {
  if (value === null || value === undefined) return null;
  return nonEmptyText(value, label, maximum);
}
function optionalNumber(value, label) {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid ${label}`);
  return parsed;
}
function tallyOrderSnapshot(value, type) {
  const order = objectPayload(value, `${type} order`);
  exactKeys(order, ['id', 'order_number', 'firm', 'tally_company_name', 'source_order_id', 'order_date', 'retailer_ledger_name', 'salesman', 'status', 'tally_export_status', 'created_by', 'approved_by'], `${type} order`);
  return {
    id: orderId(order.id, type),
    order_number: optionalText(order.order_number, 'order number', 80),
    firm: optionalText(order.firm, 'firm', 240),
    tally_company_name: nonEmptyText(order.tally_company_name, 'Tally company name', 240),
    source_order_id: nonEmptyText(order.source_order_id, 'source order id', 240),
    order_date: optionalText(order.order_date, 'order date', 20),
    retailer_ledger_name: optionalText(order.retailer_ledger_name, 'party ledger name', 240),
    salesman: optionalText(order.salesman, 'salesman', 240),
    status: optionalText(order.status, 'order status', 60),
    tally_export_status: optionalText(order.tally_export_status, 'export status', 60),
    created_by: optionalText(order.created_by, 'created by', 160),
    approved_by: optionalText(order.approved_by, 'approved by', 160),
  };
}
function tallyOrderItems(value, type) {
  if (!Array.isArray(value) || value.length === 0) throw new Error(`${type} requires at least one order line`);
  if (value.length > 200) throw new Error(`${type} carries at most 200 order lines`);
  return value.map((raw) => {
    const item = objectPayload(raw, `${type} line`);
    exactKeys(item, ['id', 'stock_item_name', 'display_product_name', 'ordered_qty', 'approved_qty', 'unit', 'rate', 'amount'], `${type} line`);
    return {
      id: positiveInt(item.id, 'order line id'),
      stock_item_name: nonEmptyText(item.stock_item_name, 'stock item name', 240),
      display_product_name: optionalText(item.display_product_name, 'product name', 240),
      ordered_qty: optionalNumber(item.ordered_qty, 'ordered quantity'),
      approved_qty: optionalNumber(item.approved_qty, 'approved quantity'),
      unit: optionalText(item.unit, 'unit', 40),
      rate: optionalNumber(item.rate, 'rate'),
      amount: optionalNumber(item.amount, 'amount'),
    };
  });
}

function validatePayload(type, raw) {
  const payload = objectPayload(raw || {}, type, type === 'LOCAL_UPLOAD' ? { maxStringLength: ACTION_TYPES.LOCAL_UPLOAD.maxPayloadBytes } : {});
  switch (type) {
    case 'TALLY_SYNC':
      exactKeys(payload, ['companyName', 'reason', 'mode', 'fromDate', 'toDate', 'batchSize', 'ip', 'port', 'confirmFullReplacement'], type);
      return {
        companyName: nonEmptyText(payload.companyName, 'Tally company name', 240),
        ...(payload.reason === undefined ? {} : { reason: nonEmptyText(payload.reason, 'sync reason', 240) }),
        ...(payload.mode === undefined ? {} : { mode: nonEmptyText(payload.mode, 'sync mode', 40) }),
        ...(payload.fromDate === undefined ? {} : { fromDate: nonEmptyText(payload.fromDate, 'sync fromDate', 20) }),
        ...(payload.toDate === undefined ? {} : { toDate: nonEmptyText(payload.toDate, 'sync toDate', 20) }),
        ...(payload.batchSize === undefined ? {} : { batchSize: Number(payload.batchSize) }),
        ...(payload.ip === undefined ? {} : { ip: nonEmptyText(payload.ip, 'Tally ip', 100) }),
        ...(payload.port === undefined ? {} : { port: Number(payload.port) }),
        ...(payload.confirmFullReplacement === undefined ? {} : { confirmFullReplacement: !!payload.confirmFullReplacement }),
      };
    case 'SYNC_CONTROL_WRITE': {
      const ops = ['stop', 'hand-over', 'discard'];
      exactKeys(payload, ['op', 'companyName', 'candidateId', 'confirm'], type);
      if (!ops.includes(String(payload.op))) fail(`${type} requires a supported op (${ops.join(', ')})`);
      if (payload.op !== 'stop' && payload.confirm !== true) fail(`${type} ${payload.op} requires explicit confirmation`);
      return {
        op: payload.op,
        ...(payload.companyName === undefined ? {} : { companyName: nonEmptyText(payload.companyName, 'Tally company name', 240) }),
        ...(payload.candidateId === undefined ? {} : { candidateId: nonEmptyText(payload.candidateId, 'candidate id', 80) }),
        ...(payload.confirm === undefined ? {} : { confirm: payload.confirm === true }),
      };
    }
    case 'SYNC_STATUS_READ': {
      const ops = ['status', 'auto-sync', 'companies', 'active', 'job', 'latest', 'runs', 'mirror-totals', 'candidates', 'tally-export-capabilities', 'tally-export-logs', 'tally-readiness'];
      exactKeys(payload, ['op', 'jobId', 'company', 'limit'], type);
      if (!ops.includes(String(payload.op))) fail(`${type} requires a supported op (${ops.join(', ')})`);
      return {
        op: payload.op,
        ...(payload.jobId === undefined ? {} : { jobId: nonEmptyText(payload.jobId, 'sync jobId', 160) }),
        ...(payload.company === undefined ? {} : { company: nonEmptyText(payload.company, 'company', 240) }),
        ...(payload.limit === undefined ? {} : { limit: Number(payload.limit) }),
      };
    }
    case 'SYNC_SETTINGS_WRITE':
      exactKeys(payload, ['enabled', 'frequency', 'companyName'], type);
      return {
        ...(payload.enabled === undefined ? {} : { enabled: !!payload.enabled }),
        ...(payload.frequency === undefined ? {} : { frequency: nonEmptyText(payload.frequency, 'sync frequency', 40) }),
        ...(payload.companyName === undefined ? {} : { companyName: nonEmptyText(payload.companyName, 'Tally company name', 240) }),
      };
    case 'TALLY_TEST':
      exactKeys(payload, ['ip', 'port'], type);
      return {
        ...(payload.ip === undefined ? {} : { ip: nonEmptyText(payload.ip, 'Tally ip', 100) }),
        ...(payload.port === undefined ? {} : { port: Number(payload.port) }),
      };
    case 'TALLY_SALES_ORDER_DRY_RUN':
      exactKeys(payload, ['orderId', 'order', 'items'], type);
      return {
        orderId: orderId(payload.orderId, type),
        ...(payload.order === undefined ? {} : { order: tallyOrderSnapshot(payload.order, type) }),
        ...(payload.items === undefined ? {} : { items: tallyOrderItems(payload.items, type) }),
      };
    case 'TALLY_SALES_ORDER_PUSH':
      exactKeys(payload, ['orderId', 'order', 'items', 'forceReExport', 'forceReason'], type);
      return {
        orderId: orderId(payload.orderId, type),
        ...(payload.order === undefined ? {} : { order: tallyOrderSnapshot(payload.order, type) }),
        ...(payload.items === undefined ? {} : { items: tallyOrderItems(payload.items, type) }),
        ...(payload.forceReExport === undefined ? {} : { forceReExport: !!payload.forceReExport }),
        ...(payload.forceReason === undefined ? {} : { forceReason: nonEmptyText(payload.forceReason, 'force re-export reason', 500) }),
      };
    case 'TALLY_READBACK':
      exactKeys(payload, ['orderId', 'voucherNumber', 'sourceOrderId'], type);
      if (payload.orderId === undefined && payload.voucherNumber === undefined) fail(`${type} requires orderId or voucherNumber`);
      return {
        ...(payload.orderId === undefined ? {} : { orderId: orderId(payload.orderId, type) }),
        ...(payload.voucherNumber === undefined ? {} : { voucherNumber: nonEmptyText(payload.voucherNumber, 'voucher number', 160) }),
        ...(payload.sourceOrderId === undefined ? {} : { sourceOrderId: nonEmptyText(payload.sourceOrderId, 'source order id', 240) }),
      };
    case 'OLLAMA_REQUEST':
      exactKeys(payload, ['requestId', 'prompt'], type);
      return {
        requestId: nonEmptyText(payload.requestId, 'Ollama request id', 160),
        prompt: nonEmptyText(payload.prompt, 'Ollama prompt', 8_000),
      };
    case 'LOCAL_EXPORT':
      exactKeys(payload, ['exportId', 'reportKey', 'parameters'], type);
      return {
        exportId: nonEmptyText(payload.exportId, 'export id', 160),
        reportKey: nonEmptyText(payload.reportKey, 'report key', 160),
        parameters: objectPayload(payload.parameters || {}, type),
      };
    case 'LOCAL_UPLOAD':
      exactKeys(payload, ['uploadId', 'reportKey', 'filename', 'mimeType', 'contentBase64', 'parameters'], type);
      return {
        uploadId: nonEmptyText(payload.uploadId, 'upload id', 160),
        reportKey: nonEmptyText(payload.reportKey, 'report key', 160),
        filename: nonEmptyText(payload.filename, 'filename', 255),
        mimeType: nonEmptyText(payload.mimeType, 'mime type', 100),
        contentBase64: nonEmptyText(payload.contentBase64, 'file content', ACTION_TYPES.LOCAL_UPLOAD.maxPayloadBytes),
        parameters: objectPayload(payload.parameters || {}, type),
      };
    case 'ACCOUNT_CONFIRMATION_ADMIN': {
      const ops = ['otp-provider-test'];
      if (!ops.includes(String(payload.op))) fail(`${type} requires a supported op (${ops.join(', ')})`);
      exactKeys(payload, ['op', 'phone'], type);
      return { op: payload.op, phone: nonEmptyText(payload.phone, 'phone', 20) };
    }
    case 'WHATSAPP_SEND': {
      const ops = ['meta-health', 'reply', 'send-menu', 'test-bot'];
      if (!ops.includes(String(payload.op))) fail(`${type} requires a supported op (${ops.join(', ')})`);
      return whatsappSendPayload(payload, type);
    }
    case 'WHATSAPP_ADMIN': {
      const ops = ['repair-subscription', 'statement-send', 'reminder-send', 'retry-failed-sends', 'templates-sync-meta', 'templates-send-test', 'rebuild-index-after-sync', 'campaign-invitation-send', 'campaign-reminder-send'];
      if (!ops.includes(String(payload.op))) fail(`${type} requires a supported op (${ops.join(', ')})`);
      return whatsappSendPayload(payload, type);
    }
    default:
      fail('Unsupported local action type');
  }
}

export function canonicalActionJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalActionJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalActionJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

export function normalizeLocalActionCreate(body, actor, { gate3Approved = false } = {}) {
  const companyId = safeSegment(body?.companyId, 'company id');
  const targetDeviceId = safeSegment(body?.targetDeviceId, 'target device id');
  const type = String(body?.type || '');
  const policy = ACTION_TYPES[type];
  if (!policy) fail('Unsupported local action type');
  const role = String(actor?.role || '');
  if (!policy.roles.includes(role)) fail('Your role cannot create this local action', 403);
  if (policy.gate === 'tally-gate-3' && !gate3Approved) fail('Tally sales-order push jobs remain disabled until the explicit Gate 3 approval is recorded', 409);
  const idempotencyKey = String(body?.idempotencyKey || '').trim();
  if (!ID.test(idempotencyKey)) fail('Action idempotencyKey must contain 8-192 safe characters');
  const requestedExpiry = body?.expiresInSeconds === undefined ? DEFAULT_EXPIRY_SECONDS : Number(body.expiresInSeconds);
  if (!Number.isSafeInteger(requestedExpiry) || requestedExpiry < MIN_EXPIRY_SECONDS || requestedExpiry > MAX_EXPIRY_SECONDS) fail(`Action expiresInSeconds must be ${MIN_EXPIRY_SECONDS}-${MAX_EXPIRY_SECONDS}`);
  const payload = validatePayload(type, body?.payload);
  if (encoder.encode(canonicalActionJson(payload)).byteLength > policy.maxPayloadBytes) fail(`${type} payload is too large`, 413);
  return Object.freeze({ companyId, targetDeviceId, type, version: 1, idempotencyKey, payload, expiresInSeconds: requestedExpiry });
}

const MAX_RESULT_BYTES = 1.9 * 1024 * 1024;
export function normalizeLocalActionResult(value) {
  const result = objectPayload(value || {}, 'Action result', { maxStringLength: MAX_RESULT_BYTES });
  if (encoder.encode(canonicalActionJson(result)).byteLength > MAX_RESULT_BYTES) fail('Action result is too large', 413);
  return result;
}

export function actionStatus(value) {
  const status = String(value || '');
  if (!COMPLETION.has(status)) fail('Invalid local action completion status');
  return status;
}

export function canListLocalActions(role) {
  return ['owner', 'admin'].includes(String(role || ''));
}