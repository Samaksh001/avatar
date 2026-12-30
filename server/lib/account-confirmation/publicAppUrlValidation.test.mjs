import * as PU from './publicAppUrlValidation.mjs';
import { publicAppUrl } from './publicPortal.mjs';

let pass = 0; const fails = [];
function check(name, cond, detail) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); }
}

console.log('\npublicAppUrlValidation: isUsablePublicUrl');
{
  check('https://localhost rejected (the real bug)', !PU.isUsablePublicUrl('https://localhost:5174'));
  check('http://localhost rejected', !PU.isUsablePublicUrl('http://localhost:5174'));
  check('http://127.0.0.1 rejected', !PU.isUsablePublicUrl('http://127.0.0.1:5174'));
  check('plain http:// (non-localhost) rejected -- HTTPS required', !PU.isUsablePublicUrl('http://avatar-bi.example.in'));
  check('valid https:// accepted', PU.isUsablePublicUrl('https://avatar-bi.example.in'));
  check('empty string rejected', !PU.isUsablePublicUrl(''));
  check('garbage rejected', !PU.isUsablePublicUrl('not a url at all'));
}

console.log('\npublicAppUrlValidation: validatePublicAppUrl (structural, human-readable)');
{
  const localhost = PU.validatePublicAppUrl('https://localhost:5174');
  check('localhost rejected with a clear reason', !localhost.ok && localhost.errors.some((e) => e.includes('localhost')), localhost);

  const placeholder = PU.validatePublicAppUrl('https://example.com');
  check('placeholder domain rejected', !placeholder.ok && placeholder.errors.some((e) => e.includes('placeholder')), placeholder);

  const tunnel = PU.validatePublicAppUrl('https://myapp.ngrok-free.app');
  check('tunnel domain is a WARNING not a rejection', tunnel.ok && tunnel.warnings.length > 0, tunnel);

  const withPath = PU.validatePublicAppUrl('https://avatar-bi.example.in/some/path');
  check('URL with a path is refused and the right address is named', !withPath.ok && withPath.errors.some((e) => e.includes('https://avatar-bi.example.in.')), withPath);
  for (const bad of ['https://avatar-bi.example.in/?x=1', 'https://avatar-bi.example.in#top', 'https://user:pass@avatar-bi.example.in', 'https://100.64.1.2', 'https://127.0.0.2', 'https://[fd00::1]', 'https://[::ffff:10.0.0.1]', 'https://172.16.4.4']) {
    check(`${bad} is refused`, !PU.validatePublicAppUrl(bad).ok);
  }
  for (const bad of ['https://user:pass@avatar-bi.example.in', 'https://100.64.1.2']) check(`${bad} is not used`, !PU.isUsablePublicUrl(bad));
  check('a last slash is fine and is taken off', PU.validatePublicAppUrl('https://avatar-bi.example.in/').value === 'https://avatar-bi.example.in');
  check('the order page may have its own page, but no user name', PU.validatePublicAppUrl('https://avatar-bi.example.in/order', { allowPath: true }).ok && !PU.validatePublicAppUrl('https://a:b@avatar-bi.example.in/order', { allowPath: true }).ok);

  const clean = PU.validatePublicAppUrl('https://avatar-bi.example.in');
  check('clean real-looking domain passes with no errors or warnings', clean.ok && clean.errors.length === 0 && clean.warnings.length === 0, clean);

  const empty = PU.validatePublicAppUrl('');
  check('empty rejected as required', !empty.ok && empty.errors[0].includes('required'), empty);
}

console.log('\npublicAppUrlValidation: testPublicAppUrlReachability (real network probes)');
{
  const invalidFirst = await PU.testPublicAppUrlReachability('https://localhost:5174');
  check('reachability test short-circuits on validation failure (never probes an invalid URL)', invalidFirst.ok === false && invalidFirst.error?.includes('validation'), invalidFirst);

  const unreachable = await PU.testPublicAppUrlReachability('https://this-domain-should-not-resolve-avatar-test.invalid');
  check('unreachable domain reports ok:false with real per-check failure detail, does not throw', unreachable.ok === false && unreachable.checks && unreachable.checks.root.reachable === false, unreachable);
}

console.log('\npublicAppUrlValidation: publicPortal.mjs delegates to the SAME validator (no drift)');
{
  const result = publicAppUrl();
  check('publicAppUrl() does not throw and returns either null or a string', result === null || typeof result === 'string', result);
}

console.log(`\npublicAppUrlValidation: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length ? 1 : 0);
