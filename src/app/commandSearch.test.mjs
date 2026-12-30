import assert from 'node:assert/strict';
import { matchKind, orderResults, searchWords } from './commandSearch.mjs';

assert.deepEqual(searchWords('उधार किसका'), ['उधार', 'किसका'], 'Hindi words stay whole');
assert.equal(matchKind('उधार', 'Outstanding Receivable udhar उधार'), 'word');
assert.equal(matchKind('who owes', 'Outstanding Receivable who owes money'), 'word');
assert.equal(matchKind('party statement', 'Ledger Statement party supplier'), 'word');
assert.equal(matchKind('gupta', 'Gst Up To A'), 'loose', 'letters in order are only a guess');
assert.equal(matchKind('ram', 'Programs'), 'loose', 'the middle of a word is only a guess');
assert.equal(matchKind('zzq', 'Sales Report'), '');
assert.equal(matchKind('', 'Sales Report'), '');
assert.deepEqual(orderResults(['page'], ['shop'], ['guess']), ['page', 'shop']);
assert.deepEqual(orderResults([], ['shop'], ['guess']), ['shop'], 'a guess never stands above or beside a real shop');
assert.deepEqual(orderResults([], [], ['guess']), ['guess']);
assert.deepEqual(orderResults([], [], ['guess'], false), [], 'no guesses while the shops are still loading');
console.log('commandSearch ok');
