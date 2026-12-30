import Database from 'better-sqlite3';
import { configureLocalMetaDb } from './metaDbRuntime.mjs';
import { configureLocalWarehouse } from './warehouseRuntime.mjs';
import { holdLine, labelled, runLabelled, startHeldLog } from './heldLog.mjs';

const mem = new Database(':memory:');
configureLocalMetaDb(() => mem);
configureLocalWarehouse({ listCompanies: () => ({ companies: [] }), getWarehouse: () => { throw new Error('no books'); }, resolveWarehouses: () => [] });

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const hold = (ms) => { const end = Date.now() + ms; while (Date.now() < end) {  } };

console.log('\n--- the line ---');
check('it names what ran in the hold, longest first', holdLine(5000, [{ what: 'GET /api/a', ms: 900 }, { what: 'job: bill snapshots', ms: 4000 }], []) === '  Server held for 5.0 s; ran in it: job: bill snapshots (4.0 s) | GET /api/a (0.9 s)', holdLine(5000, [{ what: 'GET /api/a', ms: 900 }, { what: 'job: bill snapshots', ms: 4000 }], []));
check('with nothing named it says so', /no label/.test(holdLine(3000, [], [])));
check('what was already open is added', /open then: GET \/api\/b \(1 s\)/.test(holdLine(3000, [], ['GET /api/b (1 s)'])));

console.log('\n--- a labelled timer job is named in its hold ---');
{
  const said = []; const warn = console.warn; console.warn = (...a) => said.push(a.join(' '));
  startHeldLog({ thresholdMs: 600 });
  await wait(300);
  const r = labelled('promise check', (n) => { hold(900); return n + 1; })(1);
  await wait(400);
  console.warn = warn;
  check('the job still returns its answer', r === 2 && runLabelled('x', () => 5) === 5);
  check('the log names it', said.some((l) => /Server held for .*ran in it: job: promise check \(0\.9 s\)/.test(l)), said);
}

console.log('\n--- the insights take turns with everybody else ---');
{
  const Insights = await import('./aiStrategyInsights.mjs');
  let turns = 0; const names = [];
  const opts = { firm: '__combined__', pause: async () => { turns++; }, label: (n, fn) => { names.push(n); return fn(); } };
  const a = Insights.warmTopInsights(opts); const b = Insights.warmTopInsights(opts);
  check('two jobs asking at once share one run', a === b);
  await a;
  check('the thread is given back after every insight', turns > 10 && turns === names.length, { turns, names: names.length });
  check('each one is named for the log', names.every((n) => /^AI insight \w+ \(__combined__\)$/.test(n)), names.slice(0, 3));
  const got = Insights.getTopInsights({ firm: '__combined__', limit: 4 });
  check('the page then reads the result', Array.isArray(got.insights) && got.totalFound === got.insights.length, got);
  const before = names.length; await Insights.warmTopInsights(opts);
  check('a fresh result is not worked out again', names.length === before);
}

console.log(`\nheldLog: ${pass} passed, ${fails.length} failed`);
if (fails.length) console.log('FAILED:', fails.join(', '));
process.exit(fails.length ? 1 : 0);
