// The company's own names must reach every text, the order reader, the reports and the AI answers. Made-up names only.
import assert from 'node:assert/strict';
import * as C from './companyProfileCore.mjs';
import { onlyCompany } from './firmScope.mjs';
import { OWN_BRAND, isOwnGoods } from './util.mjs';
import { detectBrand, reviewOrderLine } from './aiOrderWriterCore.mjs';
import { familyOfItem, suggestItemsFor } from './productHealth.mjs';
import { nearDays, readOwnerQuestion, sameDaysBefore } from './ownerQuestions.mjs';
import { levelsOf } from './expenses/serviceCost.mjs';
import { leavesOut } from './aiAnalyst.mjs';
import { companyNamedIn } from './aiCompanyMention.mjs';

let n = 0; const t = (name, fn) => { C.resetProfile(); fn(); n += 1; console.log('  ok', name); };
const orchid = { app: { name: 'Voltaro One' }, brand: { mode: 'match', name: 'Orchid', words: ['orchid'], groups: ['Orchid Fans', 'Brightline'], otherWords: [], shopsSeeOnlyOwn: false } };

t('the brand name never becomes the app name, and names from the books stay as they are', () => {
  assert.ok(C.useProfile(orchid).ok);
  C.setBookNames(['Avatar Traders (Kota)']);
  assert.equal(C.brandText('Avatar Traders (Kota)'), 'Avatar Traders (Kota)');
  assert.match(C.brandText('Welcome to Avatar.'), /Voltaro One/);
  assert.equal(C.brandText('Avatar sales'), 'Orchid sales');
  C.setBookNames([]);
});
t('two companies cannot share a short name, typed or automatic', () => {
  C.setFirmNames(['Orchid Pumps & Motors', 'Zenith Cables Pvt Ltd']);
  assert.equal(C.sameShortNames({ ...C.profile(), firms: { 'Orchid Pumps & Motors': { short: 'Zenith' } } }), true);
  assert.equal(C.sameShortNames(C.profile()), false);
  assert.equal(C.sameShortNames({ ...C.profile(), firms: { 'Orchid Pumps & Motors': { short: 'Zenith Cables Pvt Ltd' }, 'Zenith Cables Pvt Ltd': { short: 'ZEN' } } }), true);
  C.setFirmNames([]);
});
t('own words reach labels, and leave names of shops alone', () => {
  assert.ok(C.useProfile({ words: { Retailer: 'डीलर', Electrician: 'Plumber', Salesman: 'Field Rep' } }).ok);
  assert.equal(C.labelText('Retailer 360'), 'डीलर 360');
  assert.equal(C.labelText('Electrician Meet'), 'Plumber Meet');
  assert.equal(C.labelText('72 retailers'), '72 डीलर');
  assert.equal(C.labelText('Retailer Electricals'), 'Retailer Electricals');
  assert.equal(C.labelText('Salesman Traders Jaipur'), 'Salesman Traders Jaipur');
});
t('closing Shortages does not close Dispatch', () => {
  assert.ok(C.useProfile({ modulesOff: ['/dispatch-shortage?tab=shortage'] }).ok);
  assert.equal(!!C.pageOff('/dispatch-shortage?tab=shortage'), true);
  assert.equal(!!C.pageOff('/dispatch-shortage'), false);
});
t('one company is that company; two are not', () => {
  assert.ok(onlyCompany([{ key: 'Quasar Traders', name: 'Quasar Traders' }]));
  assert.ok(!onlyCompany([{ key: 'A', name: 'A' }, { key: 'B', name: 'B' }]));
});
t('own goods are found by the chosen groups, not by one fixed word', () => {
  assert.ok(C.useProfile(orchid).ok);
  assert.equal(OWN_BRAND, '__own__');
  assert.equal(!!isOwnGoods({ name: '42001 Dry Iron', rootStockGroup: 'Brightline', directStockGroup: 'Brightline Appliances' }), true);
  assert.equal(!!isOwnGoods({ name: '41001 House Wire', rootStockGroup: 'Norwell', directStockGroup: 'Norwell Wires' }), false);
});
t('the order reader and product health know the own brand by its name', () => {
  assert.ok(C.useProfile(orchid).ok);
  assert.equal(detectBrand('Orchid ceiling fan 5 pc'), detectBrand('Orchid fan'));
  assert.ok(detectBrand('Orchid ceiling fan 5 pc'));
  assert.ok(familyOfItem('Orchid Fans', '32001 Ceiling Fan Breeze 1200mm Brown'));
  assert.ok(reviewOrderLine);
});
t('questions: tax and paid money are not what we owe suppliers', () => {
  assert.notEqual(readOwnerQuestion('gst payable this month')?.id, 'payables');
  assert.notEqual(readOwnerQuestion('What did we pay suppliers this month?')?.id, 'payables');
  assert.equal(readOwnerQuestion('How much do we owe suppliers?')?.id, 'payables');
});
t('questions: "excluding" is seen, and a running month is compared with the same days', () => {
  assert.equal(leavesOut('sales excluding Orchid this month'), true);
  assert.equal(leavesOut('sales of Orchid this month'), false);
  const now = { name: 'this month', from: '20261201', to: '20261210', before: 'last month' };
  assert.equal(sameDaysBefore(now, { name: 'last month', from: '20261101', to: '20261130' }).to, '20261110');
});
t('a company with a Hindi name is found in a question', () => {
  const list = [{ key: 'गुप्ता एंड संस', name: 'गुप्ता एंड संस' }, { key: 'Beta Pipes', name: 'Beta Pipes' }];
  assert.match(JSON.stringify(companyNamedIn('गुप्ता एंड संस sales this month', list)), /गुप्ता/);
  assert.doesNotMatch(JSON.stringify(companyNamedIn('sales this month', list) || ''), /गुप्ता/);
});
t('questions: every way of leaving something out is seen, in Hindi too', () => {
  for (const q of ['sales without Orchid', 'sales other than Orchid this month', 'sales not including Orchid', 'Orchid के बिना बिक्री', 'Orchid को छोड़कर sales']) assert.equal(leavesOut(q), true, q);
  for (const q of ['Orchid की बिक्री', 'total sales this month']) assert.equal(leavesOut(q), false, q);
});
t('questions: today, yesterday and last week are those days, not the whole year', () => {
  const y = nearDays('Orchid sales yesterday', '20261230');
  assert.equal(y.from, '20261229'); assert.equal(y.to, '20261229');
  assert.ok(nearDays('sales last week', '20261230').from > '20261215');
  assert.ok(!nearDays('sales this year', '20261230'));
});
t('a short name is enough to name the company', () => {
  C.setFirmNames(['Orchid Pumps & Motors', 'Zenith Cables Pvt Ltd']);
  assert.ok(C.useProfile({ firms: { 'Zenith Cables Pvt Ltd': { short: 'ZEN' } } }).ok);
  const list = ['Orchid Pumps & Motors', 'Zenith Cables Pvt Ltd'].map((name) => ({ key: name, name }));
  assert.match(JSON.stringify(companyNamedIn('ZEN sales this month', list)), /Zenith/);
  assert.match(JSON.stringify(companyNamedIn('sales of Orchid Pumps and Motors', list)), /Orchid Pumps/);
  C.setFirmNames([]);
});
t('"from" is cut off a company name only before a date', () => {
  assert.equal(C.firmTag('Direct From Mill'), 'Direct From Mill');
  assert.equal(C.firmTag('Quasar Traders from 1-Apr-25'), 'Quasar Traders');
});
t('a Hindi brand word is a whole word, and book names keep their own words', () => {
  assert.ok(C.useProfile({ brand: { mode: 'match', name: 'राम', words: ['राम'], groups: [], otherWords: [], shopsSeeOnlyOwn: false }, words: { Beat: 'Route' } }).ok);
  assert.equal(C.mentionsOwnBrand('राम पंखा'), true);
  assert.equal(C.mentionsOwnBrand('रामपुर वायर'), false);
  C.setBookNames(['Beat Electronics']);
  assert.equal(C.wordText('Beat Electronics'), 'Beat Electronics');
  assert.equal(C.wordText('Beat plan'), 'Route plan');
  C.setBookNames([]);
});
t('a company with no own brand has the service cost of all its goods', () => {
  assert.ok(C.useProfile({ brand: { mode: 'none', name: '', words: [], groups: [], otherWords: [], shopsSeeOnlyOwn: false } }).ok);
  assert.equal(levelsOf({ rootStockGroup: 'Norwell', stockGroupPath: 'Norwell / Norwell Wires' }).avatar, true);
  assert.ok(familyOfItem('Norwell / Norwell Wires', '41001 House Wire'));
  assert.ok(C.useProfile(orchid).ok);
  assert.equal(levelsOf({ rootStockGroup: 'Norwell', stockGroupPath: 'Norwell / Norwell Wires' }).avatar, false);
  assert.equal(familyOfItem('Norwell / Norwell Wires', '41001 House Wire'), null);
});
assert.ok(suggestItemsFor);
console.log(`${n} passed`);
