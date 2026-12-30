import { openMetaDb } from './metaDbRuntime.mjs';
import { companyTag } from './companyFamily.mjs';
import { notificationsMuted } from './notificationScope.mjs';

const KEY_EVENTS = 'service.notifier.lastEventId';
const KEY_REQUESTS = 'service.notifier.lastSpareRequestId';

const isTable = (db, name) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name);
function ensure(db) { db.exec('CREATE TABLE IF NOT EXISTS service_notifier_state (key TEXT PRIMARY KEY, value INTEGER NOT NULL)'); }
const read = (db, key) => db.prepare('SELECT value FROM service_notifier_state WHERE key = ?').get(key)?.value;
const write = (db, key, value) => db.prepare('INSERT INTO service_notifier_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, Number(value) || 0);

const FINISHED = new Set(['Closed', 'Resolved']);

export function noticeForEvent(ev) {
  const ref = ev.legacy_reference || ev.reference || `#${ev.complaint_id}`;
  const own = String(ev.company_name || '');
  const company = ev.retailer_ledger_name ? companyTag(own || ev.firm) : '';
  const firm = own && !notificationsMuted(own) ? { firm: own } : {};
  const who = [company && `${company} shop`, ev.customer_name, ev.product_name].filter(Boolean).join(' · ');
  const centre = ev.centre_name ? ` — ${ev.centre_name}` : '';
  if (ev.event_type === 'created') return { title: `New complaint ${ref}`, message: `${who || 'Complaint'}${centre}`, priority: 'Normal', ...firm };
  if (ev.event_type === 'centre_returned') return { title: `Complaint ${ref} sent back by the centre`, message: `${who}${ev.note ? ` — ${ev.note}` : ''}`, priority: 'High', ...firm };
  if (FINISHED.has(String(ev.to_status || '')) && !FINISHED.has(String(ev.from_status || ''))) return { title: `Complaint ${ref} completed`, message: `${who}${centre}`, priority: 'Normal', ...firm };
  return null;
}

export function runServiceNotifier({ db = openMetaDb(), notify, limit = 200, companyOf = (r) => r.company || '' } = {}) {
  if (typeof notify !== 'function' || !isTable(db, 'complaint_events') || !isTable(db, 'service_complaints')) return { sent: 0 };
  ensure(db);
  let sent = 0;
  const lastEvent = read(db, KEY_EVENTS);
  const maxEvent = db.prepare('SELECT COALESCE(MAX(id), 0) n FROM complaint_events').get().n;
  if (lastEvent == null) write(db, KEY_EVENTS, maxEvent);
  else if (maxEvent > lastEvent) {
    const hasCompany = !!db.prepare("SELECT 1 FROM pragma_table_info('service_complaints') WHERE name = 'company'").get();
    const rows = db.prepare(`SELECT e.id, e.complaint_id, e.event_type, e.from_status, e.to_status, e.note,
        c.reference, c.legacy_reference, c.customer_name, c.product_name, c.firm, ${hasCompany ? 'c.company' : 'NULL AS company'}, c.retailer_ledger_name, s.ledger_name AS centre_name
      FROM complaint_events e JOIN service_complaints c ON c.id = e.complaint_id
      LEFT JOIN service_centres s ON s.id = c.service_centre_id
      WHERE e.id > ? ORDER BY e.id LIMIT ?`).all(lastEvent, limit);
    let seen = lastEvent;
    for (const ev of rows) {
      seen = ev.id;
      let own = ''; try { own = ev.retailer_ledger_name ? companyOf(ev) || '' : ''; } catch { own = ev.company || ''; }
      const n = noticeForEvent({ ...ev, company_name: own });
      if (!n) continue;
      notify({ roleTarget: 'Admin', module: 'Service', entityType: 'complaint', entityId: ev.complaint_id, ...n });
      sent += 1;
    }
    write(db, KEY_EVENTS, rows.length < limit ? maxEvent : seen);
  }
  if (isTable(db, 'service_spare_requests')) {
    const lastReq = read(db, KEY_REQUESTS);
    const maxReq = db.prepare('SELECT COALESCE(MAX(id), 0) n FROM service_spare_requests').get().n;
    if (lastReq == null) write(db, KEY_REQUESTS, maxReq);
    else if (maxReq > lastReq) {
      const rows = db.prepare(`SELECT r.id, r.quantity, r.urgency, p.item_name, s.ledger_name AS centre_name
        FROM service_spare_requests r LEFT JOIN service_spares p ON p.id = r.spare_id
        LEFT JOIN service_centres s ON s.id = r.service_centre_id
        WHERE r.id > ? AND r.status = 'Requested' ORDER BY r.id LIMIT ?`).all(lastReq, limit);
      for (const r of rows) {
        notify({ roleTarget: 'Admin', module: 'Service', entityType: 'spare_request', entityId: r.id,
          title: `Spare asked for: ${r.item_name || 'a spare'} × ${Number(r.quantity) || 0}`,
          message: `${r.centre_name || 'A service centre'}${r.urgency === 'Urgent' ? ' — urgent' : ''}`,
          priority: r.urgency === 'Urgent' ? 'High' : 'Normal' });
        sent += 1;
      }
      write(db, KEY_REQUESTS, maxReq);
    }
  }
  return { sent };
}
