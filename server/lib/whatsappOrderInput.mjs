
const START_PATTERNS = [
  /^order$/,
  /^new order$/,
  /^start order$/,
  /^place (?:an )?order$/,
  /^i (?:want|need|would like) to (?:place )?(?:an )?order$/,
  /^i want to order$/,
  /^order (?:dena|karna|place karna) hai$/,
  /^mujhe order (?:dena|karna|place karna) hai$/,
  /^(?:i )?(?:want|wanna|need|would like|'?d like) to (?:place|give|make|book|send) (?:an |my |a )?order$/,
  /^(?:can|could|may) i (?:place|give|make|send) (?:an |my |a )?order$/,
  /^(?:please )?take (?:my|an) order$/,
  /^order (?:le lo|lelo|lena hai|likho|note karo)$/,
  /^(?:mera )?order (?:likh|note kar) lo$/,
];

function normalized(text) {
  let s = String(text || '')
    .toLowerCase()
    .replace(/[.!?,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lead = /^(?:hey|hi+|hello|namaste|namaskar|good (?:morning|afternoon|evening)|sir|bhai|bhaiya|ji|ok|okay)\s+/;
  const tail = /\s+(?:please|pls|plz|ji|sir|bhai|bhaiya|now|today)$/;
  while (lead.test(s)) s = s.replace(lead, '');
  while (tail.test(s)) s = s.replace(tail, '');
  return s;
}

export const ORDER_START_REPLY = 'Sure, go ahead and write your order.';
export const ORDER_MORE_REPLY = 'Got it. Anything else?';
export const ORDER_CONTINUE_REPLY = 'Sure, go ahead.';
export const ORDER_DONE_REPLY = 'Alright, your order has been uploaded. We will confirm it shortly.';
export const ORDER_NOTHING_REPLY = 'No problem. Message us whenever you want to place an order.';
export const ORDER_CANCELLED_REPLY = 'Okay, I have cancelled this order.';

export function isOrderStartCommand(text) {
  const command = normalized(text);
  return START_PATTERNS.some((pattern) => pattern.test(command));
}

export function stripOrderLeadIn(text) {
  const lines = String(text || '').split(/\r?\n/);
  if (lines.length > 1 && isOrderStartCommand(lines[0])) return lines.slice(1).join('\n').trim();

  const oneLine = String(text || '').trim();
  if (isOrderStartCommand(oneLine)) return '';
  return oneLine
    .replace(/^(?:please\s+)?(?:place\s+)?(?:an?\s+)?order(?:\s*[:\-]\s*|\s+(?=\d))/i, '')
    .trim();
}

export function quantityClarification(lines = []) {
  const missing = lines
    .filter((line) => line && line.qty == null)
    .map((line) => line.raw || line.itemText)
    .filter(Boolean)
    .slice(0, 6);
  const detail = missing.length ? `\nMissing quantity: ${missing.join('; ')}` : '';
  return `Please add quantity and unit for every item.${detail}\nExample: 10 PCS 1mm KEI wire black\nNothing has been saved yet.`;
}
