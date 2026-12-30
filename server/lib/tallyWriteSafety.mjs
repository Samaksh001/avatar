
export const CORRELATION_PREFIX = 'SMK-';
const CORRELATION_RE = /^SMK-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function correlationIdFor(orderId) {
  const id = String(orderId || '').trim().toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) {
    return { ok: false, error: 'A Avatar order id (UUID) is required to correlate a Tally write.' };
  }
  return { ok: true, correlationId: `${CORRELATION_PREFIX}${id}` };
}
export const isCorrelationId = (value) => CORRELATION_RE.test(String(value || ''));

export function correlationOf(voucher) {
  for (const field of [voucher?.reference, voucher?.narration]) {
    const match = String(field || '').match(/SMK-[0-9a-f-]{36}/);
    if (match && isCorrelationId(match[0])) return match[0];
  }
  return null;
}

export function preflightCreate(request, company) {
  const errors = [];
  const push = (message) => errors.push(message);

  if (!request?.correlationId || !isCorrelationId(request.correlationId)) {
    push('This order has no Avatar correlation id. Without one a retry cannot be told apart from a second order.');
  }
  if (!request?.companyId) push('No company was named for this write.');
  if (company?.companyId && request?.companyId && company.companyId !== request.companyId) {
    push(`This order belongs to ${request.companyId}, but the connected Tally has ${company.companyId} open.`);
  }
  if (!String(request?.party || '').trim()) push('No party ledger was named.');
  if (!String(request?.voucherType || '').trim()) push('No voucher type was named.');

  const date = String(request?.date || '');
  if (!/^\d{8}$/.test(date)) {
    push('The voucher date is missing or not in YYYYMMDD form.');
  } else if (company?.periodTo && date > company.periodTo) {
    push(`The voucher is dated ${readable(date)} but this company's period in Tally ends ${readable(company.periodTo)}. Tally will refuse it, and its error will wrongly say the date is missing. Extend the period in Tally first.`);
  } else if (company?.periodFrom && date < company.periodFrom) {
    push(`The voucher is dated ${readable(date)}, before this company's books begin on ${readable(company.periodFrom)}.`);
  }

  const lines = Array.isArray(request?.lines) ? request.lines : [];
  if (!lines.length) push('The order has no lines.');
  lines.forEach((line, index) => {
    const where = `Line ${index + 1}`;
    if (!String(line?.item || '').trim()) push(`${where} names no stock item.`);
    if (!(Number(line?.qty) > 0)) push(`${where} has no positive quantity.`);
    if (!String(line?.unit || '').trim()) push(`${where} has no unit.`);
    if (line?.rate == null || Number.isNaN(Number(line.rate))) push(`${where} has no rate.`);
    if (company?.requiresGodown && !String(line?.godown || '').trim()) {
      const available = (company.godowns || []).join(', ');
      push(`${where} names no godown. This company keeps ${company.godowns?.length || 'several'} (${available}), and Tally rejects a stock line without one — with an empty error that explains nothing.`);
    }
  });

  return errors.length ? { ok: false, errors } : { ok: true };
}

function readable(yyyymmdd) {
  const s = String(yyyymmdd);
  if (!/^\d{8}$/.test(s)) return s;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${s.slice(6, 8)} ${months[Number(s.slice(4, 6)) - 1]} ${s.slice(0, 4)}`;
}

export function resolveGodown(line, company) {
  if (!company?.requiresGodown) return { ok: true, godown: null };
  const named = String(line?.godown || '').trim();
  const available = company.godowns || [];
  if (named) {
    return available.includes(named)
      ? { ok: true, godown: named }
      : { ok: false, error: `"${named}" is not a godown in this company. It keeps: ${available.join(', ')}.` };
  }
  if (available.length === 1) return { ok: true, godown: available[0] };
  if (company.defaultGodown && available.includes(company.defaultGodown)) return { ok: true, godown: company.defaultGodown };
  return { ok: false, error: `This company keeps ${available.length} godowns (${available.join(', ')}) and this line names none. Pick one before sending the order.` };
}

export function decideCreate({ correlationId, existing }) {
  if (!isCorrelationId(correlationId)) {
    return { action: 'reject', reason: 'A valid Avatar correlation id is required before writing to Tally.' };
  }
  const matches = (existing || []).filter((v) => correlationOf(v) === correlationId);
  if (matches.length === 1) {
    return { action: 'already-written', voucher: matches[0], reason: 'This order is already in Tally. Returning the voucher that exists.' };
  }
  if (matches.length > 1) {
    return { action: 'reject', reason: `${matches.length} Tally vouchers already carry this order's correlation id. That needs a human before anything else is written.` };
  }
  return { action: 'create' };
}

export const ALTER_ENABLED = false;

export function decideAlter({ correlationId, target, expected }) {
  if (!ALTER_ENABLED) {
    return { action: 'reject', reason: 'Editing a Tally voucher from the cloud is disabled. Tally\'s XML import does not reliably alter in place — an alter carrying the voucher\'s own identifiers inserts a duplicate instead — so this is refused rather than risking a second order. Edit the voucher in Tally.' };
  }
  if (!isCorrelationId(correlationId)) return { action: 'reject', reason: 'A valid Avatar correlation id is required.' };
  if (!target) return { action: 'reject', reason: 'The voucher to edit was not found in Tally.' };
  if (correlationOf(target) !== correlationId) return { action: 'reject', reason: 'The voucher in Tally does not carry this order\'s correlation id.' };
  for (const [field, label] of [['companyId', 'company'], ['voucherType', 'voucher type'], ['guid', 'Tally identity']]) {
    if (expected?.[field] && target?.[field] !== expected[field]) {
      return { action: 'reject', reason: `The voucher's ${label} is not what this order expects.` };
    }
  }
  return { action: 'alter' };
}

export function verifyWriteReadback({ correlationId, readback, expected, countBefore, countAfter, operation = 'create' }) {
  const problems = [];
  const matches = (readback || []).filter((v) => correlationOf(v) === correlationId);

  if (matches.length === 0) problems.push('No voucher in Tally carries this order\'s correlation id, so the write did not land.');
  if (matches.length > 1) problems.push(`${matches.length} vouchers carry this correlation id. The write duplicated the order.`);

  if (Number.isFinite(countBefore) && Number.isFinite(countAfter)) {
    const grew = countAfter - countBefore;
    const wanted = operation === 'create' ? 1 : 0;
    if (grew !== wanted) {
      problems.push(operation === 'create'
        ? `The company's voucher count moved by ${grew}, not 1. A create must add exactly one voucher.`
        : `The company's voucher count moved by ${grew}. An edit must not change it — this inserted instead of altering.`);
    }
  }

  const voucher = matches[0];
  if (voucher && expected) {
    if (expected.party && normalize(voucher.party) !== normalize(expected.party)) problems.push(`Tally holds the party as "${voucher.party}", not "${expected.party}".`);
    if (expected.date && voucher.date !== expected.date) problems.push(`Tally holds the date as ${voucher.date}, not ${expected.date}.`);
    if (expected.optional != null && voucher.optional != null && String(voucher.optional).toLowerCase() !== (expected.optional ? 'yes' : 'no')) {
      problems.push(`Tally holds this as ${String(voucher.optional).toLowerCase() === 'yes' ? 'optional' : 'a regular voucher'}, which is not what was sent.`);
    }
    for (const line of expected.lines || []) {
      const found = (voucher.lines || []).find((l) => normalize(l.item) === normalize(line.item));
      if (!found) { problems.push(`Tally has no line for "${line.item}".`); continue; }
      if (Math.abs(Number(found.qty) - Number(line.qty)) > 0.001) problems.push(`"${line.item}": Tally holds ${found.qty}, not ${line.qty}.`);
      if (line.godown && found.godown && normalize(found.godown) !== normalize(line.godown)) problems.push(`"${line.item}": Tally holds godown "${found.godown}", not "${line.godown}".`);
    }
  }

  return problems.length
    ? { ok: false, committed: false, problems, voucher: voucher || null }
    : { ok: true, committed: true, voucher, evidence: tallyEvidence(voucher) };
}

const normalize = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

export function tallyEvidence(voucher) {
  if (!voucher) return null;
  return {
    guid: voucher.guid || null,
    masterId: voucher.masterId || null,
    alterId: voucher.alterId || null,
    voucherKey: voucher.voucherKey || null,
    voucherNumber: voucher.number || null,
    voucherType: voucher.voucherType || null,
    date: voucher.date || null,
    observedAt: new Date().toISOString(),
    note: 'Tally identifiers are evidence, not identity. Tally reuses GUID slots after a delete.',
  };
}

export function detectIdentityCollision({ stored, incoming }) {
  if (!stored || !incoming) return { collision: false };
  if (stored.guid !== incoming.guid) return { collision: false };
  const storedCorrelation = correlationOf(stored);
  const incomingCorrelation = correlationOf(incoming);
  if (storedCorrelation && incomingCorrelation && storedCorrelation !== incomingCorrelation) {
    return { collision: true, reason: 'Tally handed this GUID to a different Avatar order. The slot was reused after a delete; the stored history belongs to the earlier one.' };
  }
  if (stored.masterId && incoming.masterId && stored.masterId !== incoming.masterId) {
    return { collision: true, reason: 'This GUID now carries a different Tally master id, so it is a different voucher reusing a freed slot.' };
  }
  return { collision: false };
}

export function explainTallyRejection(result, request) {
  const raw = String(result?.rawText || '');
  const lineErrors = Array.isArray(result?.lineErrors) ? result.lineErrors : [];
  const said = [...lineErrors, raw].join(' ');
  const dateGiven = /^\d{8}$/.test(String(request?.date || ''));

  if (dateGiven && /voucher date is missing/i.test(said)) {
    return {
      tallySaid: 'Voucher date is missing',
      whatItMeans:
        `The date ${readable(request.date)} was sent and is well formed. Tally says this when the date falls outside the company's own period, ` +
        'and it will not say which period that is. Open the company in Tally and extend it, or date the voucher inside it.',
      fix: 'Extend the company period in Tally, or use a date inside it.',
    };
  }
  if (Number(result?.exceptions) > 0 && !lineErrors.length && !/[a-z]/i.test(said.replace(/[^a-z]/gi, ''))) {
    const missing = (request?.lines || []).filter((l) => !String(l?.godown || '').trim());
    return {
      tallySaid: `EXCEPTIONS: ${result.exceptions}, with no error text at all`,
      whatItMeans: missing.length
        ? `${missing.length} stock line(s) name no godown. With more than one godown configured, Tally refuses the line and explains nothing.`
        : 'Tally refused the voucher without saying why. In this company that is almost always a stock line it cannot place: a godown, a batch, or a unit it does not recognise.',
      fix: missing.length ? 'Give every stock line a godown.' : 'Check the stock lines against what Tally has: item name, unit, godown.',
    };
  }
  if (Number(result?.created) === 0 && Number(result?.altered) === 0 && !said.trim()) {
    return {
      tallySaid: 'created=0, altered=0, and no error',
      whatItMeans: 'Tally accepted the request and did nothing with it. That is not success; something in the voucher did not match anything it could act on.',
      fix: 'Compare the party, voucher type and date against what this company actually has.',
    };
  }
  return null;
}
