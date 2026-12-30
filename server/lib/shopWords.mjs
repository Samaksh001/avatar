export const SHOP_WORDS = new Map([
  ['pankha', 'fan'], ['pankhe', 'fan'], ['pankhaa', 'fan'], ['panka', 'fan'], ['pankho', 'fan'], ['fans', 'fan'],
  ['taar', 'wire'], ['taaar', 'wire'], ['wires', 'wire'],
  ['geezer', 'geyser'], ['gizer', 'geyser'], ['geysers', 'geyser'], ['geezers', 'geyser'], ['geaser', 'geyser'], ['geysar', 'geyser'], ['geyzer', 'geyser'],
  ['gyser', 'geyser'], ['gysers', 'geyser'], ['gysar', 'geyser'], ['gijar', 'geyser'], ['gijer', 'geyser'], ['gizar', 'geyser'], ['giser', 'geyser'], ['gisar', 'geyser'], ['gizzer', 'geyser'],
  ['balb', 'bulb'], ['bulbs', 'bulb'], ['baton', 'batten'],
]);

export const WATER_HEATER = /\bwater ?heaters?\b/;
const saidGeyser = (text) => text.split(/\s+/).map((w) => SHOP_WORDS.get(w) || w).join(' ').replace(WATER_HEATER, 'geyser');

export function containsTest(query) {
  const q = String(query || '').trim().toLowerCase();
  const words = saidGeyser(q).split(' ');
  if (!words.includes('geyser')) return (name) => name.includes(q);
  return (name) => name.includes(q) || words.every((w) => (w === 'geyser' ? /geyser|water ?heater/.test(name) : name.includes(w)));
}

export const RETIRED_NAME = /\b(closed|dummy|discontinued|old stock)\b/i;
