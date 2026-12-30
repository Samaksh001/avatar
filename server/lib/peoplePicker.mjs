import * as Iam from './iamDirectory.mjs';

const squash = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');

export function pickerRows(users, { showLogin = true } = {}) {
  const list = (users || []).filter(Boolean);
  const counts = new Map();
  for (const u of list) counts.set(squash(u.name), (counts.get(squash(u.name)) || 0) + 1);
  let areaOf = new Map();
  try { areaOf = new Map(Iam.listSalesmanProfiles().filter((p) => p.userId).map((p) => [Number(p.userId), p.linkedLedgerGroup || p.linkedRoute || ''])); } catch {  }
  return list.map((u) => {
    const firms = (u.firmAccess || []).filter(Boolean);
    const lookAlike = (counts.get(squash(u.name)) || 0) > 1;
    const area = areaOf.get(Number(u.id)) || '';
    const bits = [u.role];
    if (area) bits.push(area);
    else if (firms.length === 1) bits.push(firms[0]);
    if (lookAlike) bits.push(showLogin && u.username ? `sign-in ${u.username}` : `user no. ${u.id}`);
    return { id: u.id, name: u.name, role: u.role, firms, hint: bits.filter(Boolean).join(' · '), lookAlike };
  });
}

export function taskAssignees(user, { juniorsOf } = {}) {
  const active = Iam.listUsers().filter((u) => u.active && Iam.ROLES.includes(u.role));
  if (user && user.role === 'Senior Salesman') {
    const mine = new Set([Number(user.id), ...((juniorsOf ? juniorsOf(user.id) : Iam.juniorsOf(user.id)) || []).map(Number)]);
    return pickerRows(active.filter((u) => mine.has(Number(u.id))));
  }
  return pickerRows(active);
}
