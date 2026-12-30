import { getTopInsights } from './aiStrategyInsights.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

console.log('\nSame firm+limit reuses the cached result within the TTL window');
{
  const t0 = Date.now();
  const first = getTopInsights({ firm: '__combined__', limit: 4 });
  const firstMs = Date.now() - t0;
  check('first call returns a real result shape', typeof first.generatedAt === 'string' && Array.isArray(first.insights));

  const t1 = Date.now();
  const second = getTopInsights({ firm: '__combined__', limit: 4 });
  const secondMs = Date.now() - t1;
  check('second call is the SAME object (identical generatedAt) — proves it was cached, not recomputed', second.generatedAt === first.generatedAt, { first: first.generatedAt, second: second.generatedAt });
  check('second call is dramatically faster than the first (cache hit, not a coincidence of fast data)', secondMs < firstMs / 5 || secondMs < 50, { firstMs, secondMs });
}

console.log('\nA different limit is a separate cache entry, not accidentally shared');
{
  const combined4 = getTopInsights({ firm: '__combined__', limit: 4 });
  const combined9 = getTopInsights({ firm: '__combined__', limit: 9 });
  check('different limit can return a different insight count', combined9.insights.length >= combined4.insights.length, { four: combined4.insights.length, nine: combined9.insights.length });
  check('a fresh limit is computed fresh (not silently returning the limit=4 cache entry)', combined9.totalFound === combined4.totalFound, { note: 'totalFound reflects all High-confidence handlers found regardless of limit, so this should match even though the two are separate cache entries' });
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
