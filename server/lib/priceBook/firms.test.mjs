import test from 'node:test';
import assert from 'node:assert/strict';
import { setFirmNames } from '../companyProfileCore.mjs';
import { firmCore, firmLabel } from './firms.mjs';

test('two companies whose names differ by a number stay two companies', () => {
  assert.notEqual(firmCore('Quill Traders 1'), firmCore('Quill Traders 2'));
  assert.equal(firmCore('Quill Traders 1 (Testing)') === firmCore('Quill Traders 2'), false);
  assert.notEqual(firmCore('क्विल 1'), firmCore('क्विल 2'));
});

test('the books of two years, and any capitals, are one company', () => {
  assert.equal(firmCore('Quill Traders 2025-26'), firmCore('QUILL TRADERS 2026-27'));
  assert.equal(firmCore('Alpha Electricals from 1-Apr'), firmCore('Alpha'));
});

test('a company is shown with its own name, & and capitals too', () => {
  setFirmNames(['Quill Pumps & Motors 2026-27', 'KVR Wires', 'क्विल 2']);
  assert.equal(firmLabel(firmCore('Quill Pumps & Motors')), 'Quill Pumps & Motors');
  assert.equal(firmLabel(firmCore('KVR Wires')), 'KVR Wires');
  assert.equal(firmLabel(firmCore('क्विल 2')), 'क्विल 2');
});
