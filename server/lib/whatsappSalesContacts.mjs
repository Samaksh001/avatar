
// People a shop can call, by state in small letters without spaces, and 'other' for everywhere else:
//   rajasthan: [{ name: 'Asha', phone: '98xxxxxx01' }],
export const SALES_CONTACTS = Object.freeze({
  other: [],
});

export function regionForShop(shop) {
  const state = String(shop?.state || '').toLowerCase().replace(/[^a-z]/g, '');
  return Object.hasOwn(SALES_CONTACTS, state) ? state : 'other';
}

export function salesContactList(region) {
  return (SALES_CONTACTS[region] || SALES_CONTACTS.other).map((c) => `${c.name}: ${c.phone}`).join('\n');
}

export function salesContactReply(region, { hi = false } = {}) {
  const list = salesContactList(region);
  return hi
    ? `Zaroor. Apne area ki sales team se seedha call ya WhatsApp par baat kijiye:\n\n${list}\n\nHamari team yahan bhi jawab degi.`
    : `Sure. You can call or WhatsApp our sales team for your area directly:\n\n${list}\n\nOur team will also reply here.`;
}
