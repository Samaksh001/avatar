import { startVisit, endVisit, getVisit, resolveVisitPhotoPath, suspiciousAccuracy, VISIT_REASONS, configureVisitPhotoStorage } from './fieldForce.mjs';
import { createLocalVisitPhotoStorage } from './fieldForcePhotoStorage.mjs';
import { DATA_ROOT } from '../appPaths.mjs';
import { getProfile } from './retailerStore.mjs';
import { openMetaDb } from './metaDb.mjs';
import fs from 'fs';
import path from 'path';

configureVisitPhotoStorage(createLocalVisitPhotoStorage(DATA_ROOT));
const VISIT_PHOTOS_ROOT = path.join(DATA_ROOT, 'visit-photos');

let pass = 0; const fails = [];
function check(name, cond, detail) { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, detail === undefined ? '' : '-> ' + JSON.stringify(detail)); } }

const FIRM = 'Alpha Electricals Testing';
const RETAILER = `SYNCTEST_FF_RETAILER_${Date.now()}`;
const visitIds = [];

console.log('\nsuspiciousAccuracy — weak heuristic, not a hard block');
check('0m is suspicious', suspiciousAccuracy(0) === true);
check('negative is suspicious (defensive)', suspiciousAccuracy(-1) === true);
check('5m is normal', suspiciousAccuracy(5) === false);
check('null (no reading) is not flagged', suspiciousAccuracy(null) === false);

console.log('\nFirst visit to a retailer with no known location bootstraps it as self_reported');
{
  const r = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999101, userName: 'Test Salesman', lat: 29.0, lng: 79.0, accuracy: 12 });
  check('ok', r.ok === true, r);
  check('firstGpsCaptured', r.firstGpsCaptured === true, r);
  check('distance is 0 for the bootstrapping visit itself', r.distanceFromRetailerM === 0, r);
  check('gpsSourceUnverified true (nothing admin-verified yet)', r.gpsSourceUnverified === true, r);
  check('accuracyM echoed back', r.accuracyM === 12, r);
  visitIds.push(r.id);
  const profile = getProfile(FIRM, RETAILER);
  check('profile persisted as self_reported', profile?.gps_source === 'self_reported', profile);
}

console.log('\nA second visit far away is compared against that (unverified) location and flagged');
{
  const r = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999102, userName: 'Test Salesman 2', lat: 29.01, lng: 79.0, accuracy: 8 });
  check('ok', r.ok === true, r);
  check('firstGpsCaptured false (location already known)', r.firstGpsCaptured === false, r);
  check('the real distance is kept and the visit is marked far from the shop', r.distanceFromRetailerM > 300 && r.farFromShop === true, r);
  const second = startVisit({ firm: FIRM, retailerLedgerName: `${RETAILER} TWO`, userId: 999102, userName: 'Test Salesman 2', lat: 29.0, lng: 79.0, accuracy: 8 });
  check('a second visit while one is running is refused', second.ok === false && second.status === 409 && !!second.runningVisit, second);
  check('gpsSourceUnverified still true (compared-against location was self-reported)', r.gpsSourceUnverified === true, r);
  visitIds.push(r.id);

  console.log('\nEnding it far from the shop is allowed, flagged, and keeps a reason when one is given');
  const ended = endVisit(r.id, { orderCreated: true, clientEndedAt: new Date().toISOString(), locationMismatchReason: 'Retailer has relocated', endAccuracy: 9 });
  check('ok', ended.ok === true, ended);
  check('flagged as a Location Mismatch for the office', (ended.visit.review_flag || '').includes('Location Mismatch'), ended.visit);
  check('location_mismatch_reason stored', ended.visit.location_mismatch_reason === 'Retailer has relocated', ended.visit);
  check('end_accuracy_m stored', ended.visit.end_accuracy_m === 9, ended.visit);
}

console.log('\nA visit with NO location problem ends cleanly with no reason needed');
{
  check('the far check-in did not move the shop', getProfile(FIRM, RETAILER)?.gps_latitude === 29.0, getProfile(FIRM, RETAILER));
  const r = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999103, userName: 'Test Salesman 3', lat: 29.0, lng: 79.0, accuracy: 6 });
  visitIds.push(r.id);
  check('distance 0 (same spot as the known location)', r.distanceFromRetailerM === 0, r);
  const ended = endVisit(r.id, { orderCreated: true, clientEndedAt: new Date().toISOString() });
  check('ends without any reason prompt', ended.ok === true, ended);
  check('no Location Mismatch flag', !(ended.visit.review_flag || '').includes('Location Mismatch'), ended.visit);
}

console.log('\nPhoto attachment: saved, retrievable, path-traversal-safe');
let savedPhotoAbsPath = null;
{
  const r = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999104, userName: 'Test Salesman 4', lat: 29.0, lng: 79.0 });
  visitIds.push(r.id);
  const tinyJpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABmX/9k=';
  const ended = endVisit(r.id, { orderCreated: true, clientEndedAt: new Date().toISOString(), photoDataUrl: tinyJpeg });
  check('ok', ended.ok === true, ended);
  check('photo_path stored, relative (no drive letter / no leading slash)', !!ended.visit.photo_path && !/^([a-zA-Z]:|\/)/.test(ended.visit.photo_path), ended.visit.photo_path);
  const resolved = resolveVisitPhotoPath(ended.visit.photo_path);
  check('resolves to a real file on disk', !!resolved && fs.existsSync(resolved), resolved);
  check('resolved file lives under VISIT_PHOTOS_ROOT', !!resolved && resolved.startsWith(path.resolve(VISIT_PHOTOS_ROOT)), resolved);
  savedPhotoAbsPath = resolved;

  check('a path-traversal attempt resolves to null', resolveVisitPhotoPath('../../../etc/passwd') === null);
  check('an absolute-path escape attempt resolves to null', resolveVisitPhotoPath('C:/Windows/win.ini') === null);
  check('a nonexistent relative path resolves to null', resolveVisitPhotoPath(`${FIRM.replace(/[^a-zA-Z0-9_-]/g, '_')}/does-not-exist.jpg`) === null);
}

console.log('\nA too-large photo is rejected, not silently truncated or saved');
{
  const r = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999105, userName: 'Test Salesman 5', lat: 29.0, lng: 79.0 });
  visitIds.push(r.id);
  const bigBody = 'A'.repeat(3_000_000);
  const oversized = `data:image/jpeg;base64,${bigBody}`;
  const rejected = endVisit(r.id, { orderCreated: true, clientEndedAt: new Date().toISOString(), photoDataUrl: oversized });
  check('rejected, not silently accepted', rejected.ok === false, rejected);
  check('visit was NOT ended by the failed attempt', getVisit(r.id).time_out === null, getVisit(r.id));
}

console.log('\nA second Start while the visit is still running gives back that visit (one visit, not two)');
{
  const day = { clientStartedAt: new Date().toISOString() };
  const first = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999106, userName: 'Test Salesman 6', lat: 29.01, lng: 79.0, accuracy: 8, ...day });
  visitIds.push(first.id);
  const spot = getProfile(FIRM, RETAILER);
  const second = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999106, userName: 'Test Salesman 6', lat: 29.4, lng: 79.4, accuracy: 8, ...day });
  if (second.id !== first.id) visitIds.push(second.id);
  check('the second Start answers with the same visit', second.ok === true && second.id === first.id && second.alreadyRunning === true, second);
  check('and writes no second row', openMetaDb().prepare('SELECT COUNT(*) c FROM retailer_visits WHERE user_id = 999106').get().c === 1);
  check('and does not move the shop', getProfile(FIRM, RETAILER).gps_latitude === spot.gps_latitude);
  const other = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999107, userName: 'Test Salesman 7', lat: 29.01, lng: 79.0, accuracy: 8, ...day });
  visitIds.push(other.id);
  check('another salesman at the same shop gets his own visit', other.ok === true && other.id !== first.id && !other.alreadyRunning, other);
  endVisit(first.id, { orderCreated: false, author: 'Test' });
  const later = startVisit({ firm: FIRM, retailerLedgerName: RETAILER, userId: 999106, userName: 'Test Salesman 6', lat: 29.01, lng: 79.0, accuracy: 8, ...day });
  visitIds.push(later.id);
  check('after that visit is ended he can start a new one at the shop the same day', later.ok === true && later.id !== first.id && !later.alreadyRunning, later);
}

{
  const db = openMetaDb();
  const del = db.prepare('DELETE FROM retailer_visits WHERE id = ?');
  for (const id of visitIds) del.run(id);
  db.prepare('DELETE FROM retailer_profiles WHERE firm = ? AND ledger_name = ?').run(FIRM, RETAILER);
  if (savedPhotoAbsPath && fs.existsSync(savedPhotoAbsPath)) fs.unlinkSync(savedPhotoAbsPath);
  const leftoverVisits = db.prepare('SELECT COUNT(*) c FROM retailer_visits WHERE retailer_ledger_name = ?').get(RETAILER).c;
  const leftoverProfile = db.prepare('SELECT COUNT(*) c FROM retailer_profiles WHERE ledger_name = ?').get(RETAILER).c;
  check('all test visit rows cleaned up', leftoverVisits === 0, leftoverVisits);
  check('test profile cleaned up', leftoverProfile === 0, leftoverProfile);
  check('test photo file removed', !savedPhotoAbsPath || !fs.existsSync(savedPhotoAbsPath));
}

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) { console.log('FAILED:', fails.join(', ')); process.exit(1); }
