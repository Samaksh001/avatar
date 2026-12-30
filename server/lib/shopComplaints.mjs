import * as CustomerOps from './customerOperationsStore.mjs';
import * as Iam from './iamDirectory.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { normName } from './util.mjs';
import { stageOf, finishedReplacements } from './serviceCounts.mjs';

const STAGE_WORDS = { notSent: 'Waiting for the office', atCentre: 'At the service centre', toClose: 'Done, to be closed', closed: 'Closed', stopped: 'Stopped' };

export function shopComplaints(ledger) {
  const mine = normName(ledger || '');
  if (!mine) return { ok: true, complaints: [], replacements: [], open: 0 };
  const ofShop = (row) => normName(row.retailer_ledger_name || row.customer_name || '') === mine;
  const complaints = (CustomerOps.listComplaints(SERVICE_COMMON_FIRM, { ofShop }).rows || [])
    .filter(ofShop)
    .map((c) => {
      const stage = stageOf(c.status);
      return {
        id: c.id, reference: c.legacy_reference || c.reference, product: c.product_name || '', problem: String(c.issue_text || '').slice(0, 300),
        warranty: /^Warranty claim:/i.test(c.issue_text || ''), status: c.status, stage: STAGE_WORDS[stage], open: ['notSent', 'atCentre', 'toClose'].includes(stage),
        centre: c.service_centre_name || '', date: String(c.created_at || ''), updated: String(c.updated_at || ''),
        suspected: c.suspected_issue || '', priority: c.priority || '', warrantyStatus: c.warranty_status || '',
      };
    });
  const cases = (CustomerOps.listReplacementCases(SERVICE_COMMON_FIRM).rows || []).filter(ofShop);
  const finished = cases.length ? finishedReplacements(cases, CustomerOps.listReplacementBundles(SERVICE_COMMON_FIRM).rows) : new Set();
  const replacements = cases
    .map((r) => ({
      id: r.id, reference: r.reference, product: r.replacement_item_name || r.requested_item_name || '', quantity: Number(r.approved_quantity ?? r.requested_quantity ?? 1) || 1,
      status: r.status, open: !finished.has(Number(r.id)), complaint: r.complaint_reference || '', date: String(r.created_at || ''), updated: String(r.updated_at || ''),
      reason: r.reason || '', review: Number(r.review_required) === 1,
    }));
  const byOpen = (a, b) => Number(b.open) - Number(a.open) || String(b.updated).localeCompare(String(a.updated));
  complaints.sort(byOpen); replacements.sort(byOpen);
  return { ok: true, complaints: complaints.slice(0, 200), replacements: replacements.slice(0, 200), open: complaints.filter((c) => c.open).length + replacements.filter((r) => r.open).length };
}

export function tellSalesmanOfComplaint({ firm, salesman, ledger, reference, product, problem, warranty, complaintId }) {
  if (!salesman) return 0;
  const users = new Set();
  try {
    for (const p of Iam.listSalesmanProfiles()) {
      if (p.active && p.userId && normName(p.linkedLedgerGroup || p.salesmanName || '') === normName(salesman)) users.add(p.userId);
    }
    for (const userId of users) {
      Iam.notify({ userId, firm, module: 'Complaints', party: ledger, title: `${warranty ? 'Warranty claim' : 'Complaint'} from your shop ${ledger}`,
        message: `${reference}: ${product}: ${String(problem || '').slice(0, 160)}. See it on the shop page.`, entityType: 'complaint', entityId: complaintId, priority: warranty ? 'High' : 'Normal' });
    }
  } catch {  }
  return users.size;
}
