import * as SyncControl from './syncControl.mjs';
import * as TallyExport from './tallyExport.mjs';
import * as Ollama from './ollamaAdapter.mjs';
import * as WhatsApp from './whatsappConnect.mjs';
import * as OtpService from './account-confirmation/otpService.mjs';
import * as CampaignDelivery from './account-confirmation/campaignDelivery.mjs';

const fail=(error,code='LOCAL_ACTION_FAILED')=>({ok:false,error,code});
const result=(response,details={})=>{const status=Number(response?.status||500),body=response?.body||{};if(status>=200&&status<300&&body.ok!==false)return{...body,ok:true,status,...details};return fail(String(body.error||body.message||`Local service returned HTTP ${status}`),'LOCAL_SERVICE_REJECTED');};
const waResult=(value)=>(value&&typeof value==='object'&&typeof value.ok==='boolean')?value:{ok:true,data:value};
const remoteOrderOf=(payload)=>(payload?.order&&Array.isArray(payload?.items)&&payload.items.length)?{order:payload.order,items:payload.items}:null;

export async function executeLocalAction(job,{syncControl=SyncControl,tallyExport=TallyExport,ollama=Ollama,whatsapp=WhatsApp,otpService=OtpService,campaignDelivery=CampaignDelivery,exportHandler=null,importHandler=null,actor='Avatar Cloud companion'}={}) {
  if(!job||typeof job.type!=='string'||!job.payload||typeof job.payload!=='object'||Array.isArray(job.payload))return fail('Malformed local action job','INVALID_JOB');
  try {
    switch(job.type) {
      case 'TALLY_SYNC': { const p=job.payload; const companyName=String(p.companyName||'').trim(); if(!companyName)return fail('TALLY_SYNC requires an explicit local Tally company name','INVALID_JOB'); return result(await syncControl.startSync({user:{name:actor,role:'Admin'},mode:p.mode||'incremental',companyName,fromDate:p.fromDate,toDate:p.toDate,batchSize:p.batchSize,ip:p.ip,port:p.port,confirmFullReplacement:!!p.confirmFullReplacement}),{action:'sync',companyName}); }
      case 'SYNC_STATUS_READ': {
        const p=job.payload;
        const wrap=(r,extra={})=>result(r,{action:'sync-status',op:p.op,...extra});
        switch(p.op) {
          case 'status': return {ok:true,action:'sync-status',op:'status',data:await syncControl.getStatus()};
          case 'auto-sync': return wrap(await syncControl.getAutoSyncSettings());
          case 'companies': return wrap(await syncControl.getCompanies());
          case 'active': return wrap(await syncControl.getActiveJob());
          case 'job': { if(!p.jobId)return fail('SYNC_STATUS_READ op=job requires jobId','INVALID_JOB'); return wrap(await syncControl.getJob(p.jobId)); }
          case 'latest': return wrap(await syncControl.getLatest(p.company));
          case 'runs': return wrap(await syncControl.getRuns(p.company,p.limit));
          case 'mirror-totals': return wrap(await syncControl.getMirrorTotals(p.company));
          case 'candidates': return wrap(await syncControl.getCandidates(p.company));
          case 'tally-export-capabilities': return wrap(await tallyExport.exportCapabilities());
          case 'tally-export-logs': return wrap(await tallyExport.exportLogs());
          case 'tally-readiness': { const r=await tallyExport.checkTallyReadiness(); return {ok:true,action:'sync-status',op:'tally-readiness',data:r}; }
          default: return fail(`Unsupported SYNC_STATUS_READ op: ${p.op}`,'UNSUPPORTED_ACTION');
        }
      }
      case 'SYNC_SETTINGS_WRITE': return result(await syncControl.updateAutoSyncSettings({enabled:job.payload.enabled,frequency:job.payload.frequency,companyName:job.payload.companyName}),{action:'sync-settings-write'});
      case 'TALLY_TEST': return result(await syncControl.testTally({ip:job.payload.ip,port:job.payload.port}),{action:'tally-test'});
      case 'SYNC_CONTROL_WRITE': {
        const p=job.payload; const user={name:actor,role:'Admin'};
        switch(p.op) {
          case 'stop': return result(await syncControl.stopSync(),{action:'sync-control',op:'stop'});
          case 'hand-over': return result(await syncControl.handOverCandidate({user,companyName:p.companyName,candidateId:p.candidateId,confirm:p.confirm===true}),{action:'sync-control',op:'hand-over'});
          case 'discard': return result(await syncControl.discardCandidate({user,companyName:p.companyName,candidateId:p.candidateId,confirm:p.confirm===true}),{action:'sync-control',op:'discard'});
          default: return fail(`Unsupported SYNC_CONTROL_WRITE op: ${p.op}`,'UNSUPPORTED_ACTION');
        }
      }
      case 'TALLY_SALES_ORDER_DRY_RUN': return result(await tallyExport.dryRunOrder(Number(job.payload.orderId),{author:actor,remoteOrder:remoteOrderOf(job.payload)}),{action:'tally-sales-order-dry-run',orderId:Number(job.payload.orderId)});
      case 'TALLY_SALES_ORDER_PUSH': {
        const orderId=Number(job.payload.orderId);
        const remoteOrder=remoteOrderOf(job.payload);
        const dry=await tallyExport.dryRunOrder(orderId,{author:actor,remoteOrder});
        const dryOk=dry.status<300&&dry.body&&dry.body.ok!==false&&!(Array.isArray(dry.body.errors)&&dry.body.errors.length)&&!(Array.isArray(dry.body.validationErrors)&&dry.body.validationErrors.length)&&!(Array.isArray(dry.body.warnings)&&dry.body.warnings.length);
        if(!dryOk)return fail(`Pre-push dry-run found an unresolved validation issue -- order not pushed. ${JSON.stringify(dry.body||{}).slice(0,2000)}`,'DRY_RUN_VALIDATION_FAILED');
        return result(await tallyExport.pushOrder(orderId,{author:actor,remoteOrder,forceReExport:!!job.payload.forceReExport,forceReason:job.payload.forceReason}),{action:'tally-sales-order-push',orderId});
      }
      case 'TALLY_READBACK': return job.payload.orderId!==undefined ? result(await tallyExport.orderExportStatus(Number(job.payload.orderId),{sourceOrderId:job.payload.sourceOrderId}),{action:'tally-readback',orderId:Number(job.payload.orderId)}) : result(await tallyExport.exportLogs(),{action:'tally-readback'});
      case 'OLLAMA_REQUEST': { const text=await ollama.generateText(String(job.payload.prompt)); return text ? {ok:true,action:'ollama',requestId:String(job.payload.requestId),text:String(text).slice(0,12000)} : fail('Local Ollama did not return a response','OLLAMA_UNAVAILABLE'); }
      case 'LOCAL_EXPORT': { if(typeof exportHandler!=='function')return fail('This device has no approved local export handler','EXPORT_HANDLER_UNAVAILABLE'); const out=await exportHandler(job.payload,{actor,companyId:job.companyId,jobId:job.id}); return out?.ok===false||!out?fail(String(out?.error||'Local export failed'),'EXPORT_FAILED'):{ok:true,action:'local-export',...out}; }
      case 'LOCAL_UPLOAD': { if(typeof importHandler!=='function')return fail('This device has no approved local import handler','IMPORT_HANDLER_UNAVAILABLE'); const out=await importHandler(job.payload,{actor,companyId:job.companyId,jobId:job.id}); return out?.ok===false||!out?fail(String(out?.error||'Local import failed'),'IMPORT_FAILED'):{ok:true,action:'local-upload',...out}; }
      case 'ACCOUNT_CONFIRMATION_ADMIN': {
        const p=job.payload;
        switch(p.op) {
          case 'otp-provider-test': return waResult(await otpService.testOtpProvider(p.phone));
          default: return fail(`Unsupported ${job.type} op: ${p.op}`,'UNSUPPORTED_ACTION');
        }
      }
      case 'WHATSAPP_SEND':
      case 'WHATSAPP_ADMIN': {
        const p=job.payload; const author=p.author||actor;
        switch(p.op) {
          case 'meta-health': return waResult(await whatsapp.getMetaHealth({force:true}));
          case 'reply': return waResult(await whatsapp.sendManualReply({conversationId:p.conversationId,text:p.text,author}));
          case 'send-menu': return waResult(await whatsapp.sendSelfServiceMenu({conversationId:p.conversationId,author}));
          case 'test-bot': return waResult(await whatsapp.testBot({text:p.text,phone:p.phone}));
          case 'repair-subscription': return waResult(await whatsapp.repairMetaSubscription({author}));
          case 'statement-send': return waResult(await whatsapp.sendStatement({conversationId:p.conversationId,from:p.from,to:p.to,author}));
          case 'reminder-send': return waResult(await whatsapp.sendPaymentReminder({conversationId:p.conversationId,templateName:p.templateName,language:p.language,force:!!p.force,author}));
          case 'retry-failed-sends': return waResult(await whatsapp.retryFailedSends());
          case 'templates-sync-meta': return waResult(await whatsapp.syncMetaTemplates({author}));
          case 'templates-send-test': return waResult(await whatsapp.sendTemplateTest({conversationId:p.conversationId,templateName:p.templateName,language:p.language,components:p.components,author}));
          case 'rebuild-index-after-sync': return waResult(await whatsapp.rebuildPhoneIndexAfterSync({author,company:p.company,fetchLatest:(company)=>syncControl.getLatest(company)}));
          case 'campaign-invitation-send': return waResult(await campaignDelivery.sendInvitationLink({phone:p.phone,link:p.link,statementNumber:p.statementNumber,closingBalancePaise:p.closingBalancePaise,waSettings:whatsapp.getSettings(),whatsappEnabled:true}));
          case 'campaign-reminder-send': return waResult(await campaignDelivery.sendReminder({phone:p.phone,link:p.link,statementNumber:p.statementNumber,daysSinceSent:p.daysSinceSent,waSettings:whatsapp.getSettings(),whatsappEnabled:true}));
          default: return fail(`Unsupported ${job.type} op: ${p.op}`,'UNSUPPORTED_ACTION');
        }
      }
      default:return fail(`Unsupported local action type: ${job.type}`,'UNSUPPORTED_ACTION');
    }
  } catch(error) { return fail(String(error?.message||error),'LOCAL_ACTION_EXCEPTION'); }
}
