import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'avatar-wa-watchdog-'));
process.env.AVATAR_DATA_ROOT = tmpRoot;
await import('./metaDb.mjs');
const W = await import('./whatsappWatchdog.mjs');

let pass = 0; const fails = [];
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, extra); } };

const HOOK = 'https://erp.example.com/api/whatsapp/webhook';
const secrets = { providerMode: 'cloud', phoneNumberId: '111', accessToken: 'SECRET-TOKEN-abc', verifyToken: 'VERIFY-xyz', appSecret: 'APP-SECRET-q', appId: '999', publicWebhookUrl: HOOK, graphBase: 'https://graph.test/v25.0' };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
function fakeMeta({ callback = HOOK, valid = true, expiresAt = 0, phone = 'CONNECTED', selfOk = true, messages = true } = {}) {
  return async (url) => {
    const u = String(url);
    if (u.includes('/debug_token')) return json({ data: { is_valid: valid, expires_at: expiresAt } });
    if (u.includes('/999/subscriptions')) return json({ data: [{ object: 'whatsapp_business_account', callback_url: callback, active: true, fields: messages ? [{ name: 'messages' }] : [{ name: 'security' }] }] });
    if (u.includes('/111?')) return json({ status: phone, quality_rating: 'GREEN' });
    if (u.startsWith(HOOK)) return selfOk ? new Response(new URL(u).searchParams.get('hub.challenge')) : new Response('Forbidden', { status: 403 });
    return json({ error: { message: 'unexpected ' + u } }, 400);
  };
}
const keys = (r) => r.problems.map((p) => p.key).sort().join(',');

let r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta() });
check('healthy link has no problems', r.ok && r.problems.length === 0, JSON.stringify(r.problems));

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ callback: 'https://your-tunnel.example.com/api/whatsapp/webhook' }) });
check('an old address is reported', !r.ok && keys(r) === 'webhook' && r.problems[0].text.includes('your-tunnel'), JSON.stringify(r.problems));

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ messages: false }) });
check('webhook without "messages" is reported', keys(r) === 'webhook');

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ valid: false }) });
check('dead token is reported', keys(r) === 'token');

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ expiresAt: Math.floor(Date.now() / 1000) + 3 * 86400 }) });
check('token expiring in 3 days is reported', keys(r) === 'token' && /expires in [23] day/.test(r.problems[0].text), JSON.stringify(r.problems));

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ selfOk: false }) });
check('our address failing the handshake is reported', keys(r) === 'address');

r = await W.checkWhatsAppLink({ secrets, fetchImpl: fakeMeta({ phone: 'FLAGGED' }) });
check('number not CONNECTED is reported', keys(r) === 'phone');

r = await W.checkWhatsAppLink({ secrets, fetchImpl: async () => { throw new Error('boom SECRET-TOKEN-abc'); } });
check('network failure never leaks the token', !r.ok && !JSON.stringify(r).includes('SECRET-TOKEN-abc') && !JSON.stringify(r).includes('APP-SECRET-q'), JSON.stringify(r.problems));

r = await W.checkWhatsAppLink({ secrets: { ...secrets, providerMode: 'off' }, fetchImpl: fakeMeta({ valid: false }) });
check('WhatsApp switched off is skipped', r.ok && r.skipped);

console.log(`\n${pass} passed, ${fails.length} failed`);
fs.rmSync(tmpRoot, { recursive: true, force: true });
process.exit(fails.length ? 1 : 0);
