import {
  canonicalRequest, constantTimeEqual, randomSecret, sha256Hex, signBridgeRequest,
  validNonce, validTimestamp, verifyBridgeSignature,
} from '../../cloud/shared/bridgeProtocol.mjs';

let passed = 0; const failures = [];
function check(name, condition) { if (condition) { passed += 1; console.log('  PASS', name); } else { failures.push(name); console.log('  FAIL', name); } }

const secret = 'test-bridge-secret-not-production';
const timestamp = Date.now();
const nonce = 'bridge-test-nonce-1234';
const rawBody = JSON.stringify({ companyId: 'alpha-electricals', runId: 'run-001', records: [{ id: 'a1' }] });
const path = '/api/bridge/sync-chunks';

const signature = await signBridgeRequest({ secret, method: 'POST', path, timestamp, nonce, rawBody });
check('signature uses versioned header form', /^v1=[a-f0-9]{64}$/.test(signature));
check('valid signed request verifies', await verifyBridgeSignature({ secret, method: 'POST', path, timestamp, nonce, rawBody, suppliedSignature: signature }));
check('body tampering is rejected', !(await verifyBridgeSignature({ secret, method: 'POST', path, timestamp, nonce, rawBody: rawBody.replace('a1', 'a2'), suppliedSignature: signature })));
check('path replay is rejected', !(await verifyBridgeSignature({ secret, method: 'POST', path: '/api/bridge/sync-complete', timestamp, nonce, rawBody, suppliedSignature: signature })));
check('method replay is rejected', !(await verifyBridgeSignature({ secret, method: 'GET', path, timestamp, nonce, rawBody, suppliedSignature: signature })));
check('expired request is rejected', !(await verifyBridgeSignature({ secret, method: 'POST', path, timestamp: timestamp - 600_000, nonce, rawBody, suppliedSignature: signature })));
check('malformed nonce is rejected', !validNonce('too-short') && validNonce(nonce));
check('timestamp tolerance is bounded', validTimestamp(timestamp, timestamp + 299_999) && !validTimestamp(timestamp, timestamp + 300_001));
check('constant comparison accepts equality and rejects difference', constantTimeEqual('same', 'same') && !constantTimeEqual('same', 'different'));
check('request canonicalization binds every component', canonicalRequest({ method: 'post', path, timestamp: 1, nonce: 'n', bodyHash: 'ABC' }).includes('POST\n/api/bridge/sync-chunks\n1\nn\nabc'));
check('digest is stable', (await sha256Hex('abc')) === 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
check('generated device secret is nonempty and URL-safe', /^[A-Za-z0-9_-]{40,}$/.test(randomSecret()));

console.log(`\ncloudBridgeProtocol: ${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
