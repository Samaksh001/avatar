import test from 'node:test';
import assert from 'node:assert/strict';
import { isAvatarOnly, otherBrandWords, dropBrandWords } from './avatarOnly.mjs';

test('Avatar-only = at least 98% of this year\'s item value', () => {
  assert.equal(isAvatarOnly({ totalSales: 100000, avatarSales: 100000 }), true);
  assert.equal(isAvatarOnly({ totalSales: 100000, avatarSales: 98500 }), true);
  assert.equal(isAvatarOnly({ totalSales: 100000, avatarSales: 90000 }), false);
  assert.equal(isAvatarOnly({ totalSales: 0, avatarSales: 0 }), false); 
  assert.equal(isAvatarOnly({ totalSales: 5000, avatarSales: 0 }), false);
});

test('brand words: other brands only, never a word Avatar items use', () => {
  const words = otherBrandWords(['AVATAR', 'HAVELLS', 'Orient Electric', 'RR KABEL', 'UNBRANDED 2'], [{ n: 'Avatar 9w Electric Bulb', c: 'Bulb' }]);
  assert.deepEqual(words, ['havells', 'kabel', 'orient', 'unbranded']);
});

test('drop brand words from a search', () => {
  assert.deepEqual(dropBrandWords(['havells', 'fan'], ['havells', 'orient']), { words: ['fan'], dropped: ['havells'] });
  assert.deepEqual(dropBrandWords(['Havells'], ['havells']), { words: [], dropped: ['Havells'] });
  assert.deepEqual(dropBrandWords(['fan'], []), { words: ['fan'], dropped: [] });
});

test('assistant: a Avatar-only shop asking for another brand gets Avatar', async () => {
  const { toolFor } = await import('./aiAgent.mjs');
  const cat = {
    ok: true, avatarOnly: true, otherBrandWords: ['havells'], brands: ['AVATAR'],
    items: [{ n: 'Avatar Ceiling Fan 1200mm', b: 'AVATAR', c: 'Fan', u: 'pcs', s: 1 }, { n: 'Avatar 9w Bulb', b: 'AVATAR', c: 'Bulb', u: 'pcs', s: 1 }],
  };
  const c = { get: async () => cat };
  const find = toolFor('retailer', 'find_products');
  const fan = await find.run({ text: 'havells fan' }, c);
  assert.deepEqual(fan.items.map((i) => i.name), ['Avatar Ceiling Fan 1200mm']);
  assert.match(fan.note, /only Avatar/);
  const any = await find.run({ text: 'havells' }, c);
  assert.equal(any.found, 2);
});
