import { callIdentityRaw } from './iamCrossDoBridge.mjs';

const SHARD_OFFSET = 10_000_000_000;

export function encodeShardId(shardId, localId) {
  const shard = Number(shardId);
  const local = Number(localId);
  if (!Number.isFinite(shard) || shard <= 0) throw new Error('encodeShardId: shardId must be a positive integer');
  if (!Number.isFinite(local) || local < 0) throw new Error('encodeShardId: localId must be a non-negative integer');
  return shard * SHARD_OFFSET + local;
}

export function decodeShardId(globalId) {
  const value = Number(globalId);
  if (!Number.isFinite(value) || value < SHARD_OFFSET) return null;
  return { shardId: Math.floor(value / SHARD_OFFSET), localId: value % SHARD_OFFSET };
}

export async function shardIdForCompany(env, companyId) {
  const result = await callIdentityRaw(env, '/identity/hot-companies/shard-id', { companyId });
  return result.shardId ?? null;
}

export async function companyForShard(env, shardId) {
  const result = await callIdentityRaw(env, '/identity/hot-companies/company-for-shard', { shardId });
  return result.companyId || null;
}
