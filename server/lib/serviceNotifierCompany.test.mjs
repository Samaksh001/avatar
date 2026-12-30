import Database from 'better-sqlite3';
import { runServiceNotifier } from './serviceNotifier.mjs';
import { companyNameOf } from './complaintCompany.mjs';

let pass = 0; const fails = [];
const check = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS', name); } else { fails.push(name); console.log('  FAIL', name, JSON.stringify(detail)); } };

const book = (name, shops) => ({ name, ledgers: new Map(shops.map((s) => [s.toLowerCase(), { name: s, isCustomer: true }])) });
const books = [book('Alpha Electricals From 15-Sep', ['10084 PINE ENTERPRISES (LAKE ROAD)', 'BOTH SHOP']), book('Beta Pipes', ['20001 BETTARA SHOP', 'BOTH SHOP'])];

check('the only book with the shop names the company', companyNameOf({ retailer_ledger_name: '10084 Pine Enterprises (Lake Road)' }, books) === 'Alpha Electricals From 15-Sep');
check('a shop in both books goes by the company it was typed under', companyNameOf({ retailer_ledger_name: 'Both Shop', company: 'Beta Pipes' }, books) === 'Beta Pipes');
check('books still loading: the typed company', companyNameOf({ retailer_ledger_name: '10084 Pine Enterprises (Lake Road)', company: 'Alpha Electricals From 15-Sep' }, null) === 'Alpha Electricals From 15-Sep');
check('nothing known: empty', companyNameOf({ retailer_ledger_name: 'Nobody' }, books) === '');

const db = new Database(':memory:');
db.exec(`
  CREATE TABLE service_centres (id INTEGER PRIMARY KEY, ledger_name TEXT);
  CREATE TABLE service_complaints (id INTEGER PRIMARY KEY, reference TEXT, legacy_reference TEXT, customer_name TEXT, product_name TEXT, service_centre_id INTEGER, firm TEXT, retailer_ledger_name TEXT, company TEXT);
  CREATE TABLE complaint_events (id INTEGER PRIMARY KEY AUTOINCREMENT, complaint_id INTEGER NOT NULL, event_type TEXT NOT NULL, from_status TEXT, to_status TEXT, note TEXT);
  INSERT INTO service_centres VALUES (1, 'Jaipur Service Centre');
  INSERT INTO service_complaints VALUES (211, 'SC-2026-00211', NULL, '10084 Pine Enterprises (Lake Road)', 'Fan', 1, 'Beta Pipes', '10084 Pine Enterprises (Lake Road)', NULL);
  INSERT INTO service_complaints VALUES (300, 'SC-2026-00300', NULL, '20001 Bettara Shop', 'Light', 1, 'Beta Pipes', '20001 Bettara Shop', NULL);
  INSERT INTO service_complaints VALUES (301, 'SC-2026-00301', NULL, 'Walk-in Ravi', 'Light', 1, 'Beta Pipes', NULL, NULL);
  INSERT INTO service_complaints VALUES (302, 'SC-2026-00302', NULL, 'Old Shop', 'Light', 1, 'Beta Pipes', 'Old Shop', 'Alpha Electricals Testing');
`);
const got = [];
const notify = (n) => got.push(n);
const companyOf = (row) => companyNameOf(row, books);
runServiceNotifier({ db, notify, companyOf }); 
db.exec(`
  INSERT INTO complaint_events (complaint_id, event_type, to_status) VALUES (211, 'created', 'New');
  INSERT INTO complaint_events (complaint_id, event_type, from_status, to_status) VALUES (211, 'status_changed', 'In progress', 'Resolved');
  INSERT INTO complaint_events (complaint_id, event_type, to_status) VALUES (300, 'created', 'New');
  INSERT INTO complaint_events (complaint_id, event_type, to_status) VALUES (301, 'created', 'New');
  INSERT INTO complaint_events (complaint_id, event_type, to_status) VALUES (302, 'created', 'New');
`);
runServiceNotifier({ db, notify, companyOf });
const [made, done, beta, walkIn, testing] = got;
check('five notes', got.length === 5, got.length);
check('the Alpha shop\'s new complaint is filed under Alpha, not the service list\'s firm', made.firm === 'Alpha Electricals From 15-Sep' && /^Alpha shop · /.test(made.message), made);
check('its "completed" note too', done.title === 'Complaint SC-2026-00211 completed' && done.firm === 'Alpha Electricals From 15-Sep', done);
check('a Beta shop\'s complaint goes to Beta with its tag', beta.firm === 'Beta Pipes' && /^Beta shop · /.test(beta.message), beta);
check('a walk-in customer (no shop) stays for every company', !walkIn.firm && !/shop ·/.test(walkIn.message), walkIn);
check('a Testing company is muted for bells, so that note stays for everybody but keeps its tag', !testing.firm && /^Alpha Testing shop · /.test(testing.message), testing);
check('every note still goes to the office (Admin)', got.every((n) => n.roleTarget === 'Admin'));

console.log(`\n${pass} passed, ${fails.length} failed`);
if (fails.length) process.exit(1);
