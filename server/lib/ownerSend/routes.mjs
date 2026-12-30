import * as Engine from './engine.mjs';
import { buildAudience } from './audience.mjs';
import * as Store from './store.mjs';
import * as Sms from './sms.mjs';
import * as Iam from '../iamDirectory.mjs';

const ownerOnly = (req, res, next) => (req.user?.role === 'Admin' ? next() : res.status(403).json({ error: 'Only the owner can use this.' }));
const by = (req) => req.user?.name || 'owner';

export function registerOwnerSendRoutes(app, { wrap }) {
  const awrap = (fn) => async (req, res) => {
    try { res.json(await fn(req)); } catch (e) { res.status(400).json({ error: String(e.message || e) }); }
  };
  app.get('/api/owner-send/setup', ownerOnly, wrap(() => ({ templates: Engine.templates(), fields: Engine.fieldList(), rates: Engine.rates(), sentThisMonth: Store.sentThisMonth('whatsapp'), replies: Engine.serviceUsage() })));
  app.post('/api/owner-send/preview', ownerOnly, wrap((req) => Engine.preview(req.body || {})));
  app.get('/api/owner-send/people', ownerOnly, wrap(() => ({
    rows: buildAudience({}).map((r) => ({ firm: r.firm, ledger: r.ledger, place: r.place || '', salesman: r.salesman || '', phone: !!r.phone && !r.optedOut, lastBill: r.lastBill })),
  })));
  app.post('/api/owner-send/drafts', ownerOnly, wrap((req) => Engine.saveDraft({ ...(req.body || {}), source: 'owner', by: by(req) })));
  app.get('/api/owner-send/campaigns', ownerOnly, wrap((req) => ({ rows: Store.listCampaigns({ channel: req.query.channel || 'whatsapp', status: req.query.status || undefined }) })));
  app.get('/api/owner-send/campaigns/:id', ownerOnly, wrap((req) => Engine.campaignDetail(Number(req.params.id)) || { error: 'That campaign is gone.' }));
  app.post('/api/owner-send/campaigns/:id/send', ownerOnly, awrap((req) => Engine.sendNow(Number(req.params.id), { by: by(req) })));
  app.post('/api/owner-send/campaigns/:id/schedule', ownerOnly, wrap((req) => Engine.schedule(Number(req.params.id), { at: req.body.at, by: by(req) })));
  app.post('/api/owner-send/campaigns/:id/cancel', ownerOnly, wrap((req) => Engine.cancel(Number(req.params.id), { by: by(req) })));
  app.post('/api/owner-send/rates', ownerOnly, wrap((req) => ({ ok: true, rates: Engine.saveRates(req.body || {}) })));
  app.get('/api/owner-send/opt-outs', ownerOnly, wrap(() => ({ rows: Store.listOptOuts() })));
  app.post('/api/owner-send/opt-outs', ownerOnly, wrap((req) => {
    if (req.body.remove) Store.removeOptOut(String(req.body.phone)); else Store.addOptOut({ phone: String(req.body.phone), ledger: req.body.ledger, note: req.body.note, by: by(req) });
    return { ok: true };
  }));
  app.get('/api/owner-send/sms/status', ownerOnly, wrap(() => ({ ...Sms.gatewayStatus(), tokens: Sms.tokenList() })));
  app.post('/api/owner-send/sms/drafts', wrap((req) => {
    if (!req.user) throw new Error('Not authenticated');
    return Sms.saveSmsDraft({ ...(req.body || {}), source: req.user.role === 'Admin' ? 'owner' : 'staff', by: by(req) });
  }));
  app.post('/api/owner-send/sms/:id/send', ownerOnly, awrap((req) => Sms.sendSmsNow(Number(req.params.id), { by: by(req) })));
  const replyAlerts = () => {
    try {
      const admins = Iam.listUsers ? Iam.listUsers().filter((u) => u.role === 'Admin' && u.active !== false && u.active !== 0) : [];
      Engine.checkServiceAlerts({ notify: (n) => Iam.notify(n), admins });
    } catch (e) { console.error('  WhatsApp reply count:', e.message); }
  };
  const timer = setInterval(() => { Engine.tick().catch((e) => console.error('  Owner send tick:', e.message)); replyAlerts(); }, 60_000);
  timer.unref?.();
}
