const iso = (ymd) => { const d = String(ymd || '').replace(/\D/g, '').slice(0, 8); return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export function datesBetween(from, to) {
  const out = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 864e5) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}

export function statusOf({ att, visits, tour }) {
  if (att || visits.length) return 'present';
  if (tour?.source === 'office' || tour?.source === 'sheet') {
    if (tour.kind === 'absent') return 'absent';
    if (tour.kind === 'off' || tour.kind === 'holiday') return 'off';
    if (tour.kind === 'office') return 'office';
    if (tour.kind === 'tour' || tour.kind === 'local') return 'present';
  }
  if (tour?.source === 'visits') return 'orders';
  if (tour?.kind === 'off' || tour?.kind === 'holiday') return 'off';
  return 'unmarked';
}

export function dayView({ from, to, today, people, attendance, visits, townOf = () => '', withPay = true }) {
  const attBy = new Map(attendance.filter((a) => a.check_in_time).map((a) => [`${a.user_id}|${iso(a.date)}`, a]));
  const visBy = new Map();
  for (const v of visits) { const k = `${v.user_id}|${iso(v.visit_date)}`; const l = visBy.get(k) || []; l.push(v); visBy.set(k, l); }
  const days = datesBetween(from, to > today ? today : to).reverse().map((date) => {
    const list = people.map((p) => {
      const att = p.userId ? attBy.get(`${p.userId}|${date}`) : null;
      const mine = (p.userId ? visBy.get(`${p.userId}|${date}`) || [] : [])
        .sort((a, b) => String(a.time_in || a.created_at).localeCompare(String(b.time_in || b.created_at)));
      const tour = p.rows.get(date) || null;
      const status = statusOf({ att, visits: mine, tour });
      const worked = status === 'present' || status === 'orders' || status === 'office';
      const kindTown = tour && (tour.kind === 'tour' || tour.kind === 'local' || tour.kind === 'office') ? tour.town : '';
      const towns = worked ? p.cities?.get(date) || [] : [];
      const typed = tour && (tour.source === 'office' || tour.source === 'sheet') && tour.kind !== 'local' ? kindTown : '';
      const city = typed || towns[0] || (tour?.source === 'visits' ? '' : kindTown);
      const ends = mine.map((v) => v.time_out).filter(Boolean).sort();
      const row = {
        key: p.key, userId: p.userId || null, name: p.name, company: p.company || '', status,
        fromVisits: !!att?.from_visits, noLogin: !p.userId,
        inTime: att?.check_in_time || null, outTime: att?.check_out_time || null, minutes: att?.total_minutes || 0,
        lastShopLeft: ends[ends.length - 1] || null,
        lateMinutes: att?.late_minutes || 0, earlyMinutes: att?.early_checkout_minutes || 0,
        inLat: att?.check_in_lat ?? null, inLng: att?.check_in_lng ?? null, outLat: att?.check_out_lat ?? null, outLng: att?.check_out_lng ?? null,
        note: att && !att.from_visits ? att.note || '' : '',
        city: worked ? city : '', otherCities: towns.filter((t) => t.toLowerCase() !== city.toLowerCase()),
        cityFrom: worked && kindTown ? tour.source : '',
        fareTown: worked && kindTown && kindTown.toLowerCase() !== city.toLowerCase() ? kindTown : '',
        shops: new Set(mine.map((v) => `${v.firm}|${v.retailer_ledger_name}`)).size, visits: mine.length,
        orders: mine.filter((v) => v.order_created).length,
        list: mine.map((v) => ({
          id: v.id, firm: v.firm, shop: v.retailer_ledger_name, city: townOf(v.firm, v.retailer_ledger_name),
          timeIn: v.time_in || v.created_at, timeOut: v.time_out, minutes: v.duration_minutes, order: !!v.order_created,
          reason: v.no_order_reason || '', note: v.note || '', flag: v.review_flag || '',
        })),
      };
      if (withPay) {
        const pays = worked && tour;
        Object.assign(row, { ta: pays ? tour.ta : 0, hotel: pays ? tour.hotel : 0, da: pays ? tour.da : 0, total: pays ? tour.total : 0 });
        row.fare = !worked || !kindTown || tour.kind === 'office' ? '' : !p.fareCount && !tour.total ? 'no-list' : tour.unpriced ? 'not-listed' : '';
      }
      return row;
    });
    const at = (...s) => list.filter((r) => s.includes(r.status)).length;
    const totals = {
      present: at('present', 'orders', 'office'), fromVisits: list.filter((r) => r.fromVisits).length,
      unmarked: at('unmarked'), absent: at('absent'), off: at('off'),
      visits: list.reduce((n, r) => n + r.visits, 0), orders: list.reduce((n, r) => n + r.orders, 0),
    };
    if (withPay) for (const k of ['ta', 'hotel', 'da', 'total']) totals[k] = r2(list.reduce((n, r) => n + r[k], 0));
    const rank = { present: 0, orders: 1, office: 2, unmarked: 3, absent: 4, off: 5 };
    list.sort((a, b) => rank[a.status] - rank[b.status] || a.name.localeCompare(b.name));
    return { date, dow: DOW[new Date(`${date}T00:00:00Z`).getUTCDay()], today: date === today, totals, people: list };
  });
  return { from, to, today, seePay: withPay, days };
}
