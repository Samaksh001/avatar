import { clientIpFromRequest, expressTrustProxySetting, isTrustedProxyEnabled } from './proxyTrust.mjs';

let passed = 0; const failed = [];
function check(name, condition) { if (condition) { passed++; console.log('  PASS', name); } else { failed.push(name); console.log('  FAIL', name); } }

check('proxy trust is opt-in', !isTrustedProxyEnabled());
check('only explicit true enables proxy trust', isTrustedProxyEnabled('true') && isTrustedProxyEnabled('TRUE') && !isTrustedProxyEnabled('1'));
check('Express setting mirrors the opt-in policy', expressTrustProxySetting('true') === 'loopback' && expressTrustProxySetting('false') === false);
check('uses Express-derived IP, never raw forwarded header', clientIpFromRequest({ ip: '198.51.100.8', headers: { 'x-forwarded-for': '203.0.113.99' } }) === '198.51.100.8');
check('falls back to socket peer', clientIpFromRequest({ socket: { remoteAddress: '127.0.0.1' } }) === '127.0.0.1');
check('malformed request has a safe fallback', clientIpFromRequest({}) === 'unknown');

console.log(`\nproxyTrust: ${passed} passed, ${failed.length} failed`);
if (failed.length) process.exit(1);
