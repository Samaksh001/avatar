process.env.GROQ_API_KEY = 'test'; process.env.GEMINI_API_KEY = 'test'; process.env.AVATAR_AI_OLLAMA = '0';
for (const k of ['NVIDIA_API_KEY', 'OPENROUTER_API_KEY']) process.env[k] = '';
const A = await import('./aiAlwaysOn.mjs'); const G = await import('./llmGateway.mjs'); const Agent = await import('./aiAgent.mjs');
let pass = 0, fails = 0; const check = (n, ok, got) => { if (ok) pass++; else { fails++; console.log('  FAIL', n, JSON.stringify(got)?.slice(0, 300)); } };

for (const q of ['geyser baar baar trip kyu karta hai', 'LED bulb flicker kyon karta hai', 'how to choose wire size for a motor', 'गीजर बार बार ट्रिप क्यों करता है']) check(`may go outside: ${q}`, A.mayGoOutside(q));
for (const q of ['mera balance kitna hai kaise pata kare', 'order 1234 kab aayega kaise dekhe', 'kharab bulb 9876543210 pe call karo', 'payment kaise kare', 'Ramesh ka naam kaise badle', 'complaint kaise kare', 'fan ka rate kaise milega', 'serial 12345678 kharab hai kyu', 'hi', `kaise ${'x'.repeat(250)}`]) check(`stays here: ${q.slice(0, 40)}`, !A.mayGoOutside(q));

let sent = null; const says = (content) => async (o) => { sent = o; return { ok: true, message: { content }, provider: 'gemini', model: 'm' }; };
const good = await A.generalHelp('geyser trip kyu karta hai', { chat: says('Element mein leakage ho sakta hai. Supply band karke electrician ko dikhaiye.') });
check('a plain answer comes back', /Element/.test(good?.reply), good);
check('only the one question is sent, only to the outside services', sent.messages.length === 2 && sent.messages[1].content === 'geyser trip kyu karta hai' && sent.private === false && sent.only.every((p) => ['gemini', 'mistral', 'openrouter'].includes(p)));
for (const [why, t] of [['a price', 'Naya Rs 500 mein aata hai'], ['a promise', 'Hum free mein badal denge'], ['a warranty', 'Isme 2 saal ki warranty hai'], ['not sure', 'NOT SURE'], ['another brand', 'Havells ka le lijiye'], ['empty', '']]) check(`refused: ${why}`, await A.generalHelp('geyser trip kyu karta hai', { chat: says(t), otherBrands: ['havells'] }) === null);
check('an account question never calls it', (sent = null, await A.generalHelp('mera khata kaise dekhe', { chat: says('x') })) === null && sent === null);

const real = globalThis.fetch; let groq = 429; const hit = [];
globalThis.fetch = async (url, init) => { const g = String(url).includes('groq'); hit.push({ g, body: init.body });
  if (g) return new Response(JSON.stringify(groq === 200 ? { choices: [{ message: { content: 'OK' } }] } : { error: { message: groq === 404 ? 'model not found' : 'limit' } }), { status: groq });
  return new Response(JSON.stringify({ choices: [{ message: { content: 'Element mein leakage ho sakta hai, electrician ko dikhaiye.' } }] }), { status: 200 }); };
const call = async (m, p) => (p.includes('/catalogue') ? { ok: true, items: [{ n: '9w Led Bulb Avatar', b: 'AVATAR', s: 1, a: 1 }], otherBrandWords: ['havells'], avatarOnly: true } : { ok: true, items: [] });
const ask = (q) => Agent.runAgent({ messages: [{ role: 'user', content: 'SECRET earlier line' }, { role: 'assistant', content: 'ok' }, { role: 'user', content: q }], ctx: { role: 'retailer', who: { shop: 'Secret Shop' }, call } });
const r = await ask('socket mein current kyu leak hota hai sparking ke saath');
const out = hit.filter((h) => !h.g);
check('Groq at its limit: the shop still gets an answer', r.ok && r.reply.length > 30, r);
check('an outside service never saw the shop or its earlier messages', out.every((h) => !/SECRET|Secret Shop/i.test(h.body)), out);
if (r.used.includes('general_help')) check('and it says it is general advice', /aam jaankari|general advice/.test(r.reply)); else console.log('  (Learn answered this one)');
const r2 = await ask('inverter battery mein paani kyu kam hota hai jaldi'); check('general help answers when Learn has nothing', r2.used.includes('general_help') || r2.used.includes('learn'), r2);
console.log('  used:', r.used.join(), '|', r2.used.join());

G.reloadKeys(); const T = Date.now; let at = T(); Date.now = () => at; at += 60_000; groq = 404;
const c = () => G.chat({ messages: [{ role: 'user', content: 'x' }], private: true });
await c(); groq = 200; const n0 = hit.length; check('not asked again at once', !(await c()).ok && hit.length === n0);
at += 6 * 3600_000 + 1000; check('six hours later it is asked, and answers', (await c()).ok); Date.now = T; globalThis.fetch = real;

let up = true, clock = 1e12; const bells = []; const prov = [{ id: 'groq', label: 'Groq', private: true, hasKey: true, lastError: 'Free limit reached', lastOkAt: '' }];
const look = A.makeWatch({ notify: (n) => bells.push(n.title), chat: async () => ({ ok: up }), status: () => prov, now: () => clock });
await look(); up = false; await look(); check('one miss: no bell', !bells.length);
for (let i = 0; i < 4; i++) { clock += 9e5; await look(); } check('down: one bell only', bells.length === 1 && /not answering/.test(bells[0]), bells);
up = true; await look(); await look(); check('back: one bell', bells.length === 2 && /again/.test(bells[1]), bells);
let asked = 0; prov[0].lastOkAt = new Date(clock - 1000).toISOString(); await A.makeWatch({ notify() {}, chat: async () => { asked++; return { ok: true }; }, status: () => prov, now: () => clock })(); check('just used by someone: no test question is spent', asked === 0);
console.log(`aiAlwaysOn: ${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
