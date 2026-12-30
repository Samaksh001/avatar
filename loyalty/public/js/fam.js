// Shared pieces of the electrician app screens (no side effects).
import { rupees, dayText, timeText, sameDay } from './app.js';

// One scan row: chip, words and amount. Holds always say why and the day they free (loyalty rule).
export function scanState(h, t) {
  const when = sameDay(h.created_at) ? timeText(h.created_at) : dayText(h.created_at);
  const amt = rupees(h.amount);
  switch (h.status) {
    case 'available': return { chip: t.added, tone: 'ok', when, amt: `+${amt}`, amtTone: 'ok' };
    case 'pending': return { chip: t.added, tone: 'ok', when: h.release_at ? `${when} · ${t.readyOn(dayText(h.release_at, true))}` : when, amt: `+${amt}`, amtTone: 'ok' };
    case 'held': case 'waiting': return { chip: t.hold, tone: 'warn', why: true, when: [h.reason, h.release_at ? t.frees(dayText(h.release_at)) : h.reason ? '' : t.freesSale].filter(Boolean).join(' · '), amt, amtTone: 'warn' };
    case 'requested': return { chip: t.asked, tone: 'paid', when, amt, amtTone: '' };
    case 'paid': return { chip: t.paid, tone: 'paid', when, amt: `+${amt}`, amtTone: '' };
    case 'gift': return { chip: t.gift, tone: 'quiet', when, amt, amtTone: '' };
    default: return { chip: t.stopped, tone: 'quiet', why: !!h.reason, when: [when, h.reason].filter(Boolean).join(' · '), amt, amtTone: '' };
  }
}
