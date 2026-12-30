// What a login may see of the system pages: the owner sees everything, the others only what is running (yes or no).
const yesNo = (part) => (part && typeof part === 'object' ? Object.fromEntries(Object.entries(part).filter(([, v]) => typeof v === 'boolean')) : null);

export function statusFor(user, full) {
  if (user?.role === 'Admin' || !full) return full;
  return {
    ok: full.ok !== false, limited: true, checkedAt: full.checkedAt,
    bi: yesNo(full.bi), tally: yesNo(full.tally), bridge: yesNo(full.bridge), localAi: yesNo(full.localAi), whatsappBridge: yesNo(full.whatsappBridge),
  };
}
