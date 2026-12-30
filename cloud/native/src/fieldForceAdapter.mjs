import * as FieldForce from '../../../server/lib/fieldForce.mjs';
import { withScopedMetaDb } from '../../../server/lib/metaDbRuntime.mjs';
import { actorHasCapability, resolveLegacyActor } from './legacyPermissionBridge.mjs';
import { encodeShardId } from './shardIdCodec.mjs';
function resolveFieldForceUserId(actor) {
  const legacy = resolveLegacyActor(actor);
  const userId = legacy ? legacy.id : String(actor?.id || '');
  if (!userId) throw new Error('Authenticated user identifier required');
  return userId;
}
const READ=new Set(['/api/field-force/overview','/api/field-force/attendance','/api/field-force/attendance/today','/api/field-force/visits','/api/field-force/visit-reasons','/api/field-force/settings','/api/field-force/audit-log']);
export const isFieldForceReadPath=(pathname)=>READ.has(pathname);export const isFieldForceWritePath=(pathname)=>new Set(['/api/field-force/check-in','/api/field-force/check-out','/api/field-force/visits/start','/api/field-force/settings']).has(pathname)||/^\/api\/field-force\/visits\/\d+\/(end|review)$/.test(pathname);
const firm=(v)=>{v=String(v||'').trim();if(!v||v==='__combined__')throw new Error('A single firm is required.');return v;};const id=(v)=>{const n=Number(v);if(!Number.isInteger(n)||n<1)throw new Error('Invalid visit identifier');return n;};
export function queryFieldForceRead({database,url,actor,shardId}) {if(!isFieldForceReadPath(url.pathname))return undefined;if(url.pathname==='/api/field-force/attendance/today'){const userId=resolveFieldForceUserId(actor);return withScopedMetaDb(database,()=>({ok:true,attendance:FieldForce.myAttendanceToday(userId)}));}const company=firm(url.searchParams.get('firm'));return withScopedMetaDb(database,()=>{if(url.pathname==='/api/field-force/overview')return FieldForce.getOverview({firm:company});if(url.pathname==='/api/field-force/attendance')return {rows:FieldForce.listAttendance({month:url.searchParams.get('month')||undefined,date:url.searchParams.get('date')||undefined,salesman:url.searchParams.get('salesman')||undefined}).filter((row)=>row.firm===company)};
    if(url.pathname==='/api/field-force/visits'){const rows=FieldForce.listVisits({firm:company,flagOnly:url.searchParams.get('flagOnly')==='1',retailer:url.searchParams.get('retailer')||undefined,salesman:url.searchParams.get('salesman')||undefined,month:url.searchParams.get('month')||undefined});if(shardId)for(const row of rows)if(row?.id!=null)row.id=encodeShardId(shardId,row.id);return {rows};}
    if(url.pathname==='/api/field-force/visit-reasons')return FieldForce.VISIT_REASONS;if(url.pathname==='/api/field-force/settings')return FieldForce.getSettings();return {rows:FieldForce.listAudit(Number(url.searchParams.get('limit')||300)).filter((row)=>row.firm===company)};});}
export function queryFieldForceWrite({database,pathname,body,actor}) {if(!isFieldForceWritePath(pathname))return undefined;const company=firm(body?.firm);const userId=resolveFieldForceUserId(actor);const author=String(actor?.name||actor?.email||'cloud-user').slice(0,160);return withScopedMetaDb(database,()=>{if(pathname==='/api/field-force/check-in')return FieldForce.checkIn({userId,userName:author,firm:company,lat:body?.lat,lng:body?.lng,note:body?.note,clientAt:body?.clientAt,clientDate:body?.clientDate});if(pathname==='/api/field-force/check-out')return FieldForce.checkOut({userId,lat:body?.lat,lng:body?.lng,clientAt:body?.clientAt,clientDate:body?.clientDate});if(pathname==='/api/field-force/visits/start')return FieldForce.startVisit({firm:company,retailerLedgerName:body?.retailerLedgerName,userId,userName:author,lat:body?.lat,lng:body?.lng,accuracy:body?.accuracy,note:body?.note,clientStartedAt:body?.clientStartedAt,clientVisitDate:body?.clientVisitDate});if(pathname==='/api/field-force/settings'){if(!actorHasCapability(actor,'manageUsers'))throw new Error('Not permitted');return FieldForce.saveSettings({...body,author});}const match=pathname.match(/^\/api\/field-force\/visits\/(\d+)\/(end|review)$/);const visitId=id(match[1]);const visit=FieldForce.getVisit(visitId);if(!visit||visit.firm!==company)throw new Error('Visit is outside the requested company');if(match[2]==='review'){if(!actorHasCapability(actor,'manageUsers'))throw new Error('Not permitted');return FieldForce.reviewVisit(visitId,{status:body?.status,author});}
    const ended=FieldForce.endVisit(visitId,{orderCreated:body?.orderCreated,orderRef:body?.orderRef,noOrderReason:body?.noOrderReason,longVisitReason:body?.longVisitReason,locationMismatchReason:body?.locationMismatchReason,note:body?.note,author,clientEndedAt:body?.clientEndedAt,endAccuracy:body?.endAccuracy});
    if(ended?.ok&&body?.photoPath)return FieldForce.setVisitPhotoPath(visitId,body.photoPath);
    return ended;});}

export function getVisitPhotoRecord({database,visitId,company}) {
  return withScopedMetaDb(database,()=>{
    const visit=FieldForce.getVisit(visitId);
    if(!visit||visit.firm!==company)return null;
    return visit;
  });
}