import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
assertTestEnvironment();
import * as Ops from './customerOperationsStore.mjs';
import * as Rep from './replacementCompany.mjs';
import { SERVICE_COMMON_FIRM } from './serviceFirm.mjs';
import { lastBilledRate } from './lastBilledRate.mjs';

let failed = 0;
const check = (label, value) => { if (!value) { failed++; console.error(`FAIL ${label}`); } else console.log(`PASS ${label}`); };
Ops.initialize();
const run = `T${Date.now()}`;

const firm = SERVICE_COMMON_FIRM;
const alphaCase = Ops.createReplacementCase({ firm, customerName: `Alpha shop ${run}`, requestedItemName: 'Bulb', reason: 'test', author: 'test' });
const betaCase = Ops.createReplacementCase({ firm, customerName: `BETA shop ${run}`, requestedItemName: 'Fan', reason: 'test', author: 'test' });
const betaBundle = Ops.createReplacementBundle({ firm, replacementId: betaCase.id, code: `C${run.slice(-6)}`, partyName: 'BETA shop', author: 'test' });
check('cases and a parcel are created', alphaCase.ok && betaCase.ok && betaBundle.ok);
Rep.setCaseCompany(betaCase.id, 'Beta Pipes');
const all = Ops.listReplacementCases(firm).rows;
const onBeta = Rep.keepCompany(all, 'Beta Pipes', 'case').map((r) => r.id);
const onAlpha = Rep.keepCompany(all, 'Alpha Electricals From 15-Sep', 'case').map((r) => r.id);
check('BETA page shows the BETA case only', onBeta.includes(betaCase.id) && !onBeta.includes(alphaCase.id));
check('Alpha page shows the unowned case, not the BETA one', onAlpha.includes(alphaCase.id) && !onAlpha.includes(betaCase.id));
check('the case\'s parcel moved with it', Rep.keepCompany(Ops.listReplacementBundles(firm).rows, 'Beta Pipes', 'bundle').some((b) => b.id === betaBundle.id));
check('a later BETA split is the same company', Rep.keepCompany(all, 'Beta Pipes From 1-Nov', 'case').some((r) => r.id === betaCase.id));
check('All firms keeps both and tags each', (() => { const both = Rep.keepCompany(all, '__combined__', 'case'); const s = both.find((r) => r.id === betaCase.id); return both.some((r) => r.id === alphaCase.id) && s?.company_family === 'beta pipes'; })());
Rep.setCaseCompany(betaCase.id, 'Alpha Electricals From 15-Sep');
check('a case can be moved back', Rep.keepCompany(Ops.listReplacementCases(firm).rows, 'Alpha Electricals From 15-Sep', 'case').some((r) => r.id === betaCase.id));
check('the owner id is the phone company id', Rep.ownerIdFor('Beta Pipes') === 'betademo2' && Rep.ownerIdFor('Alpha Electricals From 15-Sep') === 'alphademo2');

const sf = `Owner Fix Firm ${run}`;
const centre = Ops.createServiceCentre({ firm: sf, ledgerName: `Fix Centre ${run}`, ledgerKey: `fix-centre-${run}`, author: 'test' });
const spare = Ops.upsertSpare({ firm: sf, itemName: `Capacitor ${run}`, itemCode: `CAP-${run}`, unitValue: 40, author: 'test' });
check('set fresh and used counts at a centre', Ops.setStockCount({ firm: sf, serviceCentreId: centre.id, spareId: spare.id, fresh: 3, used: 2, author: 'test' }).ok);
const stock = () => Ops.listSpareStock(sf).rows.find((r) => r.spare_id === spare.id && r.service_centre_id === centre.id);
check('counts saved as typed', stock().quantity === 3 && stock().used_quantity === 2);
check('a count below zero is refused', !Ops.setStockCount({ firm: sf, serviceCentreId: centre.id, spareId: spare.id, fresh: -1, author: 'test' }).ok);
const job = Ops.createComplaint({ firm: sf, customerName: 'Customer', productName: 'Fan', issueText: 'Not running', serviceCentreId: centre.id, happyCode: '1357', author: 'test' });
Ops.transitionComplaint({ firm: sf, complaintId: job.id, status: 'Assigned', author: 'test' });
const done = Ops.completeComplaint({ firm: sf, complaintId: job.id, happyCode: '1357', idempotencyKey: `fix-${run}`, spares: [{ spareId: spare.id, quantity: 1, bucket: 'fresh' }, { spareId: spare.id, quantity: 1, bucket: 'used' }], author: 'test' });
check('completes with one fresh and one used spare', done.ok && done.usedSpareLines === 2);
check('fresh and used stock both move', stock().quantity === 2 && stock().used_quantity === 2);
const job2 = Ops.createComplaint({ firm: sf, customerName: 'Customer 2', productName: 'Fan', issueText: 'Noise', serviceCentreId: centre.id, happyCode: '2468', author: 'test' });
Ops.transitionComplaint({ firm: sf, complaintId: job2.id, status: 'Assigned', author: 'test' });
const nf = `${sf} negative`, nc = Ops.createServiceCentre({ firm: nf, ledgerName: `Neg Centre ${run}`, ledgerKey: `neg-centre-${run}`, author: 'test' }), ns = Ops.upsertSpare({ firm: nf, itemName: `Capacitor neg ${run}`, unitValue: 40, author: 'test' });
const nj = Ops.createComplaint({ firm: nf, customerName: 'Customer 3', productName: 'Fan', issueText: 'Noise', serviceCentreId: nc.id, happyCode: '2468', author: 'test' });
Ops.transitionComplaint({ firm: nf, complaintId: nj.id, status: 'Assigned', author: 'test' });
{
  const short = Ops.completeComplaint({ firm: nf, complaintId: nj.id, happyCode: '2468', idempotencyKey: `fix2a-${run}`, spares: [{ spareId: ns.id, quantity: 5, bucket: 'used' }], author: 'test' });
  check('more spares than in stock: asks first, saves nothing', !short.ok && short.needsStockConfirm === true && Ops.listComplaints(nf).rows.find((r) => r.id === nj.id)?.status !== 'Closed');
}
check('after a yes, more used spares than in stock is allowed and goes negative', Ops.completeComplaint({ allowMinus: true, firm: nf, complaintId: nj.id, happyCode: '2468', idempotencyKey: `fix2-${run}`, spares: [{ spareId: ns.id, quantity: 5, bucket: 'used' }], author: 'test' }).ok && Ops.listSpareStock(nf).rows.find((r) => r.spare_id === ns.id)?.used_quantity === -5);
check('godown count sets central stock', Ops.setStockCount({ firm: sf, spareId: spare.id, fresh: 7, author: 'test' }).ok && Ops.listWarehouseStock(sf).rows.filter((r) => r.spare_id === spare.id).reduce((a, r) => a + r.quantity, 0) === 7);

const before = Ops.listComplaints(sf).rows.length;
const cleared = Ops.archiveFinishedComplaints({ firm: sf, author: 'test' });
check('finished complaints are cleared from the list', cleared.ok && cleared.deleted === 1 && Ops.listComplaints(sf).rows.length === before - 1);
check('an open complaint stays', Ops.listComplaints(sf).rows.some((r) => r.id === job2.id));
const bin = Ops.listArchivedComplaints({ firm: sf }).rows;
check('the clean-up is in Recently deleted, with who and which', bin.length === 1 && bin[0].batch === cleared.batch && bin[0].cases === 1 && bin[0].by === 'test' && bin[0].references.length === 1);
check('another time, or none, puts nothing back', !Ops.restoreArchivedComplaints({ firm: sf, batch: '2020-01-01T00:00:00.000Z', author: 'test' }).ok && !Ops.restoreArchivedComplaints({ firm: sf, batch: '', author: 'test' }).ok);
const back = Ops.restoreArchivedComplaints({ firm: sf, batch: cleared.batch, author: 'test' });
check('put back: the complaint is in the list again and the bin is empty', back.ok && back.restored === 1 && Ops.listComplaints(sf).rows.length === before && !Ops.listArchivedComplaints({ firm: sf }).rows.length);
const look = Ops.archiveFinishedComplaints({ firm: sf, dryRun: true });
check('the count before deleting also says how many the office has not closed', look.count === 1 && look.toClose === Ops.listComplaints(sf).rows.filter((r) => r.status === 'Resolved').length);

const wh = { items: [
  { cls: 'SALES', party: 'Shop A', name: 'Panel 15W', qty: 10, mag: 1500, rate: 160, date: '20261001', voucherNo: '1' },
  { cls: 'SALES', party: 'Shop A', name: 'Panel 15W', qty: 4, mag: 560, rate: 150, date: '20261105', voucherNo: '9' },
  { cls: 'SALES', party: 'Shop B', name: 'Panel 15W', qty: 2, mag: 300, rate: 150, date: '20261106', voucherNo: '10' },
  { cls: 'CREDIT_NOTE', party: 'Shop A', name: 'Panel 15W', qty: 1, mag: 999, rate: 999, date: '20261107', voucherNo: '11' },
] };
check('latest bill rate per shop (value / qty)', lastBilledRate(wh, 'shop a', 'panel 15w')?.rate === 140 && lastBilledRate(wh, 'Shop B', 'Panel 15W')?.rate === 150);
check('never billed: no rate', lastBilledRate(wh, 'Shop C', 'Panel 15W') === null);

console.log(failed ? `${failed} FAILED` : 'serviceOwnerFixes: all passed');
process.exit(failed ? 1 : 0);
