import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { tidyProducts } from './names.mjs';
import { brand } from './brand.mjs';

export const DATA_DIR = process.env.SCAN_DATA || path.resolve('data');

export const DEFAULT_SETTINGS = {
  retailerNowPct: 100,
  electricianNowPct: 100,
  holdDays: 0,             // points wait this long before they can be cashed (0 = ready at once)
  holdPoints: 0,
  heldAutoReleaseDays: 30, // with holdPoints 1: an electrician scan made inside a shop is released after this, if nobody objected
  shopRadiusM: 100,        // "inside the shop" for an electrician scan
  retailerDailyCap: 200,
  electricianDailyCap: 40,
  minPayout: 100,
  defaultWarrantyMonths: 0,
  defaultGuaranteeMonths: 0,
  saleBackdateDays: 30,    // a shop may enter a date of sale this many days back
  retailerPctOfRlp: 0,
  electricianPctOfRlp: 0,
  tdsThreshold: 20000,     // section 194R: confirm with the CA
  approveLateScanDays: 7,  // scans made before approval still count if this recent
  look: 1,                 // look for signed-out visitors and the admin (members get Shop/Site by role): 1 Showroom, 2 Poster, 3 Passbook, 4 Shop, 5 Site
  claimMode: 0,            // 0 = points from scans (default), 1 = points from purchase claims (bill photo, admin approves)
  claimMaxQty: 200,        // most units in one claim
  claimDailyMax: 10,       // most claims one member can send in a day
  kycForPayout: 0,
  partnerPointsPct: 100,
  stockistPointsPct: 0,
  officePhone: '',          // the pending-approval screen's Call / WhatsApp button (10 digits)
  approvalTime: '1–2 working days', // what the pending-approval screen promises
  gpsAccuracyM: 150,        // an electrician scan with no location, or a location worse than this, is held like an in-shop scan
  customerDailySales: 10,
  adjustApproveAbove: 5000,
  showJoinedShops: 0,       // 1 = approved shops that gave their place are listed on "Where to buy"
};
// Allowed range for each number setting (the Rules screen; anything else is refused).
export const SETTING_RANGES = {
  retailerNowPct: [0, 100], electricianNowPct: [0, 100], holdDays: [0, 90], heldAutoReleaseDays: [1, 365],
  shopRadiusM: [10, 2000], retailerDailyCap: [1, 5000], electricianDailyCap: [1, 2000], minPayout: [1, 100000],
  defaultWarrantyMonths: [0, 120], defaultGuaranteeMonths: [0, 120], holdPoints: [0, 1], saleBackdateDays: [0, 365], retailerPctOfRlp: [0, 20], electricianPctOfRlp: [0, 20],
  tdsThreshold: [0, 1000000], approveLateScanDays: [0, 60], look: [1, 5], claimMode: [0, 1], claimMaxQty: [1, 5000],
  claimDailyMax: [1, 500], kycForPayout: [0, 1], partnerPointsPct: [0, 200], stockistPointsPct: [0, 200],
  gpsAccuracyM: [10, 5000], customerDailySales: [1, 500], adjustApproveAbove: [0, 100000], showJoinedShops: [0, 1],
};
export const ADJUST_MAX = 100000; // a hand adjustment above this is refused outright
// Settings kept as text (everything else is a number).
export const TEXT_SETTINGS = new Set(['officePhone', 'approvalTime']);
export const ROLES = ['customer', 'retailer', 'electrician', 'godown', 'admin', 'stockist', 'partner', 'staff'];

const FAQ_1124 = [
  ["Points wait a few days after the scan (the hold). Then they show as ready in your Wallet, and you can cash out once you have the minimum.", "Points are ready as soon as you scan. They show in your Wallet, and you can cash out once you have the minimum. The first time, fill your KYC (PAN). It takes 2 minutes."],
  ["Some points wait for the next person to scan the same unit, or for a quick check by %FIRM%. They are released when that is done.", "Points are ready as soon as you scan. If a point ever needs a check by %FIRM%, your Wallet shows it with the reason, and it is released when the check is done."],
  ["Open Warranty check, scan the product or type the customer's mobile number. You see the sale date, the shop that sold it and the days of warranty left.", "Open Warranty check, scan the product or type the customer's mobile number. You see the sale date, the shop that sold it and the guarantee or warranty left."],
];
export const DEFAULT_FAQ = [
  ['When can I cash out my points?', 'पॉइंट कब निकाल सकते हैं?', 'Points are ready as soon as you scan. They show in your Wallet, and you can cash out once you have the minimum. The first time, fill your KYC (PAN). It takes 2 minutes.'],
  ['A code will not scan. What can I do?', 'कोड स्कैन नहीं हो रहा?', 'Wipe the label and try in good light. You can also pick a photo of the label, or type the code under the camera.'],
  ['Why are some points on hold?', 'कुछ पॉइंट रुके क्यों हैं?', 'Points are ready as soon as you scan. If a point ever needs a check by %FIRM%, your Wallet shows it with the reason, and it is released when the check is done.'],
  ['Where is my cash-out?', 'मेरे पैसे कहाँ तक पहुँचे?', 'Open Wallet, then Cash-outs. Once paid you see the date and the UTR, the transaction ID your bank or UPI app shows.'],
  ['A customer brought a product back. Is it in warranty?', 'ग्राहक प्रोडक्ट वापस लाया?', 'Open Warranty check, scan the product or type the customer\'s mobile number. You see the sale date, the shop that sold it and the guarantee or warranty left.'],
];

// Service requests (a customer's product, kind 'service') and help tickets
// (any member, kind 'ticket', no product) share one table and one admin page.
const COMPLAINTS_SQL = `CREATE TABLE IF NOT EXISTS complaints (
    id INTEGER PRIMARY KEY,
    code TEXT REFERENCES codes(code),        -- null for a help ticket
    customer_id INTEGER NOT NULL REFERENCES users(id),
    problem TEXT NOT NULL,
    photo TEXT,
    status TEXT NOT NULL DEFAULT 'new',      -- service: new / sent_to_service / closed; ticket: new / answered / closed
    service_ref TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'service',    -- service / ticket
    topic TEXT NOT NULL DEFAULT '',
    updated_at TEXT,
    closed_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`;

const WARRANTIES_SQL = `CREATE TABLE IF NOT EXISTS warranties (
    code TEXT PRIMARY KEY REFERENCES codes(code),
    customer_id INTEGER REFERENCES users(id),     -- old customer-app rows only
    customer_phone TEXT NOT NULL DEFAULT '',      -- 10 digits, typed by the shop at the sale
    customer_name TEXT NOT NULL DEFAULT '',
    retailer_id INTEGER REFERENCES users(id),     -- the shop that sold it
    shop_key TEXT NOT NULL DEFAULT '',            -- that shop's Tally key (firm|ledger), when known
    sold_at TEXT,                                 -- UTC time of the sale scan
    started_on TEXT NOT NULL,                     -- India date the warranty starts (the date of sale)
    base_months INTEGER NOT NULL,
    ends_on TEXT,                                 -- last day of warranty (a replacement keeps the old unit's)
    remarks TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active',        -- active / claimed (replaced under warranty)
    replaces TEXT,                                -- this unit was given in place of that code
    replaced_by TEXT, claimed_at TEXT,
    bill_photo TEXT, install_photo TEXT,
    answers TEXT NOT NULL DEFAULT '{}',
    electrician_id INTEGER REFERENCES users(id),
    rating INTEGER,
    lat REAL, lng REAL, pin TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );`;
const SMS_OUT_SQL = `CREATE TABLE IF NOT EXISTS sms_out (
    id INTEGER PRIMARY KEY, to_phone TEXT NOT NULL, body TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'otp',
    status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','expired','dev')),
    phone_id INTEGER, tries INTEGER NOT NULL DEFAULT 0, error TEXT,
    created_at TEXT NOT NULL, picked_at TEXT, done_at TEXT
  );`;

let db;
export function open(file = path.join(DATA_DIR, 'scan.db')) {
  if (db) return db;
  mkdirSync(path.dirname(file), { recursive: true });
  db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}
export function close() { if (db) { db.close(); db = undefined; } }

function migrate(d) {
  d.exec(`
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY,
    item_code TEXT NOT NULL DEFAULT '',
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT '',
    section TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL DEFAULT '',
    rlp REAL,
    photo TEXT,
    retailer_pts INTEGER,      -- null = from RLP % in settings
    electrician_pts INTEGER,
    warranty_months INTEGER,   -- repair cover; null = its group's, then settings.defaultWarrantyMonths
    how_to TEXT NOT NULL DEFAULT '',
    video_url TEXT NOT NULL DEFAULT '',
    bi_id INTEGER UNIQUE,      -- Price Book product id, when it comes from Avatar
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS batches (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL,
    supplier TEXT NOT NULL DEFAULT '',
    batch_no TEXT NOT NULL DEFAULT '',
    made_on TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS codes (
    code TEXT PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id),
    batch_id INTEGER NOT NULL REFERENCES batches(id),
    dispatched_at TEXT,
    bill_no TEXT,
    shop_ledger TEXT,
    shop_firm TEXT,
    dispatched_by TEXT
  );
  CREATE INDEX IF NOT EXISTS codes_batch ON codes(batch_id);
  CREATE INDEX IF NOT EXISTS codes_shop ON codes(shop_ledger);

  CREATE TABLE IF NOT EXISTS shops (           -- from Avatar (Tally ledgers)
    key TEXT PRIMARY KEY,                       -- firm|ledger
    ledger TEXT NOT NULL, firm TEXT NOT NULL,
    town TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
    mobile TEXT NOT NULL DEFAULT '', gstin TEXT NOT NULL DEFAULT '',
    synced_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    role TEXT NOT NULL CHECK (role IN (${ROLES.map((r) => `'${r}'`).join(',')})),
    phone TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('pending','approved','rejected','blocked')),
    pin TEXT NOT NULL DEFAULT '',
    town TEXT NOT NULL DEFAULT '',
    shop_name TEXT NOT NULL DEFAULT '',
    shop_key TEXT,                -- retailer: the Tally ledger it was approved against
    lat REAL, lng REAL,           -- retailer: the shop; electrician: where he signed up
    profile TEXT NOT NULL DEFAULT '{}',  -- role-specific answers (JSON)
    upi TEXT NOT NULL DEFAULT '', pan TEXT NOT NULL DEFAULT '',
    consent_offers INTEGER NOT NULL DEFAULT 0,
    referral_code TEXT UNIQUE,
    referred_by INTEGER REFERENCES users(id),
    approved_by TEXT NOT NULL DEFAULT '', approved_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    deleted_at TEXT,
    UNIQUE (role, phone)
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')), expires_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS otps (
    phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at TEXT NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0, sent_count INTEGER NOT NULL DEFAULT 1, first_sent_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS scans (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL,           -- as typed or read, even when unknown
    known INTEGER NOT NULL,
    user_id INTEGER REFERENCES users(id),
    role TEXT NOT NULL,           -- customer / retailer / electrician / godown / admin / guest
    result TEXT NOT NULL,         -- see rules.mjs RESULT
    at TEXT NOT NULL,
    lat REAL, lng REAL, acc REAL,
    pin TEXT NOT NULL DEFAULT '',
    ua TEXT NOT NULL DEFAULT '', ip TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS scans_code ON scans(code);
  CREATE INDEX IF NOT EXISTS scans_user ON scans(user_id, at);

  CREATE TABLE IF NOT EXISTS points (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    code TEXT NOT NULL,
    role TEXT NOT NULL,
    part TEXT NOT NULL,           -- now / later / handshake
    amount INTEGER NOT NULL,
    status TEXT NOT NULL,         -- waiting / pending / held / available / requested / paid / void
    release_at TEXT,              -- pending: becomes available; held: auto-released
    reason TEXT NOT NULL DEFAULT '',
    payout_id INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (code, role, part)
  );
  CREATE INDEX IF NOT EXISTS points_user ON points(user_id, status);

  ${WARRANTIES_SQL}
  CREATE INDEX IF NOT EXISTS warranties_customer ON warranties(customer_id);

  CREATE TABLE IF NOT EXISTS referrals (
    id INTEGER PRIMARY KEY,
    referrer_id INTEGER NOT NULL REFERENCES users(id),
    referee_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'joined',   -- joined / done (the referee registered a product)
    done_code TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payouts (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    kind TEXT NOT NULL,           -- upi (electrician) / bill_credit (retailer)
    amount INTEGER NOT NULL,
    tds INTEGER NOT NULL DEFAULT 0,
    upi TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'requested', -- requested / approved / paid / rejected
    ref TEXT NOT NULL DEFAULT '',
    decided_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')), decided_at TEXT
  );

  CREATE TABLE IF NOT EXISTS flags (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,           -- counterfeit / two_cities / cap / inside_shop / many_fast
    user_id INTEGER REFERENCES users(id),
    code TEXT,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',      -- open / cleared / confirmed
    decided_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  -- the unique index on flags (one per kind, member, code and day) is made in migrateReview1123

  ${COMPLAINTS_SQL}
  -- The thread under a service request or a help ticket (member <-> %FIRM%).
  CREATE TABLE IF NOT EXISTS complaint_replies (
    id INTEGER PRIMARY KEY,
    complaint_id INTEGER NOT NULL REFERENCES complaints(id),
    from_admin INTEGER NOT NULL DEFAULT 0,
    who TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS complaint_replies_c ON complaint_replies(complaint_id, id);

  -- Help: common questions, edited in admin (a few defaults on first run).
  CREATE TABLE IF NOT EXISTS faq (
    id INTEGER PRIMARY KEY,
    q TEXT NOT NULL, q_hi TEXT NOT NULL DEFAULT '', a TEXT NOT NULL,
    sort INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Catalogue for electricians: PDF catalogues (stored in DATA_DIR/catalogues)
  -- and video links (opened in a new tab, never embedded: the CSP stays strict).
  CREATE TABLE IF NOT EXISTS catalogue_files (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('pdf','video')),
    title TEXT NOT NULL,
    family TEXT NOT NULL DEFAULT '',
    file TEXT NOT NULL DEFAULT '',            -- pdf: file name in DATA_DIR/catalogues
    url TEXT NOT NULL DEFAULT '',             -- video: https link
    bytes INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    created_by TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sites (            -- electrician's building sites (new construction radar)
    id INTEGER PRIMARY KEY,
    electrician_id INTEGER NOT NULL REFERENCES users(id),
    name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', stage TEXT NOT NULL DEFAULT '',
    rooms INTEGER, pin TEXT NOT NULL DEFAULT '', lat REAL, lng REAL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- Codes printed before %APP% Loyalty (from an old system): the QR holds only
  -- the old 12-letter code, so it is looked up here and mapped to one of ours.
  CREATE TABLE IF NOT EXISTS legacy_codes (
    legacy TEXT PRIMARY KEY, legacy_upper TEXT NOT NULL, code TEXT NOT NULL REFERENCES codes(code),
    kind TEXT NOT NULL DEFAULT 'product', source TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS legacy_upper ON legacy_codes(legacy_upper);
  CREATE INDEX IF NOT EXISTS legacy_code ON legacy_codes(code);

  -- Our own SMS sender phone (lib/smsPhone.mjs).
  CREATE TABLE IF NOT EXISTS sms_phones (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE,
    paired_at TEXT NOT NULL, last_seen TEXT, app_version TEXT, battery INTEGER,
    revoked_at TEXT
  );
  CREATE TABLE IF NOT EXISTS sms_pair (code_hash TEXT PRIMARY KEY, expires_at TEXT NOT NULL);
  ${SMS_OUT_SQL}
  CREATE INDEX IF NOT EXISTS sms_out_status ON sms_out(status, created_at);
  
  -- Purchase claims (claimMode 1): the member sends product, qty, shop and a
  -- bill photo; points are worked out here, at approval, from the product's rate.
  CREATE TABLE IF NOT EXISTS claims (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL,
    product_id INTEGER NOT NULL REFERENCES products(id),
    qty INTEGER NOT NULL,
    shop TEXT NOT NULL DEFAULT '',
    bill_no TEXT NOT NULL DEFAULT '',
    bill_photo TEXT,
    photo_hash TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    approved_qty INTEGER, rate INTEGER, points INTEGER,
    note TEXT NOT NULL DEFAULT '',
    decided_by TEXT NOT NULL DEFAULT '', decided_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS claims_user ON claims(user_id, created_at);
  CREATE INDEX IF NOT EXISTS claims_status ON claims(status, id);

  -- Gift catalogue: points spent on a gift sent to an address. Points are held
  -- (status 'gift' on the points rows) at request time and refunded on reject.
  CREATE TABLE IF NOT EXISTS gifts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    photo TEXT NOT NULL DEFAULT '',          -- same-site URL (/photos/gift-...jpg)
    points INTEGER NOT NULL CHECK (points > 0),
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    active INTEGER NOT NULL DEFAULT 1,
    note TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS gift_orders (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL,
    gift_id INTEGER NOT NULL REFERENCES gifts(id),
    gift_name TEXT NOT NULL,
    points INTEGER NOT NULL,                 -- the gift's points at request time (server)
    status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','approved','dispatched','rejected')),
    ship_name TEXT NOT NULL DEFAULT '', ship_phone TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '', pin TEXT NOT NULL DEFAULT '',
    courier TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    decided_by TEXT NOT NULL DEFAULT '', decided_at TEXT, dispatched_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS gift_orders_user ON gift_orders(user_id, id);
  CREATE INDEX IF NOT EXISTS gift_orders_status ON gift_orders(status, id);

  -- KYC + payout details, one row per member (lib/kyc.mjs). Never the full Aadhaar number.
  CREATE TABLE IF NOT EXISTS kyc (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    aadhaar_last4 TEXT NOT NULL DEFAULT '',
    aadhaar_front TEXT NOT NULL DEFAULT '', aadhaar_back TEXT NOT NULL DEFAULT '',   -- file names in DATA_DIR/kyc
    pan TEXT NOT NULL DEFAULT '', pan_name TEXT NOT NULL DEFAULT '', pan_photo TEXT NOT NULL DEFAULT '',
    pref TEXT NOT NULL DEFAULT '',                -- upi / bank
    upi TEXT NOT NULL DEFAULT '',
    bank_holder TEXT NOT NULL DEFAULT '', bank_name TEXT NOT NULL DEFAULT '', account_no TEXT NOT NULL DEFAULT '', ifsc TEXT NOT NULL DEFAULT '',
    passbook_photo TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none','submitted','approved','rejected')),
    reason TEXT NOT NULL DEFAULT '',
    pending_change INTEGER NOT NULL DEFAULT 0,    -- a photo changed after approval; the next send goes back to review
    consent_at TEXT, consent_ver TEXT NOT NULL DEFAULT '',
    submitted_at TEXT, decided_by TEXT NOT NULL DEFAULT '', decided_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS kyc_status ON kyc(status, submitted_at);

  CREATE TABLE IF NOT EXISTS member_notes (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
    who TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS member_notes_user ON member_notes(user_id, id);

  -- Group / Sub-group : parent_id NULL = a group.
  -- Defaults for its products; a product's own value wins, then sub-group, then group.
  CREATE TABLE IF NOT EXISTS product_groups (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER REFERENCES product_groups(id),
    warranty_months INTEGER, retailer_pts INTEGER, electrician_pts INTEGER,
    sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    src TEXT NOT NULL DEFAULT '',             -- the price-book category (or category|section) it was made from
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS product_groups_parent ON product_groups(parent_id);
  -- One-time sign-in links from the shop app: a nonce works once (kept 10 minutes).
  CREATE TABLE IF NOT EXISTS sso_nonces (nonce TEXT PRIMARY KEY, at INTEGER NOT NULL);

  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, who TEXT NOT NULL, what TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '',
    at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `);
  // Columns added after the first release (an older database gets them here).
  const addCol = (table, col, def) => { if (!d.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };
  addCol('payouts', 'paid_on', 'TEXT');                  // the day the money went (India date, YYYY-MM-DD)
  addCol('payouts', 'utr', "TEXT NOT NULL DEFAULT ''");  // bank / UPI transaction ID (UTR); the bill no. for a credit
  addCol('points', 'gift_id', 'INTEGER');                // the gift order these points were spent on (status 'gift')
  addCol('points', 'reopened_at', 'TEXT');
  addCol('points', 'proof', "TEXT NOT NULL DEFAULT ''");  // adjustment proof file (DATA_DIR/kyc, admin only)
  addCol('products', 'group_id', 'INTEGER');             // product_groups (top level)
  addCol('products', 'sub_group_id', 'INTEGER');         // product_groups (child of group_id)
  // warranties.customer_id was NOT NULL (customer app): rebuild once as sales, keeping every row.
  if (d.prepare('PRAGMA table_info(warranties)').all().find((c) => c.name === 'customer_id')?.notnull) {
    d.transaction(() => {
      d.exec(WARRANTIES_SQL.replace('warranties (', 'warranties_new ('));
      d.exec(`INSERT INTO warranties_new(code, customer_id, customer_phone, customer_name, sold_at, started_on, base_months, bill_photo, install_photo, answers, electrician_id, rating, lat, lng, pin, created_at)
        SELECT w.code, w.customer_id, CASE WHEN u.phone GLOB '[6-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]' THEN u.phone ELSE '' END, COALESCE(u.name,''), w.created_at,
          w.started_on, w.base_months, w.bill_photo, w.install_photo, w.answers, w.electrician_id, w.rating, w.lat, w.lng, w.pin, w.created_at
        FROM warranties w LEFT JOIN users u ON u.id=w.customer_id`);
      d.exec('DROP TABLE warranties; ALTER TABLE warranties_new RENAME TO warranties;');
    })();
  }
  addCol('warranties', 'ends_on', 'TEXT');
  addCol('warranties', 'remarks', "TEXT NOT NULL DEFAULT ''");
  addCol('warranties', 'status', "TEXT NOT NULL DEFAULT 'active'");
  addCol('warranties', 'replaces', 'TEXT');
  addCol('warranties', 'replaced_by', 'TEXT');
  addCol('warranties', 'claimed_at', 'TEXT');
  d.exec("UPDATE warranties SET ends_on=date(started_on, '+' || base_months || ' months') WHERE ends_on IS NULL");
  d.exec(`CREATE INDEX IF NOT EXISTS warranties_customer ON warranties(customer_id);
    CREATE INDEX IF NOT EXISTS warranties_phone ON warranties(customer_phone);
    CREATE INDEX IF NOT EXISTS warranties_retailer ON warranties(retailer_id)`);
  // sms_out gets a 'dev' status (a message made on a test server, never sent).
  if (!/'dev'/.test(d.prepare("SELECT sql FROM sqlite_master WHERE name='sms_out'").get()?.sql || '')) {
    d.transaction(() => {
      d.exec(SMS_OUT_SQL.replace('sms_out (', 'sms_out_new ('));
      d.exec('INSERT INTO sms_out_new SELECT id, to_phone, body, kind, status, phone_id, tries, error, created_at, picked_at, done_at FROM sms_out');
      d.exec('DROP TABLE sms_out; ALTER TABLE sms_out_new RENAME TO sms_out; CREATE INDEX IF NOT EXISTS sms_out_status ON sms_out(status, created_at);');
    })();
  }
  seedOldKyc(d);
  // complaints.code was NOT NULL before help tickets: rebuild the table once, keeping every row.
  if (d.prepare('PRAGMA table_info(complaints)').all().find((c) => c.name === 'code')?.notnull) {
    d.transaction(() => {
      d.exec(COMPLAINTS_SQL.replace('complaints (', 'complaints_new ('));
      d.exec(`INSERT INTO complaints_new(id, code, customer_id, problem, photo, status, service_ref, created_at)
        SELECT id, code, customer_id, problem, photo, status, service_ref, created_at FROM complaints`);
      d.exec('DROP TABLE complaints; ALTER TABLE complaints_new RENAME TO complaints;');
    })();
  }
  d.prepare("UPDATE faq SET q=?, q_hi=?, a=? WHERE a LIKE 'The customer scans the product and taps%'").run(...DEFAULT_FAQ.find((f) => f[0].startsWith('A customer brought')));
  seedGroups(d);
  migrateGaps610(d);
  try { migrateSimpleProducts(d); } catch (e) { console.error('[db] product clean-up skipped:', e.message); }
  try { const t = tidyProducts(d, dedupeProducts); if (t.coded || t.merged) audit('migration', 'product names and Tally copies', t, d); } catch (e) { console.error('[db] product names skipped:', e.message); }
  migrateReview1123(d);
  migrateSignIn1123(d);
  migrateCover1124(d);
  migratePickup1125(d);
  for (const c of ['bank_check', 'name_at_bank', 'bank_checked_at']) if (!d.prepare('PRAGMA table_info(kyc)').all().some((x) => x.name === c)) d.exec(`ALTER TABLE kyc ADD COLUMN ${c} TEXT NOT NULL DEFAULT ''`);
  d.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role='customer')").run();
  if (!d.prepare("SELECT 1 FROM settings WHERE key='_faqSeeded'").get()) {
    const add = d.prepare('INSERT INTO faq(q, q_hi, a, sort) VALUES (?,?,?,?)');
    DEFAULT_FAQ.forEach(([q, hi, a], i) => add.run(q, hi, a, (i + 1) * 10));
    d.prepare("INSERT INTO settings(key, value) VALUES ('_faqSeeded', '1')").run();
  }
  if (!d.prepare("SELECT 1 FROM settings WHERE key='_faq1124'").get()) {
    const upd = d.prepare("UPDATE faq SET a=?, updated_at=datetime('now') WHERE a=?");
    for (const [from, to] of FAQ_1124) upd.run(to, from);
    d.prepare("INSERT INTO settings(key, value) VALUES ('_faq1124', '1')").run();
  }
}

export function seedOldKyc(d = open()) {
  d.prepare(`INSERT OR IGNORE INTO kyc(user_id, aadhaar_last4, pan, upi, pref, status, reason, decided_by, decided_at, submitted_at)
    SELECT u.id,
      CASE WHEN COALESCE(json_extract(u.profile,'$.docMasked'),'') GLOB '*[0-9][0-9][0-9][0-9]' THEN substr(json_extract(u.profile,'$.docMasked'), -4) ELSE '' END,
      u.pan, u.upi, CASE WHEN u.upi != '' THEN 'upi' ELSE '' END,
      'approved', 'Verified in the old system (imported)', 'import', datetime('now'), datetime('now')
    FROM users u WHERE u.deleted_at IS NULL AND u.role IN ('retailer','electrician') AND json_valid(u.profile)
      AND json_extract(u.profile,'$.kyc') = 'Verified'`).run();
}

// ---------- groups ----------
// "FANS" -> "Fans"; short ones ("LED", "PVC") are most likely letters, so they stay.
const nice = (s) => String(s || '').trim().split(/(\s+)/).map((w) => (/^[A-Z0-9-]{4,}$/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : /^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w)).join('');
export const groupNameOf = (category) => nice(category) || 'Other';
// Puts every product without a group into the group of its price-book category
// (made if missing), and its section (the part before " · ") into a sub-group.
export function assignGroups(d = open()) {
  const findG = d.prepare('SELECT id FROM product_groups WHERE parent_id IS NULL AND src=?');
  const findS = d.prepare('SELECT id FROM product_groups WHERE parent_id=? AND src=?');
  const add = d.prepare('INSERT INTO product_groups(name, parent_id, src, sort) VALUES (?,?,?,?)');
  const set = d.prepare('UPDATE products SET group_id=?, sub_group_id=? WHERE id=?');
  let n = 0;
  d.transaction(() => {
    for (const p of d.prepare('SELECT id, category, section FROM products WHERE group_id IS NULL').all()) {
      const cat = String(p.category || '').trim() || 'Other';
      const g = findG.get(cat)?.id ?? add.run(groupNameOf(cat), null, cat, 0).lastInsertRowid;
      const sec = String(p.section || '').split(' · ')[0].trim();
      let sub = null;
      if (sec && sec.toLowerCase() !== cat.toLowerCase()) sub = findS.get(g, `${cat}|${sec}`)?.id ?? add.run(nice(sec), g, `${cat}|${sec}`, 0).lastInsertRowid;
      set.run(g, sub, p.id); n++;
    }
  })();
  return n;
}
function seedGroups(d) {
  if (d.prepare("SELECT 1 FROM settings WHERE key='_groupsSeeded'").get()) return;
  assignGroups(d);
  d.prepare('UPDATE product_groups SET sort = 10 * (SELECT COUNT(*) FROM product_groups g2 WHERE COALESCE(g2.parent_id,0)=COALESCE(product_groups.parent_id,0) AND g2.name < product_groups.name)').run();
  d.prepare("INSERT INTO settings(key, value) VALUES ('_groupsSeeded', '1')").run();
}

export function settings(d = open()) {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of d.prepare('SELECT key, value FROM settings').all()) {
    if (r.key in out) { const n = Number(r.value); out[r.key] = TEXT_SETTINGS.has(r.key) || !Number.isFinite(n) ? r.value : n; }
  }
  out.officePhone ||= brand().phone10; // empty on the Rules page: the phone from Company settings
  return out;
}
export function setSetting(key, value, d = open()) {
  if (!(key in DEFAULT_SETTINGS)) throw new Error(`Unknown setting ${key}`);
  d.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}
export function audit(who, what, detail = '', d = open()) {
  d.prepare('INSERT INTO audit(who,what,detail) VALUES (?,?,?)').run(String(who || ''), what, typeof detail === 'string' ? detail : JSON.stringify(detail));
}
export const sqlNow = (ms = Date.now()) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
export const addDays = (ms, days) => ms + days * 86400000;

export function migrateGaps610(d) {
  const usersSql = d.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get()?.sql || '';
  if (usersSql && !ROLES.every((r) => usersSql.includes(`'${r}'`))) {
    const cols = d.prepare('PRAGMA table_info(users)').all().map((c) => `"${c.name}"`).join(', ');
    const fresh = usersSql.replace(/CHECK\s*\(\s*role\s+IN\s*\([^)]*\)\s*\)/, `CHECK (role IN (${ROLES.map((r) => `'${r}'`).join(',')}))`)
      .replace(/^CREATE TABLE\s+"?users"?/i, 'CREATE TABLE users_new');
    if (fresh === usersSql || !fresh.startsWith('CREATE TABLE users_new')) throw new Error('users: the role rebuild could not read the old table');
    const before = d.prepare('SELECT COUNT(*) n FROM users').get().n;
    const fkKey = (r) => `${r.table}:${r.rowid}:${r.parent}:${r.fkid}`;
    const oldBad = new Set(d.pragma('foreign_key_check').map(fkKey));
    if (oldBad.size) console.error(`[db] ${oldBad.size} old broken link(s) found before the users rebuild (left as they are)`);
    d.pragma('foreign_keys = OFF');
    try {
      d.transaction(() => {
        d.exec('DROP TABLE IF EXISTS users_new');
        d.exec(fresh);
        d.exec(`INSERT INTO users_new(${cols}) SELECT ${cols} FROM users`);
        d.exec('DROP TABLE users; ALTER TABLE users_new RENAME TO users;');
        const after = d.prepare('SELECT COUNT(*) n FROM users').get().n;
        if (after !== before) throw new Error(`users: the rebuild kept ${after} of ${before} rows`);
        const bad = d.pragma('foreign_key_check').filter((r) => !oldBad.has(fkKey(r)));
        if (bad.length) throw new Error(`users: the rebuild broke ${bad.length} links`);
      })();
    } catch (e) {
      console.error('[db] users role rebuild skipped (nothing changed):', e.message);
    } finally { d.pragma('foreign_keys = ON'); }
  }
  const addCol = (table, col, def) => { const cols = d.prepare(`PRAGMA table_info(${table})`).all(); if (cols.length && !cols.some((c) => c.name === col)) d.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`); };
  addCol('users', 'parent_id', 'INTEGER');
  addCol('warranties', 'staff_id', 'INTEGER');
  addCol('scans', 'staff_id', 'INTEGER');
  addCol('products', 'tally_key', 'TEXT');
  addCol('products', 'tally_group', "TEXT NOT NULL DEFAULT ''");
  addCol('products', 'tally_seen_at', 'TEXT');
  addCol('products', 'needs_review', 'INTEGER NOT NULL DEFAULT 0');
  if (d.prepare('PRAGMA table_info(products)').all().length) d.exec('CREATE INDEX IF NOT EXISTS products_tally_key ON products(tally_key)');
  d.exec(`
  CREATE INDEX IF NOT EXISTS users_parent ON users(parent_id);
  CREATE TABLE IF NOT EXISTS distributors (       -- the firms a retailer buys from (admin keeps the list)
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL, code TEXT NOT NULL DEFAULT '', town TEXT NOT NULL DEFAULT '', district TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS member_distributors (
    user_id INTEGER NOT NULL REFERENCES users(id), distributor_id INTEGER NOT NULL REFERENCES distributors(id),
    by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, distributor_id)
  );
  CREATE INDEX IF NOT EXISTS member_distributors_d ON member_distributors(distributor_id);
  CREATE TABLE IF NOT EXISTS stock_receipts (     -- a stockist scanned a unit in (no warranty starts)
    id INTEGER PRIMARY KEY, code TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), staff_id INTEGER,
    points INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (code, user_id)
  );
  CREATE TABLE IF NOT EXISTS banners (            -- the home banner strip
    id INTEGER PRIMARY KEY, title TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
    roles TEXT NOT NULL DEFAULT '',               -- comma list; '' = every member
    starts_on TEXT, ends_on TEXT, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
    by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS notices (            -- the bell: admin announcements and personal notices
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '',
    roles TEXT NOT NULL DEFAULT '', state TEXT NOT NULL DEFAULT '', district TEXT NOT NULL DEFAULT '',
    user_id INTEGER REFERENCES users(id),         -- set: only this member sees it
    kind TEXT NOT NULL DEFAULT 'announcement',    -- announcement / approved / rejected
    active INTEGER NOT NULL DEFAULT 1, by TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS notices_user ON notices(user_id);
  CREATE TABLE IF NOT EXISTS notice_reads (
    notice_id INTEGER NOT NULL REFERENCES notices(id), user_id INTEGER NOT NULL REFERENCES users(id),
    read_at TEXT NOT NULL DEFAULT (datetime('now')), PRIMARY KEY (notice_id, user_id)
  );
  `);
}

export function migrateReview1123(d) {
  const cols = (t) => d.prepare(`PRAGMA table_info(${t})`).all();
  const addCol = (t, c, def) => { const have = cols(t); if (!have.length || have.some((x) => x.name === c)) return false; d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); return true; };
  if (!['flags', 'points', 'users', 'payouts', 'codes'].every((t) => cols(t).length)) return;
  d.transaction(() => {
    addCol('flags', 'day', "TEXT NOT NULL DEFAULT ''");
    d.exec("UPDATE flags SET day=date(created_at, '+330 minutes') WHERE kind='cap' AND day=''");
    d.exec('DROP INDEX IF EXISTS flags_once');
    d.exec("CREATE UNIQUE INDEX IF NOT EXISTS flags_once_day ON flags(kind, IFNULL(user_id,0), IFNULL(code,''), day)");
    if (addCol('points', 'flag_id', 'INTEGER')) {
      d.exec(`UPDATE points SET flag_id=(SELECT f.id FROM flags f WHERE f.kind='cap' AND f.user_id=points.user_id ORDER BY f.id LIMIT 1)
        WHERE flag_id IS NULL AND status='held' AND release_at IS NULL AND reason LIKE 'over the % a day limit'`);
      d.exec(`UPDATE points SET flag_id=(SELECT f.id FROM flags f WHERE f.kind='inside_shop' AND f.user_id=points.user_id AND f.code=points.code ORDER BY f.id LIMIT 1)
        WHERE flag_id IS NULL AND status='held' AND release_at IS NOT NULL`);
    }
    addCol('points', 'made_by', "TEXT NOT NULL DEFAULT ''");
    if (addCol('users', 'admin_level', "TEXT NOT NULL DEFAULT 'staff'")) d.exec("UPDATE users SET admin_level='owner' WHERE role='admin'");
    if (addCol('payouts', 'tds_due', 'INTEGER NOT NULL DEFAULT 0')) d.exec('UPDATE payouts SET tds_due=tds');
    addCol('payouts', 'tds_carry', 'INTEGER NOT NULL DEFAULT 0');
    if (addCol('payouts', 'hold_reason', "TEXT NOT NULL DEFAULT ''")) d.exec("UPDATE payouts SET hold_reason=ref WHERE status='on_hold'");
    d.exec(`CREATE INDEX IF NOT EXISTS codes_product ON codes(product_id);
      CREATE INDEX IF NOT EXISTS points_status_release ON points(status, release_at);
      CREATE INDEX IF NOT EXISTS points_payout ON points(payout_id);
      CREATE INDEX IF NOT EXISTS points_flag ON points(flag_id);
      CREATE INDEX IF NOT EXISTS payouts_user ON payouts(user_id, status);
      CREATE INDEX IF NOT EXISTS payouts_utr ON payouts(utr)`);
    if (cols('warranties').length) d.exec('CREATE INDEX IF NOT EXISTS warranties_phone_sold ON warranties(customer_phone, sold_at)');
  })();
}

const NO_COVER = /\bnon[\s-]?warranty\b/i;
/** No cover is promised by itself: the admin gives it by group or product, or once for all on the Rules page.
    Only an item whose own name says "non warranty" is set to none. */
export function coverDefaults(d) {
  const rows = d.prepare('SELECT id, name, short_name, tally_name FROM products WHERE guarantee_months IS NULL AND warranty_months IS NULL').all().filter((p) => NO_COVER.test(`${p.name} ${p.short_name || ''} ${p.tally_name || ''}`));
  const set = d.prepare("UPDATE products SET guarantee_months=0, warranty_months=0, updated_at=datetime('now') WHERE id=?");
  for (const p of rows) set.run(p.id);
  return rows.length;
}
export function migrateCover1124(d) {
  const cols = (t) => d.prepare(`PRAGMA table_info(${t})`).all();
  const addCol = (t, c, def) => { const have = cols(t); if (!have.length || have.some((x) => x.name === c)) return false; d.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); return true; };
  d.transaction(() => {
    addCol('products', 'guarantee_months', 'INTEGER');        // piece-to-piece replacement; null = its group's
    addCol('product_groups', 'guarantee_months', 'INTEGER');
    addCol('warranties', 'guarantee_months', 'INTEGER NOT NULL DEFAULT 0');
    addCol('warranties', 'guarantee_ends', 'TEXT');           // last day of the piece-to-piece guarantee
    if (addCol('warranties', 'warranty_months', 'INTEGER NOT NULL DEFAULT 0')) d.exec('UPDATE warranties SET warranty_months=base_months');
    // Boosts: extra points for a time, a place, a shop or a member, a group or a product.
    d.exec(`CREATE TABLE IF NOT EXISTS boosts (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'pct' CHECK (kind IN ('pct','flat')), -- pct: % more of the scan's points; flat: Rs more a unit
        value INTEGER NOT NULL,
        roles TEXT NOT NULL DEFAULT '',       -- '' = shops and electricians; else 'retailer' / 'electrician'
        place TEXT NOT NULL DEFAULT '',       -- '' = everywhere; a town or district (the member's)
        user_id INTEGER,                      -- one shop or electrician only
        group_id INTEGER,                     -- a group or sub-group of products
        product_id INTEGER,                   -- or one product
        starts_on TEXT NOT NULL, ends_on TEXT NOT NULL, -- India dates, both days included
        from_hour INTEGER, to_hour INTEGER,   -- India time, from_hour up to (not incl.) to_hour; null = all day
        days TEXT NOT NULL DEFAULT '',        -- '' = every day; '0,6' = Sunday and Saturday
        budget INTEGER NOT NULL DEFAULT 0,    -- Rs: stops once it has paid this much (0 = no limit)
        active INTEGER NOT NULL DEFAULT 1,
        made_by TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
      CREATE TABLE IF NOT EXISTS boost_paid (
        boost_id INTEGER NOT NULL, code TEXT NOT NULL, role TEXT NOT NULL, user_id INTEGER NOT NULL, amount INTEGER NOT NULL,
        at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (boost_id, code, role)
      );
      CREATE INDEX IF NOT EXISTS boost_paid_boost ON boost_paid(boost_id);`);
  })();
  try { const n = coverDefaults(d); if (n) audit('migration', 'cover: guarantee and warranty defaults', { rows: n }, d); } catch (e) { console.error('[db] cover defaults skipped:', e.message); }
}

export function migratePickup1125(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS repl_lines (
      id INTEGER PRIMARY KEY,
      retailer_id INTEGER NOT NULL,          -- the shop that gave the replacement
      shop_key TEXT NOT NULL DEFAULT '',      -- firm|ledger at the time (the shop in Tally)
      product_id INTEGER NOT NULL,
      qty INTEGER NOT NULL DEFAULT 1,
      how TEXT NOT NULL DEFAULT 'hand' CHECK (how IN ('qr','hand')),
      old_code TEXT, new_code TEXT,           -- a QR replacement: the faulty unit and the new one
      written_on TEXT,                        -- the date the shop wrote on the faulty unit (hand lines)
      note TEXT NOT NULL DEFAULT '',
      staff_id INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','collected','removed')),
      collected_at TEXT, parcel TEXT, cn_no TEXT, collected_by TEXT, lat REAL, lng REAL
    );
    CREATE INDEX IF NOT EXISTS repl_lines_shop ON repl_lines(shop_key, status);
    CREATE INDEX IF NOT EXISTS repl_lines_retailer ON repl_lines(retailer_id, status);`);
  for (const t of ['repl_lines', 'warranties']) {
    const cols = d.prepare(`PRAGMA table_info(${t})`).all();
    if (cols.length && !cols.some((c) => c.name === 'other_brand')) d.exec(`ALTER TABLE ${t} ADD COLUMN other_brand TEXT NOT NULL DEFAULT ''`);
  }
}

export function migrateSignIn1123(d) {
  d.exec(`CREATE TABLE IF NOT EXISTS otp_events (id INTEGER PRIMARY KEY, phone TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS otp_events_phone ON otp_events(phone, kind, at);`);
}

export function migrateSimpleProducts(d) {
  const cols = d.prepare('PRAGMA table_info(products)').all();
  if (!cols.length) return { groups: 0, merged: 0 };
  if (!cols.some((c) => c.name === 'in_app')) d.exec('ALTER TABLE products ADD COLUMN in_app INTEGER NOT NULL DEFAULT 1');
  d.exec(`CREATE TABLE IF NOT EXISTS product_merges (
    id INTEGER PRIMARY KEY,
    product_id INTEGER NOT NULL,          -- the row that was kept
    old_id INTEGER NOT NULL,              -- the copy that was merged into it
    bi_id INTEGER UNIQUE,                 -- the copy's Price Book id: the sync updates product_id instead
    item_code TEXT NOT NULL DEFAULT '', old_row TEXT NOT NULL DEFAULT '',
    moved TEXT NOT NULL DEFAULT '', at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  return dedupeProducts(d);
}
const FILL = ['rlp', 'photo', 'retailer_pts', 'electrician_pts', 'warranty_months', 'guarantee_months', 'tally_key', 'group_id', 'sub_group_id', 'tally_seen_at'];
const FILL_TEXT = ['unit', 'how_to', 'video_url', 'section', 'category', 'tally_group', 'tally_name', 'short_name'];
export function dedupeProducts(d, { who = 'migration' } = {}) {
  const dupKeys = d.prepare(`SELECT lower(trim(item_code)) k FROM products WHERE trim(item_code)<>'' GROUP BY k HAVING COUNT(*)>1`).all().map((r) => r.k);
  if (!dupKeys.length) return { groups: 0, merged: 0 };
  const has = (t) => d.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t);
  const refTables = ['batches', 'codes', 'claims'].filter(has);
  const refs = (id) => refTables.reduce((n, t) => n + d.prepare(`SELECT COUNT(*) n FROM ${t} WHERE product_id=?`).get(id).n, 0);
  // Every column anywhere that points at products (for the "nothing left pointing at the copy" check).
  const fkCols = d.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    .flatMap(({ name }) => d.prepare(`PRAGMA foreign_key_list("${name}")`).all().filter((f) => f.table === 'products').map((f) => ({ t: name, col: f.from })));
  let merged = 0;
  const skipped = [];
  for (const k of dupKeys) {
    try {
      merged += d.transaction(() => {
        let n = 0;
        const jobs = has('label_jobs') ? d.prepare('SELECT id, items FROM label_jobs').all() : [];
        const rows = d.prepare('SELECT * FROM products WHERE lower(trim(item_code))=? ORDER BY id').all(k).map((p) => ({ ...p, refs: refs(p.id) }));
        const groupRefs = rows.reduce((s, r) => s + r.refs, 0);
      // keep: the one things point at, then a Price Book row, then one with a price, then switched on, then the oldest
      rows.sort((a, b) => b.refs - a.refs || (a.bi_id == null) - (b.bi_id == null) || (a.rlp == null) - (b.rlp == null) || b.active - a.active || a.id - b.id);
      const [keep, ...copies] = rows;
      for (const c of copies) {
        const moved = {};
        for (const t of refTables) moved[t] = d.prepare(`UPDATE ${t} SET product_id=? WHERE product_id=?`).run(keep.id, c.id).changes;
        let jobsMoved = 0;
        for (const j of jobs) {
          let items; try { items = JSON.parse(j.items); } catch { continue; }
          if (!Array.isArray(items) || !items.some((it) => +it?.productId === c.id)) continue;
          j.items = JSON.stringify(items.map((it) => (+it?.productId === c.id ? { ...it, productId: keep.id } : it)));
          d.prepare('UPDATE label_jobs SET items=? WHERE id=?').run(j.items, j.id); jobsMoved++;
        }
        if (jobsMoved) moved.label_jobs = jobsMoved;
        const fill = {};
        for (const f of FILL) if (f in keep && keep[f] == null && c[f] != null) fill[f] = keep[f] = c[f];
        for (const f of FILL_TEXT) if (f in keep && !String(keep[f] ?? '').trim() && String(c[f] ?? '').trim()) fill[f] = keep[f] = c[f];
        if (c.active && !keep.active) fill.active = keep.active = 1;
        if (c.bi_id != null && keep.bi_id == null) { fill.bi_id = keep.bi_id = c.bi_id; if ('needs_review' in keep && keep.needs_review) fill.needs_review = keep.needs_review = 0; }
        const { refs: _r, ...old } = c;
        // the copy goes first: tally_key is filled on the kept row only after the copy is gone
        d.prepare('DELETE FROM products WHERE id=?').run(c.id);
        if (Object.keys(fill).length) d.prepare(`UPDATE products SET ${Object.keys(fill).map((f) => `${f}=@${f}`).join(', ')} WHERE id=@id`).run({ ...fill, id: keep.id });
        d.prepare('INSERT INTO product_merges(product_id, old_id, bi_id, item_code, old_row, moved) VALUES (?,?,?,?,?,?)')
          .run(keep.id, c.id, c.bi_id ?? null, String(c.item_code || '').trim(), JSON.stringify(old), JSON.stringify({ ...moved, filled: Object.keys(fill) }));
        // Nothing may still point at the removed copy.
        for (const f of fkCols) if (d.prepare(`SELECT 1 FROM "${f.t}" WHERE "${f.col}"=? LIMIT 1`).get(c.id)) throw new Error(`${f.t}.${f.col} still points at the removed product ${c.id}`);
        n++;
      }
      // Every reference of the group now sits on the kept row (none lost, none added).
      if (refs(keep.id) !== groupRefs) throw new Error(`references went from ${groupRefs} to ${refs(keep.id)}`);
      return n;
      })();
    } catch (e) {
      skipped.push(k);
      console.error(`[db] duplicate products "${k}" not merged (left as they are): ${e.message}`);
    }
  }
  if (merged || skipped.length) audit(who, 'merge duplicate products', { codes: dupKeys.length, merged, ...(skipped.length ? { skipped } : {}) }, d);
  return { groups: dupKeys.length, merged, ...(skipped.length ? { skipped } : {}) };
}
