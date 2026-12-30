import { callIdentityRaw } from './iamCrossDoBridge.mjs';

export function registerPublicId(env, ctx, { kind, id, companyId, sensitive }) {
  ctx.waitUntil(callIdentityRaw(env, '/identity/public-registry/register', { kind, id: String(id), companyId, sensitive: !!sensitive }).catch((error) => console.error(`public-registry register failed (${kind})`, error)));
}
export async function resolvePublicId(env, { kind, id, sensitive }) {
  const result = await callIdentityRaw(env, '/identity/public-registry/resolve', { kind, id: String(id), sensitive: !!sensitive });
  return result.companyId || null;
}
