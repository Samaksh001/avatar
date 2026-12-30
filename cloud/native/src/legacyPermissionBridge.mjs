import * as Iam from '../../../server/lib/iamDirectory.mjs';
import * as Perm from '../../../server/lib/permissions.mjs';

export function resolveLegacyActor(nativeActor) {
  const email = String(nativeActor?.email || '').trim().toLowerCase();
  if (!email) return null;
  const match = Iam.listUsers().find((user) => user.active && String(user.email || '').trim().toLowerCase() === email);
  return match || null;
}

export function actorHasCapability(nativeActor, capability) {
  const legacy = resolveLegacyActor(nativeActor);
  if (!legacy) {
    const nativeRole = String(nativeActor?.role || '').toLowerCase();
    return capability === 'viewAccountConfirmation' && ['owner', 'admin', 'member', 'viewer'].includes(nativeRole);
  }
  return legacy.role === 'Admin' || Perm.can(legacy, capability);
}

export function actorHasAnyCapability(nativeActor, capabilities) {
  return capabilities.some((capability) => actorHasCapability(nativeActor, capability));
}

export function actorHasRole(nativeActor, roles) {
  const legacy = resolveLegacyActor(nativeActor);
  if (!legacy) return false;
  return legacy.role === 'Admin' || roles.includes(legacy.role);
}

export function actorCanViewFirm(nativeActor, firm) {
  const legacy = resolveLegacyActor(nativeActor);
  return !!legacy && Perm.canViewFirm(legacy, firm);
}

export function actorVisibleSalesmanUserIds(nativeActor) {
  const legacy = resolveLegacyActor(nativeActor);
  return legacy ? Perm.visibleSalesmanUserIds(legacy) : [];
}

export function actorSalesmanGroups(nativeActor) {
  const legacy = resolveLegacyActor(nativeActor);
  if (!legacy || (legacy.role !== 'Salesman' && legacy.role !== 'Senior Salesman')) return null;
  const ids = Perm.visibleSalesmanUserIds(legacy);
  if (ids === null) return null;
  const wanted = new Set(ids.map(Number));
  const names = new Set();
  for (const profile of Iam.listSalesmanProfiles()) {
    if (!wanted.has(Number(profile.userId)) || !profile.active) continue;
    for (const name of [profile.linkedLedgerGroup, profile.salesmanName, profile.linkedTallyName, profile.linkedRoute]) if (name) names.add(String(name));
  }
  return [...names];
}

export function resolveSalesmanScope(nativeActor) {
  const legacy = resolveLegacyActor(nativeActor);
  if (!legacy) return { ok: false, reason: 'no_legacy_account' };
  const profile = Iam.getSalesmanProfileByUserId(legacy.id);
  if (!profile || !profile.active) return { ok: false, reason: 'not_a_salesman', legacyUser: legacy };
  const visibleSalesmanUserIds = Perm.visibleSalesmanUserIds(legacy);
  return { ok: true, legacyUser: legacy, profile, visibleSalesmanUserIds };
}
