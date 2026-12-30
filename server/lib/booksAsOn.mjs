import { indiaYmdOf } from './util.mjs';

function syncDay(wh) {
  const at = wh?.lastSyncedAt;
  if (at) {
    const s = String(at).trim();
    const iso = /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(s) ? s.replace(' ', 'T') + 'Z' : s;
    const d = indiaYmdOf(iso);
    if (/^\d{8}$/.test(d)) return { asOf: d, syncedAt: new Date(iso).toISOString() };
  }
  const v = String(wh?.voucherMaxDate || wh?.latestVoucherDate || '').replace(/\D/g, '').slice(0, 8);
  return { asOf: v.length === 8 ? v : '', syncedAt: null };
}

export function booksAsOn(whs = []) {
  const books = (whs || []).filter((wh) => wh && !wh.isPeriodView).map((wh) => ({ firm: wh.name, ...syncDay(wh) }));
  const dated = books.filter((b) => b.asOf);
  const stalest = dated.reduce((m, b) => (!m || b.asOf < m.asOf ? b : m), null);
  return { asOf: stalest?.asOf || '', syncedAt: stalest?.syncedAt || null, books, note: 'As on the last sync from Tally; the date box does not change it.' };
}

export function asOnFields(whs, query = {}) {
  const on = booksAsOn(whs);
  const asked = !!(String(query.from ?? '').trim() || String(query.to ?? '').trim());
  return { asOf: on.asOf, asOn: on, ...(asked ? { datesIgnored: true, datesNote: `Balances are as on the last sync (${on.asOf}); the dates picked do not change them.` } : {}) };
}
