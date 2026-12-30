process.env.GROQ_API_KEY = 'test'; process.env.AVATAR_AI_OLLAMA = '0'; process.env.AVATAR_SHOP_SPEAK_PER_MINUTE = '0';
const Agent = await import('./aiAgent.mjs'); const { namedIn, howMany } = await import('./shopFocus.mjs');
let pass = 0; const fails = [];
const check = (n, ok, got) => { if (ok) { pass++; return; } fails.push(n); console.log(`  FAIL ${n}`, got === undefined ? '' : JSON.stringify(got).slice(0, 500)); };
const NAMES = `95006 Imm Rod 1000 Watt Avatar|95007 Imm Rod 1500 Watt Avatar|95008 Imm Rod 1000 Watt Brass Avatar|95009 Imm Rod 1500 Watt Brass Avatar|95010 Imm Rod 1000Watt Waterproof Avatar|95011 Imm Rod 1500Watt Waterproof Avatar|85301 Mcb Box 6WAY DD Safe Max Avatar|85302 Mcb Box 8WAY DD Safe Max Avatar|75550 9w 6k E27 Led Bulb Pixcel Avatar|75552 12w Led Bulb Pixcel Avatar|75133 Panel 15w Tri Colour Round Zeus Avatar|95052 C.Fan Vaayu Brown Avatar|95101 Dry Iron - Popular Avatar`.split('|');
const items = NAMES.map((n) => ({ n, b: 'AVATAR', c: '', k: '', u: 'PCS', s: 1, a: 1, ...(/95007/.test(n) ? {} : { p: '/rp/x.webp' }) }));
const posted = []; let orders = [];
const call = async (m, p, b) => {
  const u = p.split('?')[0]; if (m === 'POST') posted.push(u);
  if (u.endsWith('/catalogue')) return { ok: true, company: 'T', otherBrandWords: ['havells'], brands: ['AVATAR'], avatarOnly: true, items, usual: [{ n: NAMES[8], q: 20 }] };
  if (u.endsWith('/prices')) return { ok: true, prices: Object.fromEntries(b.names.map((n) => [n, /95011/.test(n) ? 246.74 : 361.08])), gst: Object.fromEntries(b.names.map((n) => [n, 18])) };
  if (u.endsWith('/item-history')) return { ok: true, lines: [{ item: NAMES[5], paidPerPieceBeforeGst: 214.41, listRate: 214.41, qty: 80, date: '20261024', bill: 'OCT/7574' }, { item: NAMES[1], paidPerPieceBeforeGst: 185, listRate: 300, qty: 10, date: '20260301', bill: 'M/1' }] };
  if (u.endsWith('/orders')) return { ok: true, rows: orders };
  if (u.endsWith('/home')) return { ok: true, account: { balance: 4200 } };
  return { ok: true, rows: [] };
};
let model = () => null;
globalThis.fetch = async (url, init) => { const r = model(JSON.parse(init?.body || '{}')); return new Response(JSON.stringify(r || { error: { message: 'limit' } }), { status: r ? 200 : 429, headers: { 'retry-after': '1' } }); };
const ctx = { role: 'retailer', who: { shop: '123 Test Shop' }, call };
async function talk(start, ...said) {
  const ms = start ? [{ role: 'user', content: 'x' }, start] : []; let r;
  for (const s of said) { ms.push({ role: 'user', content: s }); r = await Agent.runAgent({ messages: ms, ctx }); ms.push({ role: 'assistant', content: r.reply, products: r.products }); }
  return r;
}
const box = { role: 'assistant', content: 'Avatar MCB Box 6WAY DD Safe Max ek 6 way distribution board hai. Rate: Rs 361.08/pc. Aapko kitne chahiye?', products: [NAMES[6]] };
const rods = { role: 'assistant', content: 'Ye hain. Kitne piece likh doon?', products: [NAMES[1], NAMES[0], NAMES[5]] };
const order = (r) => (r.actions?.[0]?.args.items || []).map((i) => `${i.name.slice(0, 5)}x${i.qty}`).join();

let step = 0;
model = () => (step++ === 0 ? { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: '1', type: 'function', function: { name: 'find_products', arguments: '{"text":"immersion rod"}' } }] } }] }
  : { choices: [{ message: { role: 'assistant', content: 'Nahane ke paani ke liye immersion rod 1500 Watt Waterproof (item 95011) theek rahega ji.' } }] });
{ const r = await Agent.runAgent({ messages: [{ role: 'user', content: 'Mere ghar mein balti ka paani jaldi garam karna hai, kaunsi cheez theek rahegi aur kyu?' }], ctx }); check('the cards match the words', r.products.join() === NAMES[5], r); }
const { claimsAreKnown, ratesFitCodes, moneyIsKnown } = await import('./shopCounter.mjs');
model = () => ({ choices: [{ message: { role: 'assistant', content: 'Ji, 1500 Watt Waterproof sahi rahega.\n[Cards shown: 95011 x]' } }] });
{ const r = await Agent.runAgent({ messages: [{ role: 'user', content: 'kaunsi cheez balti ke liye sahi rahegi bhai aur kyu' }], ctx }); check('our note to the model never reaches the shop', !/Cards shown/.test(r.reply), r.reply); }
model = () => ({ choices: [{ message: { role: 'assistant', content: 'Brass rod mein stainless steel coating hai, jang nahi lagti.' } }] });
{ const r = await Agent.runAgent({ messages: [{ role: 'user', content: 'brass aur doosri rod mein kya fark hai' }], ctx }); check('a made-up material never reaches the shop', !/stainless|coating/.test(r.reply), r.reply); }
check('looked-up facts pass, others do not', claimsAreKnown('Copper wire, 2 star', '{"a":"copper wire 2 Star"}') && !claimsAreKnown('ISI mark hai', 'x') && claimsAreKnown('1500 Watt Waterproof', 'Imm Rod 1500Watt Waterproof'));
model = () => ({ choices: [{ message: { role: 'assistant', content: '20 pc ka order ready hai. Confirm button dabao.' } }] });
{ const r = await Agent.runAgent({ messages: [{ role: 'user', content: 'kal wali baat ke hisaab se aage badhao aur batao kya hua' }], ctx }); check('never "press Confirm" without a Confirm button', !/confirm/i.test(r.reply), r.reply); }
{ const m = new Map([['95011', [214.41]], ['95010', [238.21]]]); check('a rate belongs to its own code', ratesFitCodes('95011 Rs 214.41 + GST = Rs 253', m) && !ratesFitCodes('Brass wala (95010, Rs 214.41)', m) && !ratesFitCodes('95009 Rs 10', m) && ratesFitCodes('95011: 12 pc = Rs 2,572.92', m, '12 pc')); }
check('a GST sum one rupee out is caught', !moneyIsKnown('Rs 425.48', '361.08') && moneyIsKnown('Rs 426.07', '361.08') && moneyIsKnown('Rs 426', '361.08'));
{ let k = 0; model = () => (k++ === 0 ? { choices: [{ message: { role: 'assistant', content: '', tool_calls: [{ id: '1', type: 'function', function: { name: 'find_products', arguments: '{"text":"mcb box 6 way"}' } }, { id: '2', type: 'function', function: { name: 'prices', arguments: JSON.stringify({ names: [NAMES[6]] }) } }] } }] } : { choices: [{ message: { role: 'assistant', content: 'Avatar 6-way Safe Max ka rate Rs 361.08 hai. Kitne pc chahiye?' } }] });
  const ms = [{ role: 'user', content: 'ghar ke meter ke paas lagane wala dabba jisme chhe switch aa jaye aur achha bhi dikhe' }]; const r = await Agent.runAgent({ messages: ms, ctx }); check('a half-said name still gets its card', r.products.includes(NAMES[6]), r); model = () => null; }
{ let k = 0; model = () => ({ choices: [{ message: { role: 'assistant', content: k++ ? 'Ripple Panel lijiye.' : 'Avatar 12W panel: Rs ?? (today rate: see prices tool)' } }] }); const r = await Agent.runAgent({ messages: [{ role: 'user', content: 'mere kamre mein kaunsi cheez theek rahegi aur kyu bhai batao' }], ctx }); check('our own workings never reach the shop', !/\?\?|tool/.test(r.reply), r.reply); }
model = () => null;

for (const s of ['20 pc add karke order kardo', '20 pc order kardo', '20 order kar do', '20', '20 pc', '20 kar do', '20 pcs bhej dijiye', 'bees piece likh do', 'isko 20 pc bhejo', '20 add kardo', 'order 20', 'ok 20 pc daal do', '20 pieces please', 'iske 20 pc mangwa do', '20 पीस भेज दो', 'i want 20', 'cart mein 20 daal do', 'haan 20 pc kar dijiye', '20 chahiye', '20 nag laga do']) {
  const r = await talk(box, s); check(`box > "${s}"`, order(r) === '85301x20' && !/raste/.test(r.reply), r.reply + ' | ' + order(r));
}
check('an older app, which sends no cards', order(await talk({ ...box, products: undefined }, '20 pc add karke order kardo')) === '85301x20');
for (const s of ['order kardo', 'haan', 'haan ji', 'ok order karo', 'bhej do']) { const r = await talk(box, s, '15'); check(`box > "${s}" > how many > "15"`, order(r) === '85301x15', r.reply); }
for (const s of ['20 pc fatafat pelo', 'arre 20 pc chipka de yaar', '20 pc rakhwa dena gaadi mein', '20 pc bhijvaiyo', 'zzqx 20 pc blorp kardo', '20 pc tapka do boss']) {
  const r = await talk(box, s); const sure = order(r) === '85301x20'; check(`unlisted words "${s}"`, sure || (/MCB Box 6WAY|Mcb Box 6WAY/i.test(r.reply) && /20 piece/.test(r.reply) && !r.actions.length), r.reply);
  if (!sure) check(`... > haan`, order(await talk(box, s, 'haan')) === '85301x20');
}
{ const r = await talk(rods, '20 pc order kardo'); check('three rods, 20 pc: asks which', !r.actions.length && /kaunsa likh doon, 20 piece/i.test(r.reply) && r.products.length === 3, r.reply); }
for (const s of ['waterproof wala', '95011', 'teesra', '1500w waterproof']) { const r = await talk(rods, '20 pc order kardo', s); check(`... > "${s}" keeps the 20`, order(r) === '95011x20', r.reply); }
check('"sab 10 10 pc kar do" is all of them', (await talk(rods, 'sab 10 pc kar do')).actions[0]?.args.items.length === 3);
{ const r = await talk(rods, 'waterproof wala 5 pc bhej do'); check('picks and counts in one go', order(r) === '95011x5', r.reply); }
{ const r = await talk(rods, 'Mujhe latest konsi lag ke aayi hai'); check('latest bought: the newest bill, today\'s rate beside it, one card', /Waterproof/.test(r.reply) && /214\.41/.test(r.reply) && /Aaj ka rate: Rs 246\.74/.test(r.reply) && r.products.join() === NAMES[5], r); }
{ const r = await talk(box, 'iska rate kya hai'); check('"iska rate"', /361\.08/.test(r.reply) && r.products.join() === NAMES[6], r.reply); }
{ const r = await talk(box, '9w bulb ka rate'); check('a new product is a new question', /Pixcel/.test(r.reply) && r.products.join() === NAMES[8], r.reply); }
{ const r = await talk(box, '10 immersion rod bhej do'); check('another product with a count is not the box', !/85301/.test(order(r)) && /Rod/.test(r.reply), r.reply); }
for (const s of ['mera order kahan hai', 'order kab aayega', 'order status', 'maal kab tak pahunchega']) { const r = await talk(box, s); check(`"${s}" is still where-is-it`, /raste mein nahi/.test(r.reply) && !r.actions.length, r.reply); }
{ const r = await talk(null, '20 pc order kardo'); check('nothing on the screen: asks the product', /20 piece kis product/.test(r.reply), r.reply); }
{ const r = await talk(box, 'mera balance kitna hai'); check('balance is not a rate', /4,200/.test(r.reply), r.reply); }
{ const r = await talk(box, 'thank you'); check('thanks', /swagat/.test(r.reply), r.reply); }
{ const r = await talk(box, 'order cancel karna hai'); check('cancel never makes an order', !r.actions.length && !/raste/.test(r.reply), r.reply); }
{ const r = await talk(box, 'nahi chahiye'); check('"nahi chahiye" makes no order', !r.actions.length, r.reply); }
{ const r = await talk(box, 'maine kal 20 pc order kiya tha'); check('a past order is not a new one', !r.actions.length, r.reply); }
{ const r = await talk(null, 'Mere usual items order karo'); check('usual items still work', order(r) === '75550x20', r.reply); }
{ const r = await talk(null, 'immersion rod'); check('without a photo never first', r.products.length > 1 && r.products[0] !== NAMES[1], r.products); }
for (const s of ['20 cooler bhej do', '20 pc fridge order kardo', 'havells fan 20 pc bhej do']) { const r = await talk(box, s); check(`"${s}" never orders the box`, !/85301/.test(order(r)), r.reply); }
for (const [w, re] of [['paani garam karne ki cheez chahiye', /Rod/], ['paani garam karne wali rod', /Rod/]]) { const r = await talk(null, w); check(`"${w}"`, re.test(r.reply) && r.products.length > 0, r.reply); }
{ const r = await talk(rods, 'sabse sasta wala kitne ka hai'); check('cheapest of the ones shown', r.products.length === 1 && /Waterproof/.test(r.reply) && /246\.74/.test(r.reply), r.reply); }
for (const s of ['iska box mein kitne aate hai', 'ek peti mein kitne piece hote hai']) { const r = await talk(box, s); check(`"${s}" is about its packing`, /packing/.test(r.reply) && r.products.join() === NAMES[6] && !r.actions.length, r.reply); }
{ const r = await talk(rods, 'isme sabse accha kaunsa hai'); check('which is best: their rates, no claim', r.products.length === 3 && /kaam par/.test(r.reply), r.reply); }
{ const r = await talk({ role: 'assistant', content: 'Ye hain.', products: ['75550 9w 6k E27 Led Bulb Pixcel Avatar', NAMES[9]] }, 'white wala 30 pc'); check('white is 6k', order(r) === '75550x30', r.reply); }
for (const n of NAMES) { const r = await talk(null, n.replace(/^\d{5}\s+/, '').replace(/ Avatar$/i, '').toLowerCase()); check(`its own name: ${n}`, r.products.includes(n), r.reply); }
{ const r = await talk(rods, 'steel ka hai kya aur warranty kitni hai'); check('a property we do not know: no guess, same cards', r.products.length === 3 && /andaza nahi/.test(r.reply), r.reply); }
{ const r = await talk(box, 'steel ka hai kya aur warranty kitni hai', '12 pc karwa do'); check('... then the order is for the same product', order(r) === '85301x12' || (/6WAY/i.test(r.reply) && /12 piece/.test(r.reply)), r.reply); }
{ const r = await talk(box, 'mera balance kitna hai', '20 pc order kardo'); check('shown before a balance question: asks back', !r.actions.length && /6WAY/i.test(r.reply) && /20 piece/.test(r.reply), r.reply); }
{ const r = await talk(box, 'mera balance kitna hai', '20 pc order kardo', 'haan'); check('... haan', order(r) === '85301x20', r.reply); }
{ const r = await talk(box, 'havells ka cooler hai kya', '20 pc bhej do'); check('another brand asked between: never a silent order', !r.actions.length, r.reply); }
{ const r = await talk({ role: 'assistant', content: 'Ye hain.', products: ['75550 9w 6k E27 Led Bulb Pixcel Avatar'] }, 'white wala'); check('white wala stays on what is shown', r.products.join().startsWith('75550') && r.products.length === 1, r); }
{ const r = await talk({ role: 'assistant', content: 'Teen 12 W panel lagenge.' }, 'iska rate kya hai'); check('rate of nothing in particular: asks which', /Kis product ka rate/.test(r.reply), r.reply); }
check('counts', howMany('1200 mm') === null && howMany('15w') === null && howMany('2 dozen') === 24 && howMany('95011') === null && howMany('6 way') === null, [howMany('1200 mm'), howMany('15w'), howMany('2 dozen'), howMany('95011'), howMany('6 way')]);
check('names in an answer', namedIn('Avatar immersion rod 1500 Watt Waterproof aayi hai', NAMES).join() === NAMES[5], namedIn('Avatar immersion rod 1500 Watt Waterproof aayi hai', NAMES));

async function crowd(label, limitMs) {
  const t0 = Date.now(); let worst = 0; const wrong = [];
  await Promise.all(Array.from({ length: 200 }, async (_, k) => {
    const mine = 100 + k; const pick = [NAMES[6], NAMES[8], NAMES[5]][k % 3]; const words = ['mcb box 6 way ka rate', '9w bulb ka rate', '1500w waterproof rod ka rate'][k % 3];
    const own = { role: 'retailer', who: { shop: `Shop ${k}` }, call: async (m, p, b) => (p.split('?')[0].endsWith('/prices') ? { ok: true, prices: Object.fromEntries(b.names.map((n) => [n, mine])), gst: {} } : p.split('?')[0].endsWith('/item-history') ? { ok: true, lines: [] } : call(m, p, b)) };
    const ms = []; const say = async (text) => { const t = Date.now(); ms.push({ role: 'user', content: text }); const r = await Agent.runAgent({ messages: ms, ctx: own }); ms.push({ role: 'assistant', content: r.reply, products: r.products }); worst = Math.max(worst, Date.now() - t); return r; };
    const a = await say(words); if (!a.reply.includes(`Rs ${mine}`) || a.products[0] !== pick) wrong.push([k, a.reply]);
    const n = 5 + (k % 40); const r = await say(`${n} pc add karke order kardo`); if (order(r) !== `${pick.slice(0, 5)}x${n}`) wrong.push([k, r.reply]);
    const w = await say('mera order kab aayega'); if (!/raste/.test(w.reply)) wrong.push([k, w.reply]);
    const z = await say('iska kuch alag batao na yaar'); if (!z.reply) wrong.push([k, 'silent']);
  }));
  check(`${label}: 200 shops, 800 messages, all right`, !wrong.length, wrong.slice(0, 3)); check(`${label}: the slowest answer`, worst < limitMs, worst);
  console.log(`  ${label}: all 800 in ${Date.now() - t0} ms, slowest ${worst} ms`);
}
await crowd('models at their limit', 3000);
await new Promise((r) => setTimeout(r, 16000));  let slowAsked = 0;
globalThis.fetch = async (u, init) => { slowAsked++; await new Promise((res, rej) => { const t = setTimeout(res, 1500); init?.signal?.addEventListener('abort', () => { clearTimeout(t); rej(Object.assign(new Error('x'), { name: 'AbortError' })); }); }); return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content: 'Ji, bataiye kya dekhna hai.' } }] }), { status: 200 }); };
await crowd('slow models', 8000);
console.log(`  slow models were asked ${slowAsked} times`); check('the slow models were really asked', slowAsked > 0, slowAsked);
check('nothing was ordered by itself', !posted.some((p) => /orders|complaint|support|promise/.test(p)), posted);
console.log(`\nshopTalk: ${pass} passed, ${fails.length} failed`); process.exit(fails.length ? 1 : 0);
