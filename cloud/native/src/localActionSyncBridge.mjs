import { identityStub, localActionStub, forwardLocalAction } from './index.mjs';

const POLL_INTERVAL_MS = 400;
const DEFAULT_TIMEOUT_MS = 25_000; 

export const COMMON_COMPANION_COMPANY_ID = 'alphademo2';

async function activeDeviceIds(env, companyId) {
  const stub = identityStub(env);
  const res = await stub.fetch(new Request(`https://avatar.internal/identity/devices/active-for-company?companyId=${encodeURIComponent(companyId)}`, {
    headers: { 'x-avatar-edge-authorization': env.NATIVE_EDGE_SHARED_SECRET },
  }));
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.ok) throw Object.assign(new Error('Could not resolve the companion device for this company'), { status: 502 });
  return payload.deviceIds || [];
}

export async function resolveCompanion(env, companyId, explicitDeviceId) {
  if (explicitDeviceId) return { deviceId: explicitDeviceId, queueCompanyId: companyId };
  let ids = await activeDeviceIds(env, companyId);
  let queueCompanyId = companyId;
  if (ids.length === 0 && companyId !== COMMON_COMPANION_COMPANY_ID) {
    ids = await activeDeviceIds(env, COMMON_COMPANION_COMPANY_ID);
    queueCompanyId = COMMON_COMPANION_COMPANY_ID;
  }
  if (ids.length === 0) throw Object.assign(new Error('No office PC is connected yet -- connect it as a companion in Devices'), { status: 409 });
  if (ids.length > 1) throw Object.assign(new Error('Multiple companion devices are active for this company -- pass targetDeviceId explicitly'), { status: 409 });
  return { deviceId: ids[0], queueCompanyId };
}

export function queueActor(actor, queueCompanyId) {
  return actor ? { ...actor, companyId: queueCompanyId, authorizedCompanyId: queueCompanyId } : actor;
}

export async function resolveTargetDevice(env, companyId, explicitDeviceId) {
  return (await resolveCompanion(env, companyId, explicitDeviceId)).deviceId;
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

export async function runLocalActionAndAwait(env, { companyId, actor, type, payload, idempotencyKey, targetDeviceId, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const { deviceId, queueCompanyId } = await resolveCompanion(env, companyId, targetDeviceId);
  const stub = localActionStub(env, queueCompanyId);
  const scopedActor = queueCompanyId === companyId ? (actor ? { ...actor, authorizedCompanyId: companyId } : actor) : queueActor(actor, queueCompanyId);
  const createRes = await forwardLocalAction(stub, '/actions/create', {
    method: 'POST', env, actor: scopedActor,
    rawBody: JSON.stringify({ companyId: queueCompanyId, targetDeviceId: deviceId, type, idempotencyKey, payload }),
  });
  const created = await createRes.json().catch(() => null);
  if (!createRes.ok || !created?.ok) throw Object.assign(new Error(String(created?.error || `Could not queue ${type}`)), { status: createRes.status || 502 });
  const jobId = created.job.id;

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const listRes = await forwardLocalAction(stub, '/actions/list?limit=20', { env, actor: scopedActor });
    const listed = await listRes.json().catch(() => null);
    const job = listed?.ok ? (listed.jobs || []).find((j) => j.id === jobId) : null;
    if (job && ['succeeded', 'failed', 'uncertain', 'cancelled', 'expired'].includes(job.status)) return { ok: true, completed: true, job };
    await sleep(POLL_INTERVAL_MS);
  }
  return { ok: true, completed: false, pending: true, jobId, deviceId };
}
