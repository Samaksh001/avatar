import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

let pass = 0; const fails = [];
function check(name, cond) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name); } }

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.join(__dirname, '..', 'index.mjs'), 'utf8');
const lines = src.split('\n');
const routeRe = /^\s*app\.(get|post|put|delete)\(\s*'([^']+)'/;
const routes = [];
lines.forEach((line, i) => {
  const m = line.match(routeRe);
  if (m) routes.push({ line: i + 1, method: m[1], path: m[2] });
});

function segsOf(p) { return p.split('/').filter(Boolean); }
function matches(paramSegs, staticSegs) {
  if (paramSegs.length !== staticSegs.length) return false;
  for (let i = 0; i < paramSegs.length; i++) {
    const a = paramSegs[i];
    if (a.startsWith(':')) continue;
    if (a !== staticSegs[i]) return false;
  }
  return true;
}

console.log('\nRoute-shadowing scan (server/index.mjs)');
check('found a substantial number of routes (parser sanity check)', routes.length > 100);

const shadowed = [];
for (let i = 0; i < routes.length; i++) {
  const a = routes[i];
  const aSegs = segsOf(a.path);
  if (!aSegs.some((s) => s.startsWith(':'))) continue;
  for (let j = i + 1; j < routes.length; j++) {
    const b = routes[j];
    if (b.method !== a.method) continue;
    const bSegs = segsOf(b.path);
    if (bSegs.some((s) => s.startsWith(':'))) continue;
    if (matches(aSegs, bSegs)) shadowed.push({ shadowedBy: a, shadows: b });
  }
}

check('no static route is shadowed by an earlier param route', shadowed.length === 0);
if (shadowed.length) {
  shadowed.forEach((s) => console.log(`    SHADOW: ${s.shadows.method.toUpperCase()} ${s.shadows.path} (line ${s.shadows.line}) is unreachable — matched first by ${s.shadowedBy.method.toUpperCase()} ${s.shadowedBy.path} (line ${s.shadowedBy.line})`));
}

check("GET /api/retailers/score-weights registered before /api/retailers/:id", (() => {
  const weights = routes.find((r) => r.method === 'get' && r.path === '/api/retailers/score-weights');
  const byId = routes.find((r) => r.method === 'get' && r.path === '/api/retailers/:id');
  return !!weights && !!byId && weights.line < byId.line;
})());
check("GET /api/tasks/audit-log registered before /api/tasks/:id", (() => {
  const auditLog = routes.find((r) => r.method === 'get' && r.path === '/api/tasks/audit-log');
  const byId = routes.find((r) => r.method === 'get' && r.path === '/api/tasks/:id');
  return !!auditLog && !!byId && auditLog.line < byId.line;
})());

console.log(`\nrouteShadowing: ${pass} passed, ${fails.length} failed`);
if (fails.length) { fails.forEach((f) => console.log('  -', f)); process.exit(1); }
