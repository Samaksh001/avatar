import * as Ops from './customerOperationsStore.mjs';

const sessions = new Map();
const id = () => `SIM-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
export class SimulatedVoiceProvider {
  startOutboundCall({ firm, phone, purpose, customer }) { const callId=id(); const session={callId,firm,phone,purpose,customer,status:'ringing',events:[{type:'created',at:new Date().toISOString()}],transcript:[]}; sessions.set(callId,session); return session; }
  receiveInboundCall({ firm, phone }) { return this.startOutboundCall({firm,phone,purpose:'inbound_support',customer:null}); }
  sendAudio({ callId, text }) { const s=sessions.get(callId); if(!s) throw new Error('call not found'); s.transcript.push({speaker:'assistant',text,at:new Date().toISOString()}); return {ok:true}; }
  receiveSpeech({ callId, text }) { const s=sessions.get(callId); if(!s) throw new Error('call not found'); s.transcript.push({speaker:'customer',text,at:new Date().toISOString()}); return {ok:true}; }
  transfer({ callId, target }) { const s=sessions.get(callId); if(!s) throw new Error('call not found'); s.status='escalated'; s.events.push({type:'transfer',target,at:new Date().toISOString()}); return {ok:true}; }
  hangup({ callId, outcome }) { const s=sessions.get(callId); if(!s) throw new Error('call not found'); s.status='completed'; s.outcome=outcome||null; return {ok:true,session:s}; }
  callStatus(callId) { return sessions.get(callId)||null; }
  recordingReference(callId) { return `simulated://${callId}`; }
}
export const simulatedVoiceProvider = new SimulatedVoiceProvider();