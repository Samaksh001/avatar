// Which goods are planned: all without an own brand; the brand and the hand-marked ones with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.AVATAR_DATA_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-'));
const Core = await import('../companyProfileCore.mjs');
const { isPlanned } = await import('./planned.mjs');
const use = (brand) => Core.useProfile({ brand });
const item = { brand: 'Other Co', group: 'Fans', name: 'Demo Fan' };
const marked = { has: (firm, { name }) => firm === 'Quasar Traders' && name === 'Demo Fan' };
const none = { has: () => false };

test('no own brand: everything is planned', () => { use({ mode: 'none' }); assert.equal(isPlanned('Quasar Traders', item, none), true); });
test('own brand: only the brand and hand marks, per firm', () => {
  use({ mode: 'match', name: 'Quasar Gold', words: ['quasar gold'], groups: ['quasar gold'] });
  assert.equal(isPlanned('Quasar Traders', item, none), false);
  assert.equal(isPlanned('Quasar Traders', item, marked), true);
  assert.equal(isPlanned('Orion & Sons', item, marked), false);
  assert.equal(isPlanned('Quasar Traders', { ...item, brand: 'Quasar Gold' }, none), true);
});
