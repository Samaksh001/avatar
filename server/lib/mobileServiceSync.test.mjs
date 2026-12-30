import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { processMobileSyncBatch } from '../../cloud/native/src/mobileSyncAdapter.mjs';
import { withScopedMetaDb } from './metaDbRuntime.mjs';
import * as CustomerOps from './customerOperationsStore.mjs';

const database=new Database(':memory:'),firm='service-mobile-test',actor={id:'phone-1',name:'centre-user',role:'member'};
const inScope=(fn)=>withScopedMetaDb(database,fn);
const batch=(item)=>processMobileSyncBatch({database,actor,body:{firm,items:[item]}}).results[0];
let passed=0;
const check=(label,fn)=>{fn();passed+=1;console.log(`ok - ${label}`);};

const centre=inScope(()=>CustomerOps.createServiceCentre({firm,ledgerName:'Mobile Centre',ledgerKey:'mobile-centre',author:'test'}));
const spare=inScope(()=>CustomerOps.upsertSpare({firm,itemName:'Mobile Motor',itemCode:'MOBILE-MOTOR',unitValue:50,author:'test'}));
inScope(()=>CustomerOps.adjustSpareStock({firm,serviceCentreId:centre.id,spareId:spare.id,quantityDelta:4,author:'test'}));
inScope(()=>CustomerOps.adjustWarehouseStock({firm,spareId:spare.id,quantityDelta:3,author:'test'}));
database.prepare('INSERT INTO service_legacy_identity_map (firm,entity_type,legacy_id,canonical_id,created_at) VALUES (?,?,?,?,?)').run(firm,'service_centre','701',centre.id,new Date().toISOString());
database.prepare('INSERT INTO service_legacy_identity_map (firm,entity_type,legacy_id,canonical_id,created_at) VALUES (?,?,?,?,?)').run(firm,'service_spare','801',spare.id,new Date().toISOString());

const createItem={idempotencyKey:'service-ticket:901',entityType:'service_ticket_create',payload:{localId:901,customerName:'Mobile Customer',issueDetails:'Motor failed',productModel:'Test model',serviceCentreLocalId:701,happyCode:'2468'}};
let complaintId;
check('mobile ticket create resolves the migrated service centre and stores a server-verifiable code',()=>{
  const result=batch(createItem);assert.equal(result.status,'Synced',result.error);
  const row=inScope(()=>CustomerOps.listComplaints(firm).rows[0]);complaintId=row.id;assert.equal(row.service_centre_id,centre.id);
  const {happy_code_hash:hash}=database.prepare('SELECT happy_code_hash FROM service_complaints WHERE id=?').get(row.id);assert.ok(hash);assert.equal(hash.includes('2468'),false);
  assert.equal('happy_code_hash' in row,false); 
});
check('mobile ticket create replay is an exactly-once conflict',()=>assert.equal(batch(createItem).status,'Conflict'));
check('mobile status update resolves the ticket ledger',()=>assert.equal(batch({idempotencyKey:'service-ticket-status:901:1',entityType:'service_ticket_status',payload:{localId:901,status:'Assigned'}}).status,'Synced'));

const completionKey='service-ticket-complete:901:2';
check('a wrong Happy Code is rejected and remains retryable without stock movement',()=>{
  const result=batch({idempotencyKey:completionKey,entityType:'service_complaint_complete',payload:{localId:901,happyCode:'0000',spares:[{spareLocalId:801,quantity:2}]}});assert.equal(result.status,'Failed');assert.equal(inScope(()=>CustomerOps.listSpareStock(firm).rows[0].quantity),4);
});
check('the same pending completion succeeds after correcting the code',()=>{
  const result=batch({idempotencyKey:completionKey,entityType:'service_complaint_complete',payload:{localId:901,happyCode:'2468',serviceRemarks:'Repaired',spares:[{spareLocalId:801,quantity:2}]}});assert.equal(result.status,'Synced',result.error);assert.equal(inScope(()=>CustomerOps.listSpareStock(firm).rows[0].quantity),2);assert.equal(inScope(()=>CustomerOps.listServiceCentreLedger(firm,centre.id).rows.length),1); 
});
check('completion replay cannot consume stock or ledger twice',()=>{
  assert.equal(batch({idempotencyKey:completionKey,entityType:'service_complaint_complete',payload:{localId:901,happyCode:'2468',spares:[{spareLocalId:801,quantity:2}]}}).status,'Conflict');assert.equal(inScope(()=>CustomerOps.listSpareStock(firm).rows[0].quantity),2);assert.equal(inScope(()=>CustomerOps.listServiceCentreLedger(firm,centre.id).rows.length),1); 
});

const requestItem={idempotencyKey:'service-spare-request:1001',entityType:'service_spare_request_create',payload:{localId:1001,serviceCentreLocalId:701,spareLocalId:801,quantity:2,urgency:'URGENT',reason:'Needed for assigned work'}};
let requestId;
check('mobile spare request resolves migrated catalogue identities',()=>{const result=batch(requestItem);assert.equal(result.status,'Synced',result.error);const row=inScope(()=>CustomerOps.listSpareRequests(firm).rows[0]);requestId=row.id;assert.equal(row.service_centre_id,centre.id);assert.equal(row.spare_id,spare.id);assert.equal(row.quantity,2);});
check('mobile spare request replay is exactly once',()=>{assert.equal(batch(requestItem).status,'Conflict');assert.equal(inScope(()=>CustomerOps.listSpareRequests(firm).rows.length),1);});
check('admin dispatch plus centre receipt adds stock only on receipt',()=>{assert.equal(inScope(()=>CustomerOps.transitionSpareRequest({firm,requestId,status:'Approved',author:'admin'})).ok,true);assert.equal(inScope(()=>CustomerOps.transitionSpareRequest({firm,requestId,status:'Dispatched',author:'admin'})).ok,true);assert.equal(inScope(()=>CustomerOps.listSpareStock(firm).rows[0].quantity),2);assert.equal(inScope(()=>CustomerOps.transitionSpareRequest({firm,requestId,status:'Received',author:'centre'})).ok,true);assert.equal(inScope(()=>CustomerOps.listSpareStock(firm).rows[0].quantity),4);});

console.log(`\n${passed}/${passed} mobile service sync checks passed`);
