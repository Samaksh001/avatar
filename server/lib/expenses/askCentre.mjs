import { openMetaDb } from '../metaDbRuntime.mjs';
import { addComplaintRemark, FINISHED_COMPLAINT_STATUSES } from '../customerOperationsStore.mjs';
import { SERVICE_COMMON_FIRM } from '../serviceFirm.mjs';

let cached;
const db = () => (cached ||= openMetaDb());
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();
export const DEFAULT_ASK_NOTE = 'Office: please close this job in the service app, or write what is holding it up.';

export function askCentreToClose({ refs, note, by } = {}) {
  const list = [...new Set((Array.isArray(refs) ? refs : []).map(clean).filter(Boolean))].slice(0, 300);
  if (!list.length) throw new Error('No open job to note.');
  const text = clean(note) || DEFAULT_ASK_NOTE;
  if (text.length > 500) throw new Error('Keep the note under 500 letters.');
  const find = db().prepare('SELECT id, status FROM service_complaints WHERE firm = ? AND archived_at IS NULL AND (legacy_reference = ? OR reference = ?) ORDER BY id DESC LIMIT 1');
  const out = { ok: true, noted: 0, already: 0, closed: 0, notFound: [] };
  for (const ref of list) {
    const c = find.get(SERVICE_COMMON_FIRM, ref, ref);
    if (!c) { out.notFound.push(ref); continue; }
    if (FINISHED_COMPLAINT_STATUSES.includes(c.status)) { out.closed++; continue; }
    const r = addComplaintRemark({ firm: SERVICE_COMMON_FIRM, complaintId: c.id, note: text, author: clean(by) || 'Office', sourceChannel: 'office' });
    if (!r.ok) { out.notFound.push(ref); continue; }
    if (r.unchanged) out.already++; else out.noted++;
  }
  return out;
}
