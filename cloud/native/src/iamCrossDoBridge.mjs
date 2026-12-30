import { withIamLookupScope } from '../../../server/lib/iamLookupScope.mjs';

function identityStub(env) {
  if (!env.NATIVE_EDGE_SHARED_SECRET || !env.AVATAR_IDENTITY) throw new Error('Identity service is not configured');
  return env.AVATAR_IDENTITY.get(env.AVATAR_IDENTITY.idFromName('avatar-identity-v1'));
}

export async function callIdentity(env, path, body) {
  const payload = await callIdentityRaw(env, path, body);
  if (!payload?.ok) throw new Error(String(payload?.error || `Identity bridge call to ${path} failed`));
  return payload;
}

export async function callIdentityRaw(env, path, body) {
  const response = await identityStub(env).fetch(new Request(`https://avatar.internal${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET },
    body: JSON.stringify(body),
  }));
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(String(payload?.error || `Identity bridge call to ${path} failed`));
  return payload;
}

export async function withIamCrossDoBridge(env, ctx, { need = [], run }) {
  let reads = {};
  if (need.length) {
    const payload = await callIdentity(env, '/identity/lookups', { need });
    reads = payload.lookups || {};
  }
  const snapshot = {
    salesmanProfileIndex: reads.salesmanProfileIndex ? new Map(reads.salesmanProfileIndex) : undefined,
    users: reads.users,
    permissionsByRole: reads.permissionsByRole,
    salesmanProfiles: reads.salesmanProfiles,
    seniorMappings: reads.seniorMappings,
    scoreWeights: reads.scoreWeights,
    classificationRules: reads.classificationRules,
    accountConfirmationSettings: reads.accountConfirmationSettings,
  };
  const { result, queued } = withIamLookupScope(snapshot, run);
  if (queued.notifications.length || queued.audits.length) {
    const flush = callIdentity(env, '/identity/apply-queued-writes', { notifications: queued.notifications, audits: queued.audits })
      .catch((error) => console.error('Queued identity write flush failed', error));
    if (ctx?.waitUntil) ctx.waitUntil(flush); else await flush;
  }
  return result;
}
