// Words must arrive as words. A list or an object in these fields is refused before any page code reads it.
const TEXT = new Set(['firm', 'retailerledgername', 'retailer', 'ledger', 'search', 'q', 'note', 'reason', 'username', 'mobile', 'title', 'noorderreason']);
const LISTS = new Set(['memberids', 'userids']);

export function badField(values) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) return null;
  for (const [key, value] of Object.entries(values)) {
    const k = key.toLowerCase();
    if (TEXT.has(k) && value && typeof value === 'object') return `"${key.slice(0, 40)}" must be plain text.`;
    if (LISTS.has(k) && value != null && !Array.isArray(value)) return `"${key.slice(0, 40)}" must be a list.`;
  }
  return null;
}

export function textFields(req, res, next) {
  const bad = badField(req.query) || badField(req.body);
  return bad ? res.status(400).json({ ok: false, error: bad }) : next();
}
