import { open, close, sqlNow } from '../lib/db.mjs';
import { reviewPhone } from '../lib/review.mjs';
const p = reviewPhone();
if (!p) { console.error('SCAN_REVIEW_PHONE / SCAN_REVIEW_CODE are missing or not right.'); process.exit(1); }
const d = open();
const rows = d.prepare('SELECT id, role, name, note FROM users WHERE phone=? AND deleted_at IS NULL').all(p);
if (rows.some((u) => !(u.role === 'electrician' && u.note === 'play-review'))) { console.error('A real member already has this number. Pick another.'); process.exit(1); }
if (rows.length) console.log(`already there: user ${rows[0].id}`);
else {
  const id = d.prepare(`INSERT INTO users(role, phone, name, status, town, profile, note, approved_by, approved_at)
    VALUES ('electrician', ?, 'Demo Electrician', 'approved', 'Nagpur', '{}', 'play-review', 'Play review', ?)`).run(p, sqlNow()).lastInsertRowid;
  d.prepare("INSERT INTO audit(who, what, detail) VALUES ('Play review', 'joined', ?)").run(JSON.stringify({ id, role: 'electrician', demo: true }));
  console.log(`made: user ${id}`);
}
close();
