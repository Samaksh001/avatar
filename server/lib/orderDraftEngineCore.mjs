import { indiaYmdOf, normName, round2, todayIndiaYmd } from './util.mjs';
import { refuseCombined, inferFirmFromRetailer } from './firmScope.mjs';
import { inPieces, unitForLine, unitsDiffer, unitMismatchNote } from './orderUnits.mjs';
import { MAX_LINE_QTY } from './securityRules.mjs';
import { RETIRED_NAME } from './shopWords.mjs';

export const PARSE_VERSION = 1;

const NO_QTY = 'Missing or invalid quantity.';
export const TO_MATCH_PREFIX = 'To match: ';

const NO_PRICE = 'No price could be resolved for this item — staff confirmation required.';

export function createOrderDraftEngine({
  parseAndMatchOrder, parseWhatsAppChat, logCorrection, extractProductCode, reviewOrderLine = () => [],
  getRetailerItemPrice, getItemPriceAtLevel,
  createOrder, submitOrder, auditFn,
  resolveWarehouses, store, creditAhead = null,
}) {
  function firstWarehouse(firm) {
    const whs = resolveWarehouses(firm);
    return whs.find((wh) => wh.name === firm) || whs[0] || null;
  }

  function safeGetPrice({ firm, retailerLedgerName, itemName }) {
    try { return getRetailerItemPrice({ firm, retailerLedgerName: retailerLedgerName || undefined, itemName }); } catch { return null; }
  }

  function unitWarning({ written, qty, productUnit, rate }) {
    if (!written || !productUnit) return null;
    if (unitsDiffer(written, productUnit)) return unitMismatchNote({ qty, written, billed: productUnit, rate });
    const { check } = unitForLine(written, productUnit);
    return check ? `Check: ${check}` : null;
  }
  const isUnitWarning = (w) => /^Written as .* billed per |^Check: he wrote "[^"]*" \(/.test(w);

  /** What the reader could not be certain of, as one sentence each. A rate he wrote is shown beside the rate in the books. */
  function checksOf(checks, rate) {
    return (checks || []).filter((c) => !(c.rate && rate > 0 && Math.abs(c.rate - rate) < 0.5))
      .map((c) => (c.rate && rate > 0 ? `${c.text}, the rate in the books is ${round2(rate)}` : c.text));
  }
  const checkWarnings = (line) => checksOf(line.checks, line.resolvedPrice).map((t) => `Check: ${t}.`.replace("?.", "?"));
  /** The line at another rate: what was said about the old rate goes, and the rate he wrote is compared again. */
  function atRate(line, more, extra = []) {
    const next = { ...line, ...more };
    const was = checkWarnings(line);
    next.warnings = [...(line.warnings || []).filter((w) => !was.includes(w) && !/price/i.test(w)), ...extra, ...checkWarnings(next)];
    return next;
  }

  function productOnLine({ firm, retailerLedgerName, wh, product, qty, written }) {
    const out = { resolvedPrice: null, priceLevel: null, priceSource: null, availableStock: null, stockFreshness: null, warnings: [] };
    if (RETIRED_NAME.test(product.name)) out.warnings.push('This item is marked closed in Tally.');
    const pricing = safeGetPrice({ firm, retailerLedgerName, itemName: product.name });
    if (pricing && pricing.ok) {
      out.resolvedPrice = round2(Number(pricing.rate)); out.priceLevel = pricing.priceLevel; out.priceSource = pricing.source;
      if (pricing.reason) out.warnings.push(pricing.reason);
    } else {
      out.warnings.push(NO_PRICE);
    }
    const unitNote = unitWarning({ written, qty, productUnit: product.unit, rate: out.resolvedPrice });
    if (unitNote) out.warnings.push(unitNote);
    const stockRow = wh?.stockSummary?.find((s) => normName(s.name) === normName(product.name));
    if (stockRow) {
      out.availableStock = round2(stockRow.closingQty);
      out.stockFreshness = wh.lastSyncedAt || null;
      if (out.availableStock <= 0) out.warnings.push('Item shows zero/unavailable stock.');
      else if (Number(qty) > out.availableStock) out.warnings.push(`Requested quantity (${qty}) exceeds available stock (${out.availableStock}).`);
    } else {
      out.warnings.push('Stock level unavailable for this item.');
    }
    return out;
  }

  function buildCanonicalLine({ pl, firm, retailerLedgerName, wh }) {
    const matched = pl.matched || (pl.matchQuality === 'High' && pl.priceMissing ? (pl.candidates || [])[0] || null : null);
    const guess = pl.confidence === 'High' || pl.confidence === 'Medium' ? (pl.candidates || [])[0] : null;
    const counted = inPieces(pl.qty, pl.unit, (matched || guess)?.unit);
    if (counted) pl = { ...pl, qty: counted.qty, unit: counted.unit };
    const validationErrors = [];
    let itemCode = null;
    let found = { resolvedPrice: null, priceLevel: null, priceSource: null, availableStock: null, stockFreshness: null, warnings: [] };

    if (matched?.name) {
      itemCode = extractProductCode(matched.name) || null;
      found = productOnLine({ firm, retailerLedgerName, wh, product: matched, qty: pl.qty, written: pl.unit });
    } else {
      validationErrors.push('No product could be matched for this line.');
      if (pl.closedMatch) found.warnings.push(`The closest item, "${pl.closedMatch}", is closed in Tally.`);
    }
    const { resolvedPrice, priceLevel, priceSource, availableStock, stockFreshness, warnings } = found;
    if (!(Number(pl.qty) > 0)) validationErrors.push(NO_QTY);
    const checks = pl.checks || [];
    warnings.push(...checkWarnings({ checks, resolvedPrice }));

    return {
      lineId: pl.logId,
      originalText: pl.prefix && pl.usedPrefix ? `${pl.prefix} › ${pl.raw}` : pl.raw,
      interpretedText: pl.combinedText || pl.itemText,
      matchedItem: matched ? { name: matched.name, group: matched.group, unit: matched.unit } : null,
      itemKey: matched?.name ? normName(matched.name) : null,
      itemCode,
      brand: matched?.brand || pl.brandHint || null,
      requestedQty: pl.qty,
      normalizedQty: Number(pl.qty) || null,
      unit: pl.unit || matched?.unit || null,
      resolvedPrice, priceLevel, priceSource,
      availableStock, stockFreshness,
      confidence: pl.confidence,
      matchReason: pl.method || null,
      warnings,
      ...(checks.length ? { checks } : {}),
      ...(pl.whichOne ? { whichOne: pl.whichOne } : {}),
      ...(pl.isReturn ? { isReturn: true } : {}),
      validationErrors,
      candidates: pl.candidates || [],
      ...(counted ? { countedAs: counted.note } : {}),
      correctionState: 'none',
      removed: false,
    };
  }

  function computeOverallStatus(lines) {
    const active = lines.filter((l) => !l.removed);
    if (!active.length) return 'needs_correction';
    return active.some((l) => (l.validationErrors || []).length > 0) ? 'needs_correction' : 'ready';
  }

  function createDraftFromText({ firm, retailerLedgerName, retailerLedgerId, salesman, text, author, sourceChannel, sourceReference, salesmanNote = null }) {
    if (!firm || !String(firm).trim()) return { ok: false, error: 'firm is required' };
    if (!text || !String(text).trim()) return { ok: false, error: 'no order text provided' };
    if (!sourceChannel) return { ok: false, error: 'sourceChannel is required' };
    if (refuseCombined(firm)) {
      const inferred = inferFirmFromRetailer(retailerLedgerName, resolveWarehouses(null));
      if (!inferred) return refuseCombined(firm, 'an order');
      firm = inferred;
    }

    let parsed;
    try { parsed = parseAndMatchOrder({ firm, text, retailerLedgerName, salesman, author }); }
    catch (e) { return { ok: false, error: `Could not parse order text: ${String(e.message || e)}` }; }

    const wh = firstWarehouse(firm);
    const lines = (parsed.lines || []).map((pl) => buildCanonicalLine({ pl, firm, retailerLedgerName, wh }));
    const status = computeOverallStatus(lines);

    const draftId = store.createDraft({
      sourceChannel, sourceReference: sourceReference ?? null, firm, retailerLedgerId: retailerLedgerId ?? null,
      retailerLedgerName: retailerLedgerName ?? null, salesman: salesman ?? null, createdBy: author ?? null,
      rawInput: text, parseVersion: PARSE_VERSION, status, lines,
      note: [...(parsed.notes || []), ...(salesmanNote ? [String(salesmanNote).trim()] : [])].filter(Boolean).join(' · ') || null,
    });
    store.logAudit({ draftId, action: 'created', author, detail: { sourceChannel, lineCount: lines.length } });
    return { ok: true, draftId, draft: store.getDraft(draftId) };
  }

  const shopNotFound = (guess) => `Retailer "${guess || '(unknown)'}" could not be confidently matched.`;
  function createDraftsFromPastedChat({ firm, text, author, sourceChannel = 'desktop_paste', sourceReference }) {
    if (!firm || !String(firm).trim()) return { ok: false, error: 'firm is required' };
    if (!text || !String(text).trim()) return { ok: false, error: 'no order text provided' };
    const combinedChat = refuseCombined(firm, 'orders');
    if (combinedChat) return combinedChat;

    let parsed;
    try { parsed = parseWhatsAppChat({ firm, text, author }); }
    catch (e) { return { ok: false, error: `Could not parse order text: ${String(e.message || e)}` }; }

    const wh = firstWarehouse(firm);
    const created = [];
    for (const block of parsed.blocks || []) {
      const retailerLedgerName = block.retailerMatch?.name || null;
      const lines = (block.items || []).map((pl) => buildCanonicalLine({ pl, firm, retailerLedgerName, wh }));
      let status = computeOverallStatus(lines);
      if (!retailerLedgerName) status = 'needs_correction';
      const draftId = store.createDraft({
        sourceChannel, sourceReference: sourceReference ?? null, firm, retailerLedgerId: null,
        retailerLedgerName, salesman: null, createdBy: author ?? null,
        rawInput: block.notes?.length ? `${block.retailerNameGuess || ''}\n${block.notes.join('\n')}` : (block.retailerNameGuess || text),
        parseVersion: PARSE_VERSION, status, lines,
        note: [...(block.notes || []), ...(retailerLedgerName ? [] : [shopNotFound(block.retailerNameGuess)])].join(' · ') || null,
      });
      store.logAudit({ draftId, action: 'created', author, detail: { sourceChannel, lineCount: lines.length, retailerResolved: !!retailerLedgerName } });
      created.push(store.getDraft(draftId));
    }
    return { ok: true, drafts: created, notRead: parsed.notRead || [] };
  }

  function getDraft(id) { return store.getDraft(id); }
  function listDrafts(filters) { return store.listDrafts(filters); }
  function listAudit(draftId) { return store.listAudit(draftId); }

  function correctLine({ draftId, lineId, chosenItemName, quantity, unit, remove, restore, author, remember = true }) {
    const draft = store.getDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (draft.status === 'submitted' || draft.status === 'cancelled') return { ok: false, error: 'this draft is already closed' };
    const idx = draft.lines.findIndex((l) => l.lineId === lineId);
    if (idx < 0) return { ok: false, error: 'line not found on this draft' };
    const line = { ...draft.lines[idx] };

    if (remove) { line.removed = true; line.correctionState = 'removed'; }
    else if (restore) { line.removed = false; if (line.correctionState === 'removed') line.correctionState = 'none'; }

    if (chosenItemName) {
      let chosen = (line.candidates || []).find((c) => c.name === chosenItemName);
      if (!chosen) {
        const meta = firstWarehouse(draft.firm)?.itemMeta?.get(normName(chosenItemName));
        if (!meta) return { ok: false, error: 'that product is not in this company\'s catalogue' };
        chosen = { name: meta.name || chosenItemName, group: meta.group, unit: meta.unit, brand: meta.rootStockGroup && meta.rootStockGroup !== '(Ungrouped)' ? meta.rootStockGroup : null };
      }
      // Words that fit several products ("fan 20") are asked again next time: this shop's fan is not every shop's fan.
      remember = remember && !line.whichOne && !RETIRED_NAME.test(chosen.name);
      logCorrection(lineId, { chosenItemName, author, remember });
      const counted = inPieces(line.normalizedQty, line.unit, chosen.unit);
      if (counted) Object.assign(line, { requestedQty: counted.qty, normalizedQty: counted.qty, unit: counted.unit, countedAs: counted.note });
      const sameProduct = line.itemKey === normName(chosen.name);
      line.matchedItem = { name: chosen.name, group: chosen.group, unit: chosen.unit };
      line.itemKey = normName(chosen.name);
      line.itemCode = extractProductCode(chosen.name) || null;
      line.brand = chosen.brand || line.brand || null;
      line.confidence = 'High';
      line.matchReason = 'staff_corrected';
      line.correctionState = remember ? 'remembered' : 'not_remembered';
      line.validationErrors = (line.validationErrors || []).filter((e) => e !== 'No product could be matched for this line.');
      if (line.checks) line.checks = line.checks.filter((c) => c.kind !== 'product');
      delete line.whichOne;
      if (!sameProduct) Object.assign(line, productOnLine({ firm: draft.firm, retailerLedgerName: draft.retailer_ledger_name, wh: firstWarehouse(draft.firm), product: line.matchedItem, qty: line.normalizedQty, written: line.unit }));
      line.warnings = [...line.warnings.filter((w) => !/^Check: (?!he wrote "[^"]*" \()/.test(w)), ...checkWarnings(line)];
    }

    if (quantity !== undefined && quantity !== null && quantity !== '') {
      const q = Number(quantity);
      if (!(q > 0)) return { ok: false, error: 'enter a positive quantity for this line' };
      line.requestedQty = q; line.normalizedQty = q;
      if (line.checks?.some((c) => c.kind === 'qty')) {
        const was = checkWarnings(line);
        line.checks = line.checks.filter((c) => c.kind !== 'qty');
        line.warnings = [...(line.warnings || []).filter((w) => !was.includes(w)), ...checkWarnings(line)];
      }
      line.validationErrors = (line.validationErrors || []).filter((e) => e !== 'Missing or invalid quantity.');
      if (line.correctionState === 'none') line.correctionState = 'corrected';
      if (line.availableStock != null) {
        line.warnings = (line.warnings || []).filter((w) => !/exceeds available stock/i.test(w));
        if (q > line.availableStock) line.warnings.push(`Requested quantity (${q}) exceeds available stock (${line.availableStock}).`);
      }
      if (!unit && line.matchedItem?.unit && (line.warnings || []).some(isUnitWarning)) {
        line.unit = line.matchedItem.unit;
        line.warnings = line.warnings.filter((w) => !isUnitWarning(w));
      }
    }
    if (unit) {
      line.unit = unit;
      if (line.correctionState === 'none') line.correctionState = 'corrected';
      const unitNote = unitWarning({ written: unit, qty: line.normalizedQty, productUnit: line.matchedItem?.unit, rate: line.resolvedPrice });
      line.warnings = [...(line.warnings || []).filter((w) => !isUnitWarning(w)), ...(unitNote ? [unitNote] : [])];
    }

    const lines = [...draft.lines]; lines[idx] = line;
    const status = computeOverallStatus(lines);
    store.updateDraft(draftId, { lines, status });
    store.logAudit({ draftId, action: 'line_corrected', author, detail: { lineId, chosenItemName: chosenItemName || null, quantity: quantity ?? null, unit: unit || null, remove: !!remove, restore: !!restore, remember } });
    return { ok: true, status, line };
  }

  function setDraftRetailer({ draftId, retailerLedgerName, retailerLedgerId, author }) {
    const draft = store.getDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (draft.status === 'submitted' || draft.status === 'cancelled') return { ok: false, error: 'this draft is already closed' };
    if (!retailerLedgerName) return { ok: false, error: 'retailerLedgerName is required' };
    const lines = draft.lines.map((line) => {
      if (!line.matchedItem?.name) return line;
      const pricing = safeGetPrice({ firm: draft.firm, retailerLedgerName, itemName: line.matchedItem.name });
      if (pricing && pricing.ok) {
        return atRate(line, { resolvedPrice: pricing.rate, priceLevel: pricing.priceLevel, priceSource: pricing.source });
      }
      if (!pricing) return line;
      return atRate(line, { resolvedPrice: null, priceLevel: null, priceSource: null }, [NO_PRICE]);
    });
    const status = computeOverallStatus(lines);
    // The shop is known now, so the order does not carry "could not be matched" as the salesman's note.
    const note = draft.note ? draft.note.replace(/(?: · )?Retailer "[^\n]*" could not be confidently matched\.$/, '') || null : null;
    store.updateDraft(draftId, { retailerLedgerName, retailerLedgerId: retailerLedgerId ?? null, lines, status, note });
    store.logAudit({ draftId, action: 'retailer_set', author, detail: { retailerLedgerName } });
    return { ok: true, draft: store.getDraft(draftId) };
  }

  function overrideLinePrice({ draftId, priceLevel, author }) {
    const draft = store.getDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (draft.status === 'submitted' || draft.status === 'cancelled') return { ok: false, error: 'this draft is already closed' };
    if (!priceLevel) return { ok: false, error: 'priceLevel is required' };
    let changed = 0;
    const lines = draft.lines.map((line) => {
      if (line.removed || !line.matchedItem?.name) return line;
      let levelRate = null;
      try { levelRate = getItemPriceAtLevel({ firm: draft.firm, itemName: line.matchedItem.name, priceLevel }); } catch { levelRate = null; }
      if (!levelRate || !(levelRate.rate > 0)) return line;
      changed++;
      return atRate(line, { resolvedPrice: levelRate.rate, priceLevel, priceSource: 'staff_override_price_level' });
    });
    const status = computeOverallStatus(lines);
    store.updateDraft(draftId, { lines, status });
    store.logAudit({ draftId, action: 'price_level_overridden', author, detail: { priceLevel, linesChanged: changed } });
    return { ok: true, draft: store.getDraft(draftId), linesChanged: changed };
  }

  function validateForSubmit(activeLines) {
    const blockingErrors = [];
    const noProduct = []; const noPrice = [];
    const warnings = [];
    if (!activeLines.length) blockingErrors.push('Draft has no active lines.');
    const seen = new Set();
    for (const l of activeLines) {
      for (const e of l.validationErrors || []) {
        if (e === NO_QTY) warnings.push(`${l.originalText}: no quantity was written, 1 is taken.`);
        else { blockingErrors.push(`${l.originalText}: ${e}`); noProduct.push(l); }
      }
      if (l.matchedItem?.name && !(l.resolvedPrice > 0)) { blockingErrors.push(`${l.originalText}: price is required before submission.`); noPrice.push(l); }
      if (l.itemKey) {
        if (seen.has(l.itemKey)) warnings.push(`Duplicate product line: ${l.matchedItem?.name}.`);
        seen.add(l.itemKey);
      }
      for (const w of l.warnings || []) warnings.push(`${l.originalText}: ${w}`);
    }
    const said = (list) => [...new Set(list.map((l) => l.originalText))].join(', ');
    const error = [
      !activeLines.length && 'There is no line left on this order.',
      noProduct.length && `Pick a product or press skip for: ${said(noProduct)}.`,
      noPrice.length && `There is no price yet for: ${said(noPrice)}.`,
    ].filter(Boolean).join(' ');
    return { blockingErrors, warnings, error, blockingLineIds: [...noProduct, ...noPrice].map((l) => l.lineId) };
  }

  function quickItem(l, draft) {
    const qty = Number(l.normalizedQty) > 0 ? Number(l.normalizedQty) : 1;
    const said = String(l.originalText || l.interpretedText || '').trim();
    const asks = checksOf((l.checks || []).filter((c) => c.kind !== 'product' || l.whichOne), Number(l.resolvedPrice));
    const asked = asks.length ? ` Check: ${asks.join('; ')}.`.replace("?.", "?") : '';
    const qtyNote = l.isReturn ? '' : Number(l.normalizedQty) > 0 ? (l.countedAs ? ` ${l.countedAs}.` : '') : ' Check: no quantity was written, 1 is taken.';
    let product = l.matchedItem || null;
    let rate = Number(l.resolvedPrice) > 0 ? round2(Number(l.resolvedPrice)) : 0;
    let note = said ? `Salesman wrote "${said}".${qtyNote}` : (qtyNote.trim() || null);
    const guessable = l.confidence === 'High' || l.confidence === 'Medium';
    if (!product && (!guessable || l.whichOne || l.isReturn) && (l.candidates || []).length) {
      const closest = l.candidates.slice(0, l.whichOne ? 6 : 3).map((c) => c.name).join('; ');
      return {
        stockItemName: `${TO_MATCH_PREFIX}${said}`.slice(0, 240), displayProductName: said || 'Unread line',
        productCode: null, quantity: qty, unit: l.unit || 'PCS', rate: 0, amount: 0,
        note: `Salesman wrote "${said}" -- no sure product. Closest: ${closest}. Pick one.${qtyNote}${asked}`,
      };
    }
    if (!product && (l.candidates || []).length) {
      const best = l.candidates[0];
      product = { name: best.name, unit: best.unit };
      const pricing = safeGetPrice({ firm: draft.firm, retailerLedgerName: draft.retailer_ledger_name, itemName: best.name });
      rate = pricing && pricing.ok && Number(pricing.rate) > 0 ? round2(Number(pricing.rate)) : 0;
      note = `Salesman wrote "${said}" -- best guess, check the product.${qtyNote}`;
    }
    if (!product) {
      return {
        stockItemName: `${TO_MATCH_PREFIX}${said}`.slice(0, 240), displayProductName: said || 'Unread line',
        productCode: null, quantity: qty, unit: l.unit || 'PCS', rate: 0, amount: 0,
        note: `Salesman wrote "${said}" -- no product found, pick one.${qtyNote}${asked}`,
      };
    }
    // The part of the line that is about this product, so a size meant for the next item raises no doubt here.
    const doubts = said ? reviewOrderLine(l.interpretedText || said, product.name) : [];
    const told = (c) => c.kind === 'product' && (c.text.match(/"([^"]+)"/g) || []).every((w) => doubts.join(' ').includes(w.slice(1, -1).replace(/\s/g, '')));
    const toCheck = [...doubts, ...checksOf((l.checks || []).filter((c) => !told(c)), rate)];
    if (toCheck.length) note = `${note ? `${note} ` : ''}Check: ${toCheck.join('; ')}.`.replace("?.", "?");
    if (l.unit && product.unit && unitsDiffer(l.unit, product.unit)) {
      note = `${note ? `${note} ` : ''}${unitMismatchNote({ qty, written: l.unit, billed: product.unit, rate })}`;
      return {
        stockItemName: product.name, displayProductName: product.name, productCode: extractProductCode(product.name) || null,
        quantity: qty, unit: l.unit, rate: 0, amount: 0, note,
      };
    }
    if (!(rate > 0)) note = `${note ? `${note} ` : ''}No price found -- set the rate.`;
    else if (qtyNote && !note) note = qtyNote.trim();
    const unitRead = unitForLine(l.unit, product.unit);
    if (unitRead.check) note = `${note ? `${note} ` : ''}Check: ${unitRead.check}`;
    return {
      stockItemName: product.name, displayProductName: product.name, productCode: extractProductCode(product.name) || null,
      quantity: qty, unit: unitRead.unit, rate, amount: round2(qty * rate), note,
    };
  }

  function submitDraft({ draftId, author, role, acknowledgeWarnings = false, quick = false, orderId = null, takenAt = null }) {
    const draft = store.getDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (draft.status === 'submitted' && draft.linked_order_id) {
      return { ok: true, orderId: draft.linked_order_id, alreadyCreated: true };
    }
    if (draft.status === 'cancelled') return { ok: false, error: 'this draft was discarded' };
    const earlier = Number(orderId || draft.linked_order_id) || null;
    if (earlier) return submitMade(draft, { id: earlier, orderNumber: null }, { author, role, again: true });
    if (!draft.firm || !draft.retailer_ledger_name) return { ok: false, error: 'draft is missing a resolved firm/retailer' };

    const activeLines = draft.lines.filter((l) => !l.removed);
    let items;
    if (quick) {
      if (!activeLines.length) return { ok: false, error: 'Type at least one line of the order.' };
      items = activeLines.map((l) => quickItem(l, draft));
    } else {
      const { blockingErrors, warnings, error, blockingLineIds } = validateForSubmit(activeLines);
      if (blockingErrors.length) {
        store.updateDraft(draftId, { status: 'needs_correction' });
        return { ok: false, error, blockingErrors, blockingLineIds };
      }
      if (warnings.length && !acknowledgeWarnings) {
        return { ok: false, error: 'Some lines need a look before the order is made.', warnings, requiresAcknowledgement: true };
      }
      items = activeLines.map((l) => {
        const qty = Number(l.normalizedQty) > 0 ? Number(l.normalizedQty) : 1;
        const unitNote = unitWarning({ written: l.unit, qty: qty, productUnit: l.matchedItem.unit, rate: l.resolvedPrice });
        const pack = unitNote && !unitsDiffer(l.unit, l.matchedItem.unit);
        return {
          stockItemName: l.matchedItem.name,
          displayProductName: l.matchedItem.name,
          productCode: l.itemCode || null,
          quantity: qty,
          unit: (pack ? l.matchedItem.unit : l.unit) || l.matchedItem.unit || 'PCS',
          rate: Number(l.resolvedPrice),
          amount: round2(qty * Number(l.resolvedPrice)),
          ...(unitNote || l.countedAs || checkWarnings(l).length || !(Number(l.normalizedQty) > 0) ? { note: [`Salesman wrote "${l.originalText}".`, unitNote, Number(l.normalizedQty) > 0 ? '' : 'Check: no quantity was written, 1 is taken.', l.countedAs ? `${l.countedAs}.` : '', ...checkWarnings(l)].filter(Boolean).join(' ') } : {}),
        };
      });
    }

    let created;
    try {
      created = createOrder({
        firm: draft.firm, retailerLedgerName: draft.retailer_ledger_name, salesman: draft.salesman || null,
        orderDate: Number.isFinite(Date.parse(takenAt || '')) ? indiaYmdOf(new Date(takenAt)) : todayIndiaYmd(),
        items, createdBy: author || draft.created_by || 'system', role: role || 'Accountant',
        sourceChannel: draft.source_channel || undefined,
      }, { takenAt });
    } catch (e) { return { ok: false, error: `Could not create the order: ${String(e.message || e)}` }; }
    if (!created.ok) return created;
    store.updateDraft(draftId, { linkedOrderId: created.id });
    return submitMade(draft, created, { author, role });
  }

  function submitMade(draft, created, { author, role, again = false }) {
    const draftId = draft.id;
    let submitted;
    try { submitted = submitOrder(created.id, { author, role: role || 'Accountant', salesmanNote: draft.note || null }); }
    catch (e) { return { ok: false, error: `Order was created but could not be submitted: ${String(e.message || e)}`, orderId: created.id }; }
    if (!submitted.ok && !(again && /^Cannot submit an order in status/.test(submitted.error || ''))) return submitted;

    store.updateDraft(draftId, { status: 'submitted', linkedOrderId: created.id });
    store.logAudit({ draftId, action: 'submitted', author, detail: { orderId: created.id, orderNumber: created.orderNumber } });
    auditFn({ userName: author, module: 'Order Drafts', action: 'Canonical draft submitted', entityType: 'canonical_order_draft', entityId: draftId, after: { firm: draft.firm, retailer: draft.retailer_ledger_name, orderId: created.id, orderNumber: created.orderNumber } });
    return { ok: true, orderId: created.id, orderNumber: created.orderNumber };
  }

  function discardDraft({ draftId, author, note }) {
    const draft = store.getDraft(draftId);
    if (!draft) return { ok: false, error: 'draft not found' };
    if (draft.status === 'submitted') return { ok: false, error: 'a submitted draft cannot be discarded — cancel the real order instead' };
    store.updateDraft(draftId, { status: 'cancelled', note: note || draft.note });
    store.logAudit({ draftId, action: 'discarded', author, detail: { note: note || null } });
    auditFn({ userName: author, module: 'Order Drafts', action: 'Canonical draft discarded', entityType: 'canonical_order_draft', entityId: draftId, after: { note: note || null } });
    return { ok: true };
  }

  function creditFor({ firm, retailer, amount, mayActOn }) {
    if (!creditAhead || !retailer || !mayActOn(firm, retailer)) return null;
    try { return creditAhead({ firm, retailer, amount }); } catch { return null; }
  }

  function previewText({ firm, retailerLedgerName, text, salesman, author, mayActOn = () => true }) {
    if (!firm || !String(firm).trim()) return { ok: false, error: 'Choose the company first.' };
    if (!text || !String(text).trim()) return { ok: false, error: 'Type the order first.' };
    if (refuseCombined(firm)) {
      const inferred = inferFirmFromRetailer(retailerLedgerName, resolveWarehouses(null));
      if (!inferred) return refuseCombined(firm, 'an order');
      firm = inferred;
    }
    let parsed;
    try { parsed = parseAndMatchOrder({ firm, text, retailerLedgerName, salesman, author, log: false }); }
    catch (e) { return { ok: false, error: `Could not read the order: ${String(e.message || e)}` }; }
    const wh = firstWarehouse(firm);
    const draft = { firm, retailer_ledger_name: retailerLedgerName || null };
    const lines = (parsed.lines || []).map((pl) => {
      const l = buildCanonicalLine({ pl, firm, retailerLedgerName, wh });
      const it = quickItem(l, draft);
      const note = String(it.note || '');
      const toMatch = String(it.stockItemName || '').startsWith(TO_MATCH_PREFIX);
      const flags = [];
      if (toMatch && l.whichOne) flags.push(`Which one? ${l.whichOne} products fit, the office picks it.`);
      else if (toMatch) flags.push('No sure product: the office picks it.');
      else if (/best guess/.test(note)) flags.push('Best guess: the office checks the product.');
      const noQty = !(Number(l.normalizedQty) > 0);
      if (noQty && !l.isReturn) flags.push('How many? No quantity was read, so 1 is taken.');
      for (const check of note.matchAll(/Check: (?!no quantity|which one)(.*?)(?= No price found| Written as | Check: |$)/g)) flags.push(`Check: ${check[1].trim()}`);
      if (!toMatch && !(Number(it.rate) > 0)) flags.push('No price yet: the office sets it.');
      const stock = l.availableStock;
      if (it.quantity > MAX_LINE_QTY) flags.push(`Too many: a line can be ${MAX_LINE_QTY.toLocaleString('en-IN')} at most.`);
      else if (stock != null && it.quantity > Math.max(stock, 100) * 10) flags.push(`Far more than the stock (${Math.max(0, stock)}). Is the quantity right?`);
      const info = [];
      if (l.countedAs) info.push(l.countedAs);
      if (stock != null && it.quantity > stock && !flags.some((f) => /^(Too many|Far more)/.test(f))) info.push(`Only ${Math.max(0, stock)} in stock.`);
      return { info, said: l.originalText, product: toMatch ? null : it.displayProductName, qty: it.quantity, unit: it.unit, rate: it.rate, amount: it.amount, sure: !flags.length, flags };
    });
    const total = round2(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
    return { ok: true, firm, lines, total, unsure: lines.filter((l) => !l.sure).length, typed: parsed.typed || lines.length, notes: parsed.notes || [], credit: creditFor({ firm, retailer: retailerLedgerName, amount: total, mayActOn }) };
  }

  return {
    createDraftFromText, createDraftsFromPastedChat, getDraft, listDrafts, listAudit,
    correctLine, setDraftRetailer, overrideLinePrice, submitDraft, discardDraft, previewText,
  };
}
