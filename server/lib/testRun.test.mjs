import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const LOCAL = 'http://127.0.0.1:9';
process.env.WHATSAPP_GRAPH_BASE = LOCAL;
const { underTest, safeFetch } = await import('./testRun.mjs');
const Provider = await import('./whatsappProvider.mjs');
const Sms = await import('./smsProviderCore.mjs');
const MetaAdmin = await import('./whatsappMetaAdmin.mjs');
const Watchdog = await import('./whatsappWatchdog.mjs');

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }
const refused = (e) => /Tests never reach/.test(String(e?.message || e || ''));

const cloud = { providerMode: 'cloud', phoneNumberId: '000000000000000', accessToken: 'test-token-not-real', graphBase: LOCAL };
const to = '+910000000000';

console.log('\nA test run is recognised; the server is not');
check('this file counts as a test run', underTest() === true);
const here = fileURLToPath(new URL('.', import.meta.url));
const { AVATAR_UNDER_TEST: _mark, ...serverEnv } = process.env;
const prod = spawnSync(process.execPath, ['--input-type=module', '-e', "import { underTest } from './testRun.mjs'; console.log(underTest())"],
  { cwd: here, env: { ...serverEnv, NODE_ENV: 'production' }, encoding: 'utf8' });
check('a production process (NODE_ENV=production, not a test file) is not a test run', prod.stdout.trim() === 'false');
check('the test marked the environment its children inherit', process.env.AVATAR_UNDER_TEST === '1');
const child = spawnSync(process.execPath, ['--input-type=module', '-e',
  `import * as P from './whatsappProvider.mjs'; console.log(P.isConfigured(${JSON.stringify({ providerMode: 'cloud', phoneNumberId: '0', accessToken: 'x', graphBase: LOCAL })}))`],
  { cwd: here, encoding: 'utf8' });
check('a child started with `node -e` (as whatsappArea10 does) cannot send either', child.stdout.trim() === 'false');

console.log('\nWhatsApp: every send stays simulated');
check('never "configured" in a test, even with a full cloud setup', Provider.isConfigured(cloud) === false);
check("nor with this PC's own key", Provider.isConfigured() === false);
check('sendText', (await Provider.sendText({ to, body: 'test', cfg: cloud })).status === 'simulated');
check('sendInteractiveButtons', (await Provider.sendInteractiveButtons({ to, buttons: { body: 'test', buttons: [{ id: 'a', title: 'A' }] }, cfg: cloud })).status === 'simulated');
check('sendInteractiveList', (await Provider.sendInteractiveList({ to, menu: { body: 'x', buttonText: 'Pick', sections: [{ rows: [{ id: 'A', title: 'a' }] }] }, cfg: cloud })).status === 'simulated');
check('sendTemplate', (await Provider.sendTemplate({ to, templateName: 'test', cfg: cloud })).status === 'simulated');
check('sendDocument', (await Provider.sendDocument({ to, filePath: 'none.pdf', filename: 'none.pdf', cfg: cloud })).status === 'simulated');
check('downloadMedia', (await Provider.downloadMedia({ mediaId: '1', cfg: cloud })).ok === false);

console.log('\nThe real fetch is refused; a test\'s own fake fetch still works');
const fake = async () => ({ ok: true, status: 200, json: async () => ({ data: [] }), text: async () => '' });
check('safeFetch keeps a fake fetch', safeFetch(fake) === fake);
check('safeFetch refuses the real fetch', await safeFetch()(`${LOCAL}/x`).then(() => false, refused));
const sms = await Sms.sendSms({ to, body: 'test', cfg: { apiKey: 'k', fromNumber: to, apiBase: LOCAL } });
check('SMS: refused, not sent', sms.status === 'failed' && refused(sms.error));
const adminSecrets = { accessToken: 'test-token-not-real', graphBase: LOCAL, wabaId: '1' };
check('Meta admin calls: refused', await MetaAdmin.resolveWaba({ secrets: adminSecrets }).then(() => false, refused));
let fakeCalls = 0;
await MetaAdmin.resolveWaba({ secrets: adminSecrets, fetchImpl: async (...a) => { fakeCalls++; return fake(...a); } }).catch(() => {});
check('Meta admin calls: a fake fetch is still used', fakeCalls > 0);
const link = await Watchdog.checkWhatsAppLink({ secrets: { providerMode: 'cloud', accessToken: 'fake-access-token', phoneNumberId: '1', appId: '1', appSecret: 'fake-app-secret', verifyToken: 'fake-verify-token', graphBase: LOCAL, publicWebhookUrl: LOCAL } });
check('link check: every Meta call and the handshake refused', link.problems.length > 0 && link.problems.filter((p) => /Could not ask Meta|cannot be reached/.test(p.text)).every((p) => refused(p.text)));

console.log(`\nno-real-sends: ${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
