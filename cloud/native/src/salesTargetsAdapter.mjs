import * as Targets from '../../../server/lib/salesTargets.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { withScopedWarehouse } from '../../../server/lib/warehouseRuntime.mjs';
import { actorHasCapability } from './legacyPermissionBridge.mjs';
const READ = new Set(['/api/sales-targets','/api/sales-targets/salesmen','/api/sales-targets/cities','/api/sales-targets/brands','/api/sales-targets/closed-periods']);
export function isSalesTargetReadPath(pathname) { return READ.has(pathname) || /^\/api\/sales-targets\/\d+\/(drilldown|reconcile|ledger-drilldown)$/.test(pathname); }
export function isSalesTargetWritePath(pathname) { return pathname === '/api/sales-targets' || pathname === '/api/sales-targets/periods/close' || pathname === '/api/sales-targets/periods/reopen' || pathname === '/api/sales-targets/sync-tally-ledger' || /^\/api\/sales-targets\/(?:\d+|\d+\/delete|\d+\/reconcile|ledger-events\/\d+\/replacement-link)$/.test(pathname); }
const firm = (value) => { const result=String(value||'').trim(); if(!result||result==='__combined__') throw new Error('A single firm is required.'); return result; };
const integer = (value) => { const result=Number(value); if(!Number.isInteger(result)||result<1) throw new Error('Invalid target identifier'); return result; };
export function querySalesTargetRead({ database, warehouse, url }) {
  if(!isSalesTargetReadPath(url.pathname)) return undefined; const company=firm(url.searchParams.get('firm'));
  return withScopedMetaDb(database,()=>{
    if(url.pathname==='/api/sales-targets') return withScopedWarehouse(warehouse,()=>Targets.listWithProgress({firm:company,scopeType:url.searchParams.get('scopeType')||undefined,metric:url.searchParams.get('metric')||undefined}));
    if(url.pathname==='/api/sales-targets/salesmen') return withScopedWarehouse(warehouse,()=>({rows:Targets.listSalesmen(company)}));
    if(url.pathname==='/api/sales-targets/cities') return withScopedWarehouse(warehouse,()=>({rows:Targets.listCities(company)}));
    if(url.pathname==='/api/sales-targets/brands') return withScopedWarehouse(warehouse,()=>({rows:Targets.listBrands(company)}));
    if(url.pathname==='/api/sales-targets/closed-periods') return Targets.listClosedPeriods(company);
    const [, id, action]=url.pathname.match(/^\/api\/sales-targets\/(\d+)\/(drilldown|reconcile|ledger-drilldown)$/);
    if(action==='drilldown') return withScopedWarehouse(warehouse,()=>Targets.getTargetDrilldown(integer(id)));
    if(action==='reconcile') return withScopedWarehouse(warehouse,()=>Targets.reconcileTargetLedger(integer(id),{apply:false}));
    return Targets.getTargetLedgerDrilldown(integer(id),{eventType:url.searchParams.get('eventType')||undefined,dateFrom:url.searchParams.get('dateFrom')||undefined,dateTo:url.searchParams.get('dateTo')||undefined,party:url.searchParams.get('party')||undefined,product:url.searchParams.get('product')||undefined,city:url.searchParams.get('city')||undefined,salesman:url.searchParams.get('salesman')||undefined});
  });
}
export function querySalesTargetWrite({ database, warehouse, pathname, body, actor }) {
  if(!isSalesTargetWritePath(pathname)) return undefined; const company=firm(body?.firm); const author=String(actor?.name||actor?.email||'cloud-user').slice(0,160);
  return withScopedMetaDb(database,()=>{
    if(!actorHasCapability(actor,'manageTargets'))throw new Error('Not permitted');
    if(pathname==='/api/sales-targets') return Targets.createTarget({...body,firm:company,setBy:author});
    if(pathname==='/api/sales-targets/periods/close') return Targets.closeTargetPeriod({...body,firm:company,closedBy:author});
    if(pathname==='/api/sales-targets/periods/reopen') return Targets.reopenTargetPeriod({...body,firm:company});
    if(pathname==='/api/sales-targets/sync-tally-ledger') return withScopedWarehouse(warehouse,()=>Targets.syncTallyLedgerEvents({firm:company}));
    const link=pathname.match(/^\/api\/sales-targets\/ledger-events\/(\d+)\/replacement-link$/); if(link) return Targets.linkReplacementReference(integer(link[1]),{replacementReference:body?.replacementReference,author});
    const target=pathname.match(/^\/api\/sales-targets\/(\d+)(?:\/(delete|reconcile))?$/); const id=integer(target[1]);
    if(target[2]==='delete') return Targets.deleteTarget(id,{author});
    if(target[2]==='reconcile') return withScopedWarehouse(warehouse,()=>Targets.reconcileTargetLedger(id,{apply:true,author}));
    return Targets.updateTarget(id,{...body,firm:company,author});
  });
}