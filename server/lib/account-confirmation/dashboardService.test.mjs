import { assertTestEnvironment } from '../testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Dashboard from './dashboardService.mjs';
import * as Store from './accountConfirmationStore.mjs';
import * as Assignment from '../retailerAssignment.mjs';
import * as Iam from '../iamStore.mjs';
import * as Snapshot from './statementSnapshotService.mjs';
import * as Portal from './publicPortal.mjs';
import { givePhonesToShops } from '../testShopPhones.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

const FIRM = 'Alpha Electricals Testing';
givePhonesToShops(500, FIRM);
const assignedCandidates = Assignment.resolveAssignments({ firm: FIRM }).filter((a) => a.assignedSalesmanUserId != null);
const unassignedCandidates = Assignment.resolveAssignments({ firm: FIRM }).filter((a) => a.assignedSalesmanUserId == null);
check('found real, assigned retailers to test against', assignedCandidates.length > 0, assignedCandidates.length);
if (!assignedCandidates.length) { console.log(`\ndashboardService: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }

async function createTestRequest(retailerLedgerName) {
  const snap = await Snapshot.generateSnapshot({ firm: FIRM, retailerLedgerName, generatedBy: 'test', forceStale: true, staleOverrideReason: 'dashboardService test' });
  if (!snap.ok) return null;
  const invite = Portal.createInvitation({ firm: FIRM, retailerLedgerName, snapshotId: snap.snapshotId, createdBy: 'test' });
  return invite.ok ? invite.requestId : null;
}

async function createTestRequestFromCandidates(candidates) {
  for (const c of candidates.slice(0, 20)) {
    const requestId = await createTestRequest(c.retailerLedgerName);
    if (requestId) return { requestId, candidate: c };
  }
  return { requestId: null, candidate: null };
}

async function main() {
  const { requestId, candidate: assigned } = await createTestRequestFromCandidates(assignedCandidates);
  check('created a real test request for an assigned retailer', !!requestId, { triedCount: Math.min(20, assignedCandidates.length) });
  if (!assigned) { console.log(`\ndashboardService: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0); }
  const salesman = Iam.getUser(assigned.assignedSalesmanUserId);
  check('the assigned salesman resolves to a real user', !!salesman, assigned.assignedSalesmanUserId);

  console.log('\ndashboardService: enrichWithSalesman attaches the REAL assignment, not a stub');
  {
    const rows = Store.listLatestRequestPerRetailer(FIRM);
    const enriched = Dashboard.enrichWithSalesman(rows, FIRM);
    const row = enriched.find((r) => r.retailer_ledger_name === assigned.retailerLedgerName);
    check('the enriched row exists', !!row, row);
    check('salesmanUserId matches the real resolved assignment', row?.salesmanUserId === assigned.assignedSalesmanUserId, { expected: assigned.assignedSalesmanUserId, got: row?.salesmanUserId });
    check('salesmanName matches the real user\'s name', row?.salesmanName === salesman.name, { expected: salesman.name, got: row?.salesmanName });
  }

  console.log('\ndashboardService: a genuinely unassigned retailer shows salesmanUserId:null, never hidden or omitted');
  if (unassignedCandidates.length) {
    const { requestId: reqId2, candidate: unassignedRow } = await createTestRequestFromCandidates(unassignedCandidates);
    if (reqId2) {
      const rows = Store.listLatestRequestPerRetailer(FIRM);
      const enriched = Dashboard.enrichWithSalesman(rows, FIRM);
      const row = enriched.find((r) => r.retailer_ledger_name === unassignedRow.retailerLedgerName);
      check('unassigned retailer row is present (not silently dropped)', !!row, row);
      check('salesmanUserId is explicitly null (not fabricated, not omitted)', row && row.salesmanUserId === null, row?.salesmanUserId);
    } else {
      check('could create a test request for an unassigned retailer', false, { triedCount: Math.min(20, unassignedCandidates.length) });
    }
  } else {
    console.log('  (skipped -- no unassigned retailer found in this firm to test against)');
  }

  console.log('\ndashboardService: listDashboardRequests SERVER-SIDE scopes a restricted Salesman to only their own rows (not a client-side-only filter)');
  {
    const restrictedUser = { id: salesman.id, role: 'Salesman' };
    const scoped = Dashboard.listDashboardRequests({ firm: FIRM, user: restrictedUser });
    check('the assigned retailer\'s row IS included for their own salesman', scoped.some((r) => r.retailer_ledger_name === assigned.retailerLedgerName), scoped.length);
    const othersRows = scoped.filter((r) => r.salesmanUserId != null && r.salesmanUserId !== salesman.id);
    check('NO row belonging to a DIFFERENT salesman leaked through', othersRows.length === 0, othersRows);

    const adminUser = { id: 999999, role: 'Admin' };
    const unrestricted = Dashboard.listDashboardRequests({ firm: FIRM, user: adminUser });
    check('an unrestricted (Admin) user sees at least as many rows as the restricted salesman', unrestricted.length >= scoped.length, { unrestricted: unrestricted.length, scoped: scoped.length });
  }

  console.log('\ndashboardService: listSalesmenForFirm scoping');
  {
    const forAdmin = Dashboard.listSalesmenForFirm(FIRM, { id: 999999, role: 'Admin' });
    check('admin sees the real assigned salesman in the dropdown options', forAdmin.some((s) => s.id === salesman.id), forAdmin.map((s) => s.id));

    const forRestricted = Dashboard.listSalesmenForFirm(FIRM, { id: salesman.id, role: 'Salesman' });
    check('a restricted Salesman only sees themself in their own dropdown', forRestricted.length === 1 && forRestricted[0].id === salesman.id, forRestricted);
  }

  console.log(`\ndashboardService: ${pass} passed, ${fails.length} failed`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((err) => { console.error('dashboardService test crashed:', err); process.exit(1); });
