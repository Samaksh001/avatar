import assert from 'node:assert/strict';
import { checkSettings, valueProblem } from './settingsCheck.mjs';

let n = 0; const t = (name, fn) => { fn(); n += 1; console.log('  ok', name); };
const RULES = {
  days: { label: 'Overdue days', type: 'int', min: 0, max: 365 }, weight: { label: 'Weight', type: 'number', min: 0, max: 1 }, start: { label: 'Day start', type: 'time' },
  web: { label: 'Web address', type: 'url' }, mail: { label: 'Email', type: 'email' }, tel: { label: 'Phone', type: 'phone' }, on: { label: 'Reminders', type: 'flag' }, list: { label: 'Days', type: 'days', min: 1, max: 90 },
  name: { label: 'Name', type: 'text', blank: false, max: 10 },
};
const refused = (patch, word) => assert.throws(() => checkSettings(patch, RULES), (e) => e.status === 400 && e.message.includes(word) && e.field === Object.keys(patch)[0], JSON.stringify(patch));
t('impossible values are refused with a 400 that names the field', () => {
  for (const v of [-5, 'abc', 366, 1.5, '', null, NaN, Infinity, {}, [], true]) refused({ days: v }, 'Overdue days');
  for (const v of [-3, 2]) refused({ weight: v }, 'Weight');
  for (const v of ['25:99', '9:30', '24:00', '09:60', 930]) refused({ start: v }, 'Day start');
  for (const v of ['not a url', 'ftp://x.test', 'javascript:alert(1)', 'https://', 'https://a.test/"onload=x']) refused({ web: v }, 'Web address');
  for (const v of ['not-mail', 'a@b', 'a b@c.test']) refused({ mail: v }, 'Email');
  for (const v of ['12', 'call me']) refused({ tel: v }, 'Phone');
  for (const v of ['yes', 2, null]) refused({ on: v }, 'Reminders');
  for (const v of ['3,x', [0], '3,,7', {}]) refused({ list: v }, 'Days');
  for (const v of ['  ', 'x'.repeat(11), {}]) refused({ name: v }, 'Name');
});
t('good values are saved as clean values', () => {
  assert.deepEqual(checkSettings({ days: '30', weight: '0.5', start: '09:30', web: 'https://shop.test/a', mail: 'a@b.test', tel: '+91 90000 00001', on: 1, list: '3, 7' }, RULES),
    { days: 30, weight: 0.5, start: '09:30', web: 'https://shop.test/a', mail: 'a@b.test', tel: '+91 90000 00001', on: true, list: '[3,7]' });
  assert.deepEqual(valueProblem(RULES.mail, ' '), { value: '' });
});
t('unknown fields are dropped, or kept when asked; inherited names are ignored', () => {
  assert.deepEqual(checkSettings({ days: 1, junk: 2 }, RULES), { days: 1 });
  assert.deepEqual(checkSettings({ days: 1, other: 2 }, RULES, { keepOthers: true }), { days: 1, other: 2 });
  assert.deepEqual(checkSettings(null, RULES), {}); assert.deepEqual(checkSettings([1], RULES), {});
});
console.log(`settingsCheck: ${n} passed`);
