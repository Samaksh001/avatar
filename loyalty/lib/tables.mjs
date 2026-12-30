import { fill } from './brand.mjs';
import ExcelJS from 'exceljs';
import { RESULT_LABEL } from './resultLabels.mjs';

const IST = (x) => `datetime(${x}, '+330 minutes')`;
const MEMBER = "COALESCE(NULLIF(u.name,''), NULLIF(u.shop_name,''), 'Member')";
const PHONE = (x = 'u.phone') => `CASE WHEN ${x} LIKE 'bi-%' OR ${x} LIKE 'deleted-%' THEN '' ELSE ${x} END`;
const ROLES = ['retailer', 'electrician', 'stockist', 'partner', 'staff', 'godown', 'admin'];
const ROLE_LABEL = { retailer: 'Retailer', electrician: 'Electrician', stockist: 'Stockist', partner: 'Channel partner', staff: 'Shop staff', customer: 'Customer', godown: 'Godown', admin: 'Admin', guest: 'Guest' };
// A member's distributors as "A, B"; the 'contains' select filter matches one name in the list.
const DISTS = (uid) => `COALESCE((SELECT group_concat(x.name, ', ') FROM member_distributors md JOIN distributors x ON x.id=md.distributor_id WHERE md.user_id=${uid}), '')`;
const distCol = (uid) => ({ key: 'distributor', label: 'Distributor', type: 'text', sql: DISTS(uid), filter: 'select', contains: true,
  options: (d) => d.prepare('SELECT name FROM distributors ORDER BY name COLLATE NOCASE').all().map((r) => r.name) });
const roleCol = (x = 'u.role') => ({ key: 'role', label: 'Role', type: 'chip', sql: x, filter: 'select', options: ROLES, labels: ROLE_LABEL });
const DISTRICT = "COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.district'), '')";
const STATE = "COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.state'), '')";
const KYC = "COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.kyc'), '')";
const EARN = "p.amount > 0 AND p.status != 'void' AND p.part NOT IN ('change','refund')";
const PROF = (k) => `COALESCE(json_extract(CASE WHEN json_valid(u.profile) THEN u.profile END, '$.${k}'), '')`;
// KYC from the kyc table (lib/kyc.mjs). Customers have none: blank.
export const KYC_LABEL = { none: 'Not started', submitted: 'Under review', approved: 'Approved', rejected: 'Rejected' };
const KYC_STATUS = `CASE WHEN u.role NOT IN ('retailer','electrician','partner','stockist') THEN '' ${Object.entries(KYC_LABEL).map(([k, v]) => `WHEN COALESCE(k.status,'none')='${k}' THEN '${v}'`).join(' ')} END`;

export const PART_LABEL = {
  now: 'Scan', later: 'Fitted / registered', handshake: 'Handshake', claim: 'Purchase claim',
  change: 'Gift: points left over', refund: 'Gift: points back', adjust: 'Adjustment', opening: 'Opening balance',
};
const TYPE_SQL = `CASE WHEN p.code LIKE 'OPENING-%' THEN '${PART_LABEL.opening}' ${Object.entries(PART_LABEL).filter(([k]) => k !== 'opening').map(([k, v]) => `WHEN p.part='${k}' THEN '${v.replace(/'/g, "''")}'`).join(' ')} ELSE p.part END`;

export const TABLES = {
  members: {
    title: 'Members',
    from: `FROM users u
      LEFT JOIN (SELECT p.user_id, SUM(CASE WHEN ${EARN} THEN p.amount ELSE 0 END) earned,
          SUM(CASE WHEN p.status='available' THEN p.amount ELSE 0 END) avail,
          SUM(CASE WHEN p.status IN ('waiting','pending','held') THEN p.amount ELSE 0 END) onway
        FROM points p GROUP BY p.user_id) pt ON pt.user_id=u.id
      LEFT JOIN (SELECT user_id, COUNT(*) n, MAX(at) last FROM scans WHERE user_id IS NOT NULL GROUP BY user_id) sc ON sc.user_id=u.id
      LEFT JOIN (SELECT user_id, SUM(amount) n FROM payouts WHERE status='paid' GROUP BY user_id) po ON po.user_id=u.id
      LEFT JOIN (SELECT user_id, SUM(points) n FROM gift_orders WHERE status!='rejected' GROUP BY user_id) go ON go.user_id=u.id
      LEFT JOIN kyc k ON k.user_id=u.id`,
    where: 'u.deleted_at IS NULL',
    sort: ['joined', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'u.id', filter: 'number', hidden: true },
      { key: 'name', label: 'Name', type: 'text', sql: "u.name", filter: 'text' },
      { key: 'shop', label: 'Shop', type: 'text', sql: 'u.shop_name', filter: 'text' },
      roleCol(),
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: 'u.town', filter: 'text' },
      { key: 'district', label: 'District', type: 'text', sql: DISTRICT, filter: 'text', hidden: true },
      { key: 'state', label: 'State', type: 'text', sql: STATE, filter: 'text', hidden: true },
      { key: 'pin', label: 'Pin code', type: 'text', sql: 'u.pin', filter: 'text', hidden: true },
      { key: 'status', label: 'Status', type: 'chip', sql: 'u.status', filter: 'select', options: ['pending', 'approved', 'rejected', 'blocked'] },
      { key: 'kyc_status', label: 'KYC', type: 'chip', sql: KYC_STATUS, filter: 'select', options: Object.values(KYC_LABEL) },
      { key: 'kyc', label: 'Old KYC', type: 'chip', sql: KYC, filter: 'select', options: ['Verified', 'Approved', 'Pending', 'Rejected', '(none)'], hidden: true },
      { key: 'joined', label: 'Joined', type: 'date', sql: IST('u.created_at'), filter: 'daterange' },
      { key: 'dob', label: 'Date of birth', type: 'date', sql: PROF('dob'), filter: 'daterange', hidden: true },
      { key: 'email', label: 'Email', type: 'text', sql: PROF('email'), filter: 'text', hidden: true },
      { key: 'last_scan', label: 'Last scan', type: 'date', sql: IST('sc.last'), filter: 'daterange' },
      { key: 'scans', label: 'Scans', type: 'int', sql: 'COALESCE(sc.n,0)', filter: 'number', total: true },
      { key: 'earned', label: 'Earned', type: 'points', sql: 'COALESCE(pt.earned,0)', filter: 'number', total: true },
      { key: 'available', label: 'Available', type: 'points', sql: 'COALESCE(pt.avail,0)', filter: 'number', total: true },
      { key: 'on_way', label: 'On the way', type: 'points', sql: 'COALESCE(pt.onway,0)', filter: 'number', total: true, hidden: true },
      { key: 'redeemed', label: 'Redeemed', type: 'points', sql: 'COALESCE(po.n,0)+COALESCE(go.n,0)', filter: 'number', total: true },
      { key: 'upi', label: 'UPI', type: 'text', sql: 'u.upi', hidden: true },
      { key: 'pan', label: 'PAN on file', type: 'chip', sql: "CASE WHEN u.pan != '' THEN 'Yes' ELSE 'No' END", filter: 'select', options: ['Yes', 'No'], hidden: true },
      { key: 'approved_by', label: 'Approved by', type: 'text', sql: 'u.approved_by', hidden: true },
      { ...distCol('u.id'), hidden: true },
    ],
  },

  transactions: {
    title: 'Transactions',
    from: `FROM points p JOIN users u ON u.id=p.user_id LEFT JOIN codes c ON c.code=p.code LEFT JOIN products pr ON pr.id=c.product_id`,
    sort: ['date', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'p.id', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'p.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'Date', type: 'datetime', sql: IST('p.created_at'), filter: 'daterange' },
      { key: 'member', label: 'Member', type: 'text', sql: MEMBER, filter: 'text' },
      { key: 'shop', label: 'Shop', type: 'text', sql: 'u.shop_name', filter: 'text', hidden: true },
      roleCol('p.role'),
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text', hidden: true },
      { key: 'district', label: 'District', type: 'text', sql: DISTRICT, filter: 'text', hidden: true },
      { key: 'code', label: 'Code', type: 'text', sql: "CASE WHEN p.code LIKE 'OPENING-%' THEN '' ELSE p.code END", filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: "COALESCE(pr.name, '')", filter: 'text' },
      { key: 'type', label: 'Type', type: 'chip', sql: TYPE_SQL, filter: 'select', options: Object.values(PART_LABEL) },
      { key: 'credit', label: 'Credit', type: 'points', sql: "CASE WHEN p.status != 'void' AND p.amount > 0 THEN p.amount ELSE 0 END", filter: 'number', total: true },
      { key: 'debit', label: 'Debit', type: 'points', sql: "CASE WHEN p.status != 'void' AND p.amount < 0 THEN -p.amount ELSE 0 END", filter: 'number', total: true },
      { key: 'status', label: 'Status', type: 'chip', sql: 'p.status', filter: 'select', options: ['waiting', 'pending', 'held', 'available', 'requested', 'paid', 'gift', 'void'] },
      { key: 'release_at', label: 'Cashable from', type: 'date', sql: IST('p.release_at'), hidden: true },
      { key: 'reason', label: 'Reason', type: 'text', sql: 'p.reason', filter: 'text' },
    ],
  },

  scans: {
    title: 'Scans',
    from: `FROM scans s LEFT JOIN users u ON u.id=s.user_id LEFT JOIN codes c ON c.code=s.code LEFT JOIN products pr ON pr.id=c.product_id`,
    sort: ['date', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 's.id', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 's.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'Date', type: 'datetime', sql: IST('s.at'), filter: 'daterange' },
      { key: 'member', label: 'Member', type: 'text', sql: `CASE WHEN u.id IS NULL THEN 'Guest' ELSE ${MEMBER} END`, filter: 'text' },
      { ...roleCol('s.role'), options: [...ROLES, 'guest'] },
      { key: 'phone', label: 'Mobile', type: 'phone', sql: `COALESCE(${PHONE()}, '')`, filter: 'text' },
      { key: 'code', label: 'Code', type: 'text', sql: 's.code', filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: "COALESCE(pr.name, '')", filter: 'text' },
      { key: 'result', label: 'Result', type: 'chip', sql: 's.result', filter: 'select', options: (d) => d.prepare('SELECT DISTINCT result FROM scans ORDER BY result').all().map((r) => r.result), labels: RESULT_LABEL },
      { key: 'known', label: 'Our code', type: 'chip', sql: "CASE WHEN s.known THEN 'Yes' ELSE 'No' END", filter: 'select', options: ['Yes', 'No'], hidden: true },
      { key: 'pin', label: 'Pin code', type: 'text', sql: 's.pin', filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: "COALESCE(u.town, '')", filter: 'text' },
      { key: 'district', label: 'District', type: 'text', sql: DISTRICT, filter: 'text' },
      { key: 'points', label: 'Points', type: 'points', sql: "(SELECT COALESCE(SUM(p.amount),0) FROM points p WHERE p.code=s.code AND p.user_id=s.user_id AND p.amount > 0 AND p.status != 'void' AND p.part NOT IN ('change','refund') AND s.result IN ('earned','held'))", total: true },
      { key: 'shop', label: 'Billed to shop', type: 'text', sql: "COALESCE(c.shop_ledger, '')", filter: 'text', hidden: true },
      { key: 'batch', label: 'Batch', type: 'int', sql: 'c.batch_id', filter: 'number', hidden: true },
    ],
  },

  redemptions: {
    title: 'Redemptions',
    from: `FROM (
        SELECT 'P' || p.id rid, p.user_id, p.created_at at, CASE p.kind WHEN 'upi' THEN 'Cash to UPI' WHEN 'bank' THEN 'Cash to bank' ELSE 'Bill credit' END kind, '' item,
          p.amount amount, p.tds tds, p.amount - p.tds net, p.status status, CASE WHEN p.utr != '' THEN p.utr ELSE p.ref END ref, p.paid_on paid_on, p.upi dest
        FROM payouts p
        UNION ALL
        SELECT 'G' || g.id, g.user_id, g.created_at, 'Gift', g.gift_name, g.points, 0, g.points, g.status, g.tracking, substr(${IST('g.dispatched_at')}, 1, 10), g.courier
        FROM gift_orders g
      ) r JOIN users u ON u.id=r.user_id`,
    sort: ['date', 'desc'],
    columns: [
      { key: 'rid', label: 'Ref', type: 'text', sql: 'r.rid', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'r.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'Asked on', type: 'datetime', sql: IST('r.at'), filter: 'daterange' },
      { key: 'member', label: 'Member', type: 'text', sql: MEMBER, filter: 'text' },
      roleCol(),
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text' },
      { key: 'kind', label: 'Kind', type: 'chip', sql: 'r.kind', filter: 'select', options: ['Cash to UPI', 'Cash to bank', 'Bill credit', 'Gift'] },
      { key: 'item', label: 'Gift', type: 'text', sql: 'r.item', filter: 'text' },
      { key: 'amount', label: 'Amount', type: 'money', sql: 'r.amount', filter: 'number', total: true },
      { key: 'tds', label: 'TDS', type: 'money', sql: 'r.tds', total: true },
      { key: 'net', label: 'Net paid', type: 'money', sql: 'r.net', total: true },
      { key: 'status', label: 'Status', type: 'chip', sql: 'r.status', filter: 'select', options: ['requested', 'approved', 'on_hold', 'paid', 'dispatched', 'rejected'], labels: { approved: 'Under process', on_hold: 'Hold', paid: 'Transferred' } },
      { key: 'utr', label: 'UTR / tracking', type: 'text', sql: 'r.ref', filter: 'text' },
      { key: 'paid_on', label: 'Paid / sent on', type: 'date', sql: 'r.paid_on', filter: 'daterange' },
      { key: 'dest', label: 'To (UPI / courier)', type: 'text', sql: 'r.dest', hidden: true },
    ],
  },

  warranties: {
    title: 'Sales & warranty',
    from: `FROM warranties w LEFT JOIN users r ON r.id=w.retailer_id LEFT JOIN codes c ON c.code=w.code LEFT JOIN products pr ON pr.id=c.product_id LEFT JOIN users e ON e.id=w.electrician_id
      LEFT JOIN users u ON u.id=w.customer_id`,
    sort: ['sold_on', 'desc'],
    columns: [
      { key: 'user_id', label: 'Shop ID', type: 'int', sql: 'w.retailer_id', hidden: true, internal: true, filter: 'number' },
      { key: 'electrician_id', label: 'Electrician ID', type: 'int', sql: 'w.electrician_id', hidden: true, internal: true, filter: 'number' },
      { key: 'sold_on', label: 'Sold on', type: 'date', sql: 'w.started_on', filter: 'daterange' },
      { key: 'date', label: 'Recorded', type: 'datetime', sql: IST('COALESCE(w.sold_at, w.created_at)'), filter: 'daterange', hidden: true },
      { key: 'code', label: 'Code', type: 'text', sql: 'w.code', filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: "COALESCE(pr.name,'')", filter: 'text' },
      { key: 'customer_phone', label: 'Customer mobile', type: 'phone', sql: "COALESCE(NULLIF(w.customer_phone,''), " + PHONE() + ", '')", filter: 'text' },
      { key: 'customer', label: 'Customer', type: 'text', sql: "COALESCE(NULLIF(w.customer_name,''), u.name, '')", filter: 'text' },
      { key: 'shop', label: 'Shop', type: 'text', sql: "COALESCE(NULLIF(r.shop_name,''), r.name, '')", filter: 'text' },
      { key: 'sold_by', label: 'Sold by', type: 'text', sql: "COALESCE((SELECT st.name || ' (staff)' FROM users st WHERE st.id=w.staff_id), 'Owner')", filter: 'text', hidden: true },
      distCol('w.retailer_id'),
      { key: 'months', label: 'Months', type: 'int', sql: 'w.base_months', filter: 'number' },
      { key: 'ends', label: 'Warranty till', type: 'date', sql: "COALESCE(w.ends_on, date(w.started_on, '+' || w.base_months || ' months'))", filter: 'daterange' },
      { key: 'status', label: 'Status', type: 'chip', sql: `CASE WHEN w.status='claimed' THEN 'Claimed' WHEN w.base_months=0 THEN 'No warranty'
        WHEN COALESCE(w.ends_on, date(w.started_on, '+' || w.base_months || ' months')) < date('now', '+330 minutes') THEN 'Expired'
        WHEN COALESCE(w.ends_on, date(w.started_on, '+' || w.base_months || ' months')) <= date('now', '+330 minutes', '+30 days') THEN 'Expiring' ELSE 'Active' END`,
        filter: 'select', options: ['Active', 'Expiring', 'Expired', 'Claimed', 'No warranty'] },
      { key: 'replaces', label: 'Replaces', type: 'text', sql: "COALESCE(w.replaces,'')", filter: 'text', hidden: true },
      { key: 'electrician', label: 'Electrician', type: 'text', sql: "COALESCE(e.name,'')", filter: 'text' },
      { key: 'remarks', label: 'Remarks', type: 'text', sql: 'w.remarks', filter: 'text', hidden: true },
      { key: 'pin', label: 'Pin code', type: 'text', sql: 'w.pin', filter: 'text', hidden: true },
      { key: 'billed', label: 'Billed to shop', type: 'text', sql: "COALESCE(c.shop_ledger,'')", filter: 'text', hidden: true },
    ],
  },

  codes: {
    title: 'Codes',
    from: `FROM codes c JOIN products pr ON pr.id=c.product_id LEFT JOIN batches b ON b.id=c.batch_id`,
    sort: ['batch', 'desc'],
    columns: [
      { key: 'code', label: 'Code', type: 'text', sql: 'c.code', filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: 'pr.name', filter: 'text' },
      { key: 'category', label: 'Family', type: 'text', sql: "COALESCE(pr.category,'')", filter: 'text', hidden: true },
      { key: 'batch', label: 'Batch', type: 'int', sql: 'c.batch_id', filter: 'number' },
      { key: 'batch_no', label: 'Batch no.', type: 'text', sql: "COALESCE(b.batch_no,'')", filter: 'text', hidden: true },
      { key: 'made', label: 'Made', type: 'date', sql: IST('b.created_at'), filter: 'daterange' },
      { key: 'dispatched', label: 'Dispatched', type: 'datetime', sql: IST('c.dispatched_at'), filter: 'daterange' },
      { key: 'shop', label: 'Shop', type: 'text', sql: "COALESCE(c.shop_ledger,'')", filter: 'text' },
      { key: 'firm', label: 'Firm', type: 'text', sql: "COALESCE(c.shop_firm,'')", filter: 'text', hidden: true },
      { key: 'bill', label: 'Bill no.', type: 'text', sql: "COALESCE(c.bill_no,'')", filter: 'text' },
      { key: 'scanned_by', label: 'Scanned by', type: 'text', sql: "COALESCE((SELECT COALESCE(NULLIF(su.name,''), su.shop_name) FROM scans s JOIN users su ON su.id=s.user_id WHERE s.code=c.code ORDER BY s.id DESC LIMIT 1), '')", filter: 'text' },
      { key: 'scans', label: 'Scans', type: 'int', sql: '(SELECT COUNT(*) FROM scans s WHERE s.code=c.code)', filter: 'number', total: true },
      { key: 'registered', label: 'Registered', type: 'chip', sql: "CASE WHEN EXISTS (SELECT 1 FROM warranties w WHERE w.code=c.code) THEN 'Yes' ELSE 'No' END", filter: 'select', options: ['Yes', 'No'] },
    ],
  },

  batches: {
    title: 'Batches',
    from: 'FROM batches b JOIN products pr ON pr.id=b.product_id',
    sort: ['id', 'desc'],
    columns: [
      { key: 'id', label: 'Batch', type: 'int', sql: 'b.id', filter: 'number' },
      { key: 'made', label: 'Made', type: 'datetime', sql: IST('b.created_at'), filter: 'daterange' },
      { key: 'product', label: 'Product', type: 'text', sql: 'pr.name', filter: 'text' },
      { key: 'supplier', label: 'Supplier', type: 'text', sql: 'b.supplier', filter: 'text' },
      { key: 'batch_no', label: 'Batch no.', type: 'text', sql: 'b.batch_no', filter: 'text' },
      { key: 'made_on', label: 'Made on (label)', type: 'text', sql: 'b.made_on', hidden: true },
      { key: 'qty', label: 'Codes', type: 'int', sql: 'b.qty', filter: 'number', total: true },
      { key: 'dispatched', label: 'Dispatched', type: 'int', sql: '(SELECT COUNT(*) FROM codes c WHERE c.batch_id=b.id AND c.dispatched_at IS NOT NULL)', total: true },
      { key: 'registered', label: 'Registered', type: 'int', sql: '(SELECT COUNT(*) FROM warranties w JOIN codes c ON c.code=w.code WHERE c.batch_id=b.id)', total: true },
      { key: 'by', label: 'Made by', type: 'text', sql: 'b.created_by', hidden: true },
      { key: 'note', label: 'Note', type: 'text', sql: 'b.note', hidden: true },
    ],
  },

  products: {
    title: 'Products',
    from: 'FROM products pr LEFT JOIN product_groups g ON g.id=pr.group_id LEFT JOIN product_groups sg ON sg.id=pr.sub_group_id',
    sort: ['name', 'asc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'pr.id', hidden: true },
      { key: 'item_code', label: 'Item code', type: 'text', sql: "COALESCE(pr.item_code,'')", filter: 'text' },
      { key: 'name', label: 'Product', type: 'text', sql: 'pr.name', filter: 'text' },
      { key: 'category', label: 'Family', type: 'text', sql: "COALESCE(pr.category,'')", filter: 'text' },
      { key: 'section', label: 'Section', type: 'text', sql: "COALESCE(pr.section,'')", filter: 'text', hidden: true },
      { key: 'rlp', label: 'RLP', type: 'money', sql: 'pr.rlp', filter: 'number' },
      { key: 'retailer_pts', label: 'Retailer pts', type: 'int', sql: 'pr.retailer_pts', filter: 'number' },
      { key: 'electrician_pts', label: 'Electrician pts', type: 'int', sql: 'pr.electrician_pts', filter: 'number' },
      { key: 'group', label: 'Group', type: 'text', sql: "COALESCE(g.name,'')", filter: 'text' },
      { key: 'sub_group', label: 'Sub-group', type: 'text', sql: "COALESCE(sg.name,'')", filter: 'text' },
      { key: 'warranty', label: 'Warranty (months)', type: 'int', sql: 'COALESCE(pr.warranty_months, sg.warranty_months, g.warranty_months)', filter: 'number' },
      { key: 'active', label: 'Shown', type: 'chip', sql: "CASE WHEN pr.active THEN 'Yes' ELSE 'No' END", filter: 'select', options: ['Yes', 'No'] },
      { key: 'tally', label: 'Tally', type: 'chip', sql: "CASE WHEN pr.needs_review THEN 'New' WHEN pr.tally_key IS NOT NULL THEN 'Yes' ELSE 'No' END", filter: 'select', options: ['Yes', 'New', 'No'] },
      { key: 'codes', label: 'Codes', type: 'int', sql: '(SELECT COUNT(*) FROM codes c WHERE c.product_id=pr.id)', total: true },
      { key: 'registered', label: 'Sold', type: 'int', sql: '(SELECT COUNT(*) FROM warranties w JOIN codes c ON c.code=w.code WHERE c.product_id=pr.id)', total: true },
    ],
  },

  claims: {
    title: 'Claims',
    from: 'FROM claims cl JOIN users u ON u.id=cl.user_id LEFT JOIN products pr ON pr.id=cl.product_id',
    sort: ['date', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'cl.id', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'cl.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'Sent', type: 'datetime', sql: IST('cl.created_at'), filter: 'daterange' },
      { key: 'member', label: 'Member', type: 'text', sql: MEMBER, filter: 'text' },
      roleCol('cl.role'),
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: "COALESCE(pr.name,'')", filter: 'text' },
      { key: 'qty', label: 'Units', type: 'int', sql: 'cl.qty', filter: 'number', total: true },
      { key: 'shop', label: 'Bought from', type: 'text', sql: 'cl.shop', filter: 'text' },
      { key: 'bill_no', label: 'Bill no.', type: 'text', sql: 'cl.bill_no', filter: 'text' },
      { key: 'status', label: 'Status', type: 'chip', sql: 'cl.status', filter: 'select', options: ['pending', 'approved', 'rejected'] },
      { key: 'approved_qty', label: 'Approved units', type: 'int', sql: 'cl.approved_qty', total: true },
      { key: 'rate', label: 'Rate', type: 'int', sql: 'cl.rate' },
      { key: 'points', label: 'Points', type: 'points', sql: 'COALESCE(cl.points,0)', filter: 'number', total: true },
      { key: 'note', label: 'Note', type: 'text', sql: 'cl.note', filter: 'text' },
      { key: 'decided_by', label: 'Decided by', type: 'text', sql: 'cl.decided_by', hidden: true },
    ],
  },

  tickets: {
    title: 'Help desk',
    from: 'FROM complaints t JOIN users u ON u.id=t.customer_id LEFT JOIN codes c ON c.code=t.code LEFT JOIN products pr ON pr.id=c.product_id',
    sort: ['date', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 't.id', hidden: true, internal: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 't.customer_id', hidden: true, internal: true, filter: 'number' },
      { key: 'ref', label: 'Ref', type: 'text', sql: "CASE WHEN t.kind='ticket' THEN 'HD-' ELSE 'SC-' END || substr('00000' || t.id, -5)", filter: 'text' },
      { key: 'date', label: 'Opened', type: 'datetime', sql: IST('t.created_at'), filter: 'daterange' },
      { key: 'kind', label: 'Kind', type: 'chip', sql: "CASE WHEN t.kind='ticket' THEN 'Help question' ELSE 'Service request' END", filter: 'select', options: ['Help question', 'Service request'] },
      { key: 'member', label: 'From', type: 'text', sql: MEMBER, filter: 'text' },
      roleCol(),
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text' },
      { key: 'topic', label: 'Topic', type: 'text', sql: 't.topic', filter: 'text', hidden: true },
      { key: 'product', label: 'Product', type: 'text', sql: "COALESCE(pr.name,'')", filter: 'text' },
      { key: 'problem', label: 'Message', type: 'text', sql: 't.problem', filter: 'text' },
      { key: 'status', label: 'Status', type: 'chip', sql: 't.status', filter: 'select', options: ['new', 'sent_to_service', 'answered', 'closed'] },
      { key: 'replies', label: 'Replies', type: 'int', sql: '(SELECT COUNT(*) FROM complaint_replies r WHERE r.complaint_id=t.id)' },
      { key: 'closed', label: 'Closed', type: 'datetime', sql: IST('t.closed_at'), filter: 'daterange', hidden: true },
    ],
  },

  ledger: {
    title: 'Ledger',
    from: `FROM (
        SELECT p.user_id, p.created_at at, 0 grp, p.id sid,
          CASE WHEN p.code LIKE 'OPENING-%' OR p.code LIKE 'ADJ-%' OR p.code LIKE 'GF-%' THEN '' ELSE p.code END code,
          COALESCE(pr.name,'') product,
          CASE WHEN p.reopened_at IS NOT NULL THEN 'Reopened (void)' WHEN p.part='adjust' THEN CASE WHEN p.amount < 0 THEN 'Adjustment −' ELSE 'Adjustment +' END ELSE ${TYPE_SQL} END type,
          CASE WHEN p.part='adjust' THEN p.code || ': ' || p.reason ELSE p.reason END remark,
          CASE WHEN p.status != 'void' AND p.amount > 0 THEN p.amount ELSE 0 END credit,
          CASE WHEN p.status != 'void' AND p.amount < 0 THEN -p.amount ELSE 0 END debit, p.status status, p.proof proof
        FROM points p LEFT JOIN codes c ON c.code=p.code LEFT JOIN products pr ON pr.id=c.product_id
        UNION ALL
        SELECT user_id, created_at, 1, id, '', '', CASE kind WHEN 'upi' THEN 'Cash-out to UPI' WHEN 'bank' THEN 'Cash-out to bank' ELSE 'Bill credit' END,
          'P-' || id || CASE WHEN utr != '' THEN ' · UTR ' || utr WHEN ref != '' THEN ' · ' || ref ELSE '' END, 0, amount, status, ''
        FROM payouts WHERE status != 'rejected'
        UNION ALL
        SELECT g.user_id, g.created_at, 2, g.id, '', g.gift_name, 'Gift', 'GF-' || substr('00000' || g.id, -5),
          0, (SELECT COALESCE(SUM(x.amount),0) FROM points x WHERE x.gift_id=g.id AND x.status='gift'), g.status, ''
        FROM gift_orders g
      ) l`,
    sort: ['n', 'desc'],
    columns: [
      { key: 'n', label: 'Line', type: 'int', sql: 'ROW_NUMBER() OVER (PARTITION BY l.user_id ORDER BY l.at, l.grp, l.sid)', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'l.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'Date', type: 'datetime', sql: IST('l.at'), filter: 'daterange' },
      { key: 'type', label: 'Type', type: 'chip', sql: 'l.type', filter: 'text' },
      { key: 'remark', label: 'Remark', type: 'text', sql: 'l.remark', filter: 'text' },
      { key: 'code', label: 'Code', type: 'text', sql: 'l.code', filter: 'text' },
      { key: 'product', label: 'Product', type: 'text', sql: 'l.product', filter: 'text' },
      { key: 'credit', label: 'Credit', type: 'points', sql: 'l.credit', filter: 'number', total: true },
      { key: 'debit', label: 'Debit', type: 'points', sql: 'l.debit', filter: 'number', total: true },
      { key: 'balance', label: 'Balance', type: 'points', sql: 'SUM(l.credit - l.debit) OVER (PARTITION BY l.user_id ORDER BY l.at, l.grp, l.sid ROWS UNBOUNDED PRECEDING)' },
      { key: 'status', label: 'Status', type: 'chip', sql: 'l.status', filter: 'select', options: ['waiting', 'pending', 'held', 'available', 'requested', 'approved', 'on_hold', 'paid', 'gift', 'dispatched', 'void'] },
      { key: 'proof', label: 'Proof', type: 'text', sql: 'l.proof', hidden: true, internal: true },
    ],
  },

  // KYC queue: waiting ones first (oldest first), then rejected, then approved.
  kyc: {
    title: 'KYC',
    from: 'FROM kyc k JOIN users u ON u.id=k.user_id',
    where: "u.deleted_at IS NULL AND k.status != 'none'",
    sort: ['queue', 'asc'],
    columns: [
      { key: 'submitted', label: 'Sent', type: 'datetime', sql: IST('COALESCE(k.submitted_at, k.updated_at)'), filter: 'daterange' },
      { key: 'queue', label: 'Queue', type: 'int', sql: "CASE k.status WHEN 'submitted' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END", hidden: true, internal: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'u.id', hidden: true, internal: true, filter: 'number' },
      { key: 'member', label: 'Member', type: 'text', sql: MEMBER, filter: 'text' },
      { key: 'shop', label: 'Shop', type: 'text', sql: 'u.shop_name', filter: 'text', hidden: true },
      { ...roleCol(), hidden: true, options: ['retailer', 'electrician'] },
      { key: 'phone', label: 'Mobile', type: 'phone', sql: PHONE(), filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: 'u.town', filter: 'text' },
      { key: 'district', label: 'District', type: 'text', sql: DISTRICT, filter: 'text', hidden: true },
      { key: 'status', label: 'KYC', type: 'chip', sql: 'k.status', filter: 'select', options: ['submitted', 'approved', 'rejected'], labels: { submitted: 'Under review', approved: 'Approved', rejected: 'Rejected' } },
      { key: 'aadhaar', label: 'Aadhaar', type: 'text', sql: "CASE WHEN k.aadhaar_last4 != '' THEN '•••• ' || k.aadhaar_last4 ELSE '' END" },
      // Last 4 only (screen and export); the full PAN is the logged Reveal on the member's KYC.
      { key: 'pan', label: 'PAN', type: 'text', sql: "CASE WHEN k.pan != '' THEN '••••••' || substr(k.pan, -4) ELSE '' END", filter: 'text' },
      { key: 'pref', label: 'Paid by', type: 'chip', sql: "CASE k.pref WHEN 'upi' THEN 'UPI' WHEN 'bank' THEN 'Bank' ELSE '' END", filter: 'select', options: ['UPI', 'Bank', '(none)'], hidden: true },
      { key: 'photos', label: 'Photos', type: 'int', sql: "(k.aadhaar_front != '') + (k.aadhaar_back != '') + (k.pan_photo != '') + (k.passbook_photo != '')", hidden: true },
      { key: 'reason', label: 'Reason', type: 'text', sql: 'k.reason', filter: 'text' },
      { key: 'decided_by', label: 'Decided by', type: 'text', sql: 'k.decided_by', filter: 'text', hidden: true },
      { key: 'decided_at', label: 'Decided', type: 'datetime', sql: IST('k.decided_at'), filter: 'daterange', hidden: true },
    ],
  },

  audit: {
    title: 'Audit log',
    from: 'FROM audit a',
    sort: ['at', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'a.id', hidden: true },
      { key: 'at', label: 'When', type: 'datetime', sql: IST('a.at'), filter: 'daterange' },
      { key: 'who', label: 'Who', type: 'text', sql: 'a.who', filter: 'text' },
      { key: 'what', label: 'What', type: 'text', sql: 'a.what', filter: 'text' },
      { key: 'detail', label: 'Detail', type: 'text', sql: 'a.detail', filter: 'text' },
    ],
  },

  flags: {
    title: 'Checks',
    from: 'FROM flags f LEFT JOIN users u ON u.id=f.user_id',
    sort: ['date', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'f.id', hidden: true },
      { key: 'user_id', label: 'Member ID', type: 'int', sql: 'f.user_id', hidden: true, internal: true, filter: 'number' },
      { key: 'date', label: 'When', type: 'datetime', sql: IST('f.created_at'), filter: 'daterange' },
      { key: 'kind', label: 'Check', type: 'chip', sql: 'f.kind', filter: 'select',
        options: ['counterfeit', 'two_cities', 'cap', 'inside_shop', 'no_location', 'many_fast', 'same_person', 'same_pan', 'customer_limit', 'sold_twice', 'not_dispatched', 'shop_unmatched', 'other_firm', 'via_distributor'],
        labels: { counterfeit: 'Code we never made', two_cities: 'Same code far apart', cap: 'Too many scans in a day', inside_shop: 'Electrician scan inside a shop', no_location: 'Scan with no clear location', many_fast: 'Many scans fast',
          same_person: 'Shop and electrician look like one person', same_pan: 'Same PAN on a shop and an electrician', customer_limit: 'Too many units to one customer', sold_twice: 'Same unit sold again',
          not_dispatched: 'Not billed to any shop yet', shop_unmatched: 'Shop not matched to Tally', other_firm: 'Billed in the other firm', via_distributor: 'Billed to a distributor' } },
      { key: 'member', label: 'Member', type: 'text', sql: `CASE WHEN u.id IS NULL THEN '' ELSE ${MEMBER} END`, filter: 'text' },
      { key: 'phone', label: 'Mobile', type: 'phone', sql: `COALESCE(${PHONE()}, '')`, filter: 'text' },
      { key: 'code', label: 'Code', type: 'text', sql: "COALESCE(f.code,'')", filter: 'text' },
      { key: 'reason', label: 'Reason', type: 'text', sql: 'f.reason', filter: 'text' },
      { key: 'status', label: 'Status', type: 'chip', sql: 'f.status', filter: 'select', options: ['open', 'cleared', 'confirmed'], labels: { cleared: 'released', confirmed: 'stopped' } },
      { key: 'decided_by', label: 'Decided by', type: 'text', sql: 'f.decided_by', hidden: true },
    ],
  },
};

const fail = (status, message) => Object.assign(new Error(message), { status });
const SIZES = [25, 50, 100, 500];
const TEXTY = new Set(['text', 'phone', 'chip']);
const NUMERIC = new Set(['int', 'money', 'points']);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const q = (k) => `"${k}"`; // keys are spec identifiers only

// ---------- "What we learn" reports as tables (each a derived table) ----------
Object.assign(TABLES, {
  r_pins: {
    title: 'Where it is installed (by pin code)',
    from: `FROM (SELECT w.pin, COUNT(*) installs, COUNT(DISTINCT COALESCE(NULLIF(w.customer_phone,''), w.customer_id)) homes, SUM(CASE WHEN w.electrician_id IS NOT NULL THEN 1 ELSE 0 END) with_el,
      GROUP_CONCAT(DISTINCT NULLIF(u.town,'')) towns FROM warranties w LEFT JOIN users u ON u.id=COALESCE(w.retailer_id, w.customer_id) WHERE w.pin != '' GROUP BY w.pin) x`,
    sort: ['installs', 'desc'],
    columns: [
      { key: 'pin', label: 'Pin code', type: 'text', sql: 'x.pin', filter: 'text' },
      { key: 'towns', label: 'Towns', type: 'text', sql: "COALESCE(x.towns,'')", filter: 'text' },
      { key: 'installs', label: 'Installs', type: 'int', sql: 'x.installs', total: true, filter: 'number' },
      { key: 'homes', label: 'Homes', type: 'int', sql: 'x.homes', total: true },
      { key: 'with_el', label: 'With an electrician', type: 'int', sql: 'x.with_el', total: true },
    ],
  },
  r_shops: {
    title: 'Sell-through by shop',
    from: `FROM (SELECT c.shop_ledger shop, COALESCE(c.shop_firm,'') firm, COUNT(*) dispatched,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='retailer') THEN 1 ELSE 0 END) shop_scanned,
      SUM(CASE WHEN EXISTS (SELECT 1 FROM points p WHERE p.code=c.code AND p.role='electrician') OR EXISTS (SELECT 1 FROM warranties w WHERE w.code=c.code) THEN 1 ELSE 0 END) installed,
      ROUND(AVG((SELECT julianday(MIN(s.at)) FROM scans s WHERE s.code=c.code AND s.role IN ('electrician','customer') AND s.result NOT IN ('needs_approval','bad_code')) - julianday(c.dispatched_at)), 1) days,
      MAX(c.dispatched_at) last, MAX(sh.key) shop_key, MAX(sh.town) town
      FROM codes c LEFT JOIN shops sh ON sh.ledger=c.shop_ledger AND COALESCE(sh.firm,'')=COALESCE(c.shop_firm,'') WHERE c.dispatched_at IS NOT NULL GROUP BY c.shop_ledger, c.shop_firm) x`,
    sort: ['dispatched', 'desc'],
    columns: [
      { key: 'shop', label: 'Shop', type: 'text', sql: 'x.shop', filter: 'text', link: ['shop', 'shop_key'] },
      { key: 'shop_key', label: 'Shop key', type: 'text', sql: 'x.shop_key', hidden: true, internal: true },
      { key: 'firm', label: 'Firm', type: 'text', sql: 'x.firm', filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: "COALESCE(x.town,'')", filter: 'text' },
      { key: 'dispatched', label: 'Dispatched', type: 'int', sql: 'x.dispatched', total: true, filter: 'number' },
      { key: 'shop_scanned', label: 'Shop scanned', type: 'int', sql: 'x.shop_scanned', total: true },
      { key: 'installed', label: 'Installed', type: 'int', sql: 'x.installed', total: true },
      { key: 'pct', label: 'Sold through %', type: 'int', sql: 'CASE WHEN x.dispatched THEN ROUND(100.0 * x.installed / x.dispatched) ELSE 0 END', filter: 'number' },
      { key: 'days', label: 'Days to install', type: 'text', sql: "CASE WHEN x.days >= 0 THEN CAST(x.days AS TEXT) ELSE '' END" },
      { key: 'last', label: 'Last dispatch', type: 'date', sql: IST('x.last'), filter: 'daterange' },
    ],
  },
  r_electricians: {
    title: 'Electricians: top and where they buy',
    from: `FROM (SELECT u.id, ${MEMBER} name, ${PHONE()} phone, u.town, u.pin, ${DISTRICT} district, u.status,
      (SELECT COUNT(DISTINCT p.code) FROM points p WHERE p.user_id=u.id AND p.part NOT IN ('change','refund') AND p.code NOT LIKE 'OPENING-%') scans,
      (SELECT COUNT(DISTINCT p.code) FROM points p WHERE p.user_id=u.id AND p.part NOT IN ('change','refund') AND p.code NOT LIKE 'OPENING-%' AND p.created_at >= datetime('now','-90 days')) scans90,
      (SELECT COUNT(*) FROM warranties w WHERE w.electrician_id=u.id) verified,
      (SELECT COALESCE(SUM(p.amount),0) FROM points p WHERE p.user_id=u.id AND ${EARN}) earned,
      (SELECT GROUP_CONCAT(shop, ', ') FROM (SELECT COALESCE(c.shop_ledger,'not dispatched') || ' (' || COUNT(*) || ')' shop FROM points p JOIN codes c ON c.code=p.code WHERE p.user_id=u.id AND p.part='now' GROUP BY c.shop_ledger ORDER BY COUNT(*) DESC LIMIT 3)) buys_from
      FROM users u WHERE u.role='electrician' AND u.deleted_at IS NULL) x`,
    sort: ['scans90', 'desc'],
    columns: [
      { key: 'id', label: 'ID', type: 'int', sql: 'x.id', hidden: true, internal: true },
      { key: 'name', label: 'Electrician', type: 'text', sql: 'x.name', filter: 'text', link: ['member', 'id'] },
      { key: 'phone', label: 'Mobile', type: 'phone', sql: "COALESCE(x.phone,'')", filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: "COALESCE(x.town,'')", filter: 'text' },
      { key: 'district', label: 'District', type: 'text', sql: 'x.district', filter: 'text' },
      { key: 'status', label: 'Status', type: 'chip', sql: 'x.status', filter: 'select', options: ['approved', 'pending', 'rejected', 'blocked'] },
      { key: 'scans90', label: 'Codes, 90 days', type: 'int', sql: 'x.scans90', total: true, filter: 'number' },
      { key: 'scans', label: 'Codes in all', type: 'int', sql: 'x.scans', total: true, filter: 'number' },
      { key: 'verified', label: 'Verified installs', type: 'int', sql: 'x.verified', total: true },
      { key: 'earned', label: 'Earned', type: 'points', sql: 'x.earned', total: true },
      { key: 'buys_from', label: 'Buys from (shop billed)', type: 'text', sql: "COALESCE(x.buys_from,'')", filter: 'text' },
    ],
  },
  r_fakes: {
    title: 'Unknown codes (possible fakes)',
    from: `FROM (SELECT s.code, COUNT(*) scans, COUNT(DISTINCT s.user_id) people, GROUP_CONCAT(DISTINCT NULLIF(s.pin,'')) pins, MIN(s.at) first, MAX(s.at) last FROM scans s WHERE s.result='unknown' GROUP BY s.code) x`,
    sort: ['last', 'desc'],
    columns: [
      { key: 'code', label: 'Code scanned', type: 'text', sql: 'x.code', filter: 'text', link: ['code', 'code'] },
      { key: 'scans', label: 'Times', type: 'int', sql: 'x.scans', total: true, filter: 'number' },
      { key: 'people', label: 'People', type: 'int', sql: 'x.people' },
      { key: 'pins', label: 'Pin codes', type: 'text', sql: "COALESCE(x.pins,'')", filter: 'text' },
      { key: 'first', label: 'First', type: 'datetime', sql: IST('x.first'), filter: 'daterange' },
      { key: 'last', label: 'Last', type: 'datetime', sql: IST('x.last'), filter: 'daterange' },
    ],
  },
  r_homes: {
    title: 'Households with 2+ products',
    // By the customer's mobile typed at the sale (shown masked).
    from: `FROM (SELECT w.customer_phone id, COALESCE(NULLIF(MAX(w.customer_name),''), substr(w.customer_phone,1,2) || '•••••' || substr(w.customer_phone,8)) name, MAX(r.town) town, MAX(w.pin) pin,
      COUNT(w.code) products, MIN(w.started_on) first, MAX(w.started_on) last, GROUP_CONCAT(DISTINCT pr.category) cats
      FROM warranties w JOIN codes c ON c.code=w.code JOIN products pr ON pr.id=c.product_id LEFT JOIN users r ON r.id=w.retailer_id
      WHERE w.customer_phone != '' AND w.replaces IS NULL GROUP BY w.customer_phone HAVING COUNT(w.code) >= 2) x`,
    sort: ['products', 'desc'],
    columns: [
      { key: 'name', label: 'Home', type: 'text', sql: 'x.name', filter: 'text' },
      { key: 'town', label: 'Town', type: 'text', sql: "COALESCE(x.town,'')", filter: 'text' },
      { key: 'pin', label: 'Pin', type: 'text', sql: "COALESCE(x.pin,'')", filter: 'text' },
      { key: 'products', label: 'Products', type: 'int', sql: 'x.products', total: true, filter: 'number' },
      { key: 'cats', label: 'Families', type: 'text', sql: "COALESCE(x.cats,'')", filter: 'text' },
      { key: 'first', label: 'First', type: 'date', sql: 'x.first', filter: 'daterange' },
      { key: 'last', label: 'Latest', type: 'date', sql: 'x.last' },
    ],
  },
  r_failures: {
    title: 'Complaints by batch',
    from: `FROM (SELECT b.id, b.batch_no, b.supplier, pr.id product_id, pr.name product, b.qty made,
      (SELECT COUNT(*) FROM warranties w JOIN codes c ON c.code=w.code WHERE c.batch_id=b.id) registered,
      (SELECT COUNT(*) FROM complaints k JOIN codes c ON c.code=k.code WHERE c.batch_id=b.id) complaints
      FROM batches b JOIN products pr ON pr.id=b.product_id) x`,
    where: 'x.complaints > 0',
    sort: ['complaints', 'desc'],
    columns: [
      { key: 'batch', label: 'Batch', type: 'text', sql: "'Batch ' || x.id || CASE WHEN COALESCE(x.batch_no,'') != '' THEN ' · no. ' || x.batch_no ELSE '' END", link: ['batch', 'id'] },
      { key: 'id', label: 'Batch ID', type: 'int', sql: 'x.id', hidden: true, internal: true },
      { key: 'product_id', label: 'Product ID', type: 'int', sql: 'x.product_id', hidden: true, internal: true },
      { key: 'product', label: 'Product', type: 'text', sql: 'x.product', filter: 'text', link: ['product', 'product_id'] },
      { key: 'supplier', label: 'Supplier', type: 'text', sql: 'x.supplier', filter: 'text' },
      { key: 'made', label: 'Made', type: 'int', sql: 'x.made', total: true },
      { key: 'registered', label: 'Registered', type: 'int', sql: 'x.registered', total: true },
      { key: 'complaints', label: 'Complaints', type: 'int', sql: 'x.complaints', total: true },
      { key: 'per1000', label: 'Per 1,000 registered', type: 'int', sql: 'CASE WHEN x.registered THEN ROUND(1000.0 * x.complaints / x.registered) END' },
    ],
  },
});

// Circulation: names, codes, products, batches link to their own admin page.
// link = [page, row key holding the id]. Product links need the product id in the row.
for (const spec of Object.values(TABLES)) {
  const has = (k) => spec.columns.some((c) => c.key === k);
  if (!has('product_id') && !/^FROM \(/.test(spec.from) && / pr ON pr\.id=/.test(spec.from) && has('product')) spec.columns.push({ key: 'product_id', label: 'Product ID', type: 'int', sql: 'pr.id', hidden: true, internal: true, filter: 'number' });
  for (const c of spec.columns) {
    if (c.link) continue;
    if (['member', 'customer'].includes(c.key) && has('user_id')) c.link = ['member', 'user_id'];
    else if (c.key === 'code' && spec !== TABLES.audit) c.link = ['code', 'code'];
    else if (c.key === 'product' && has('product_id')) c.link = ['product', 'product_id'];
    else if (c.key === 'electrician' && has('electrician_id')) c.link = ['member', 'electrician_id'];
  }
}
TABLES.members.columns.find((c) => c.key === 'name').link = ['member', 'id'];
TABLES.products.columns.find((c) => c.key === 'name').link = ['product', 'id'];
TABLES.batches.columns.find((c) => c.key === 'id').link = ['batch', 'id'];
TABLES.codes.columns.find((c) => c.key === 'batch').link = ['batch', 'batch'];

export function specOf(name) {
  const s = Object.prototype.hasOwnProperty.call(TABLES, name) ? TABLES[name] : null;
  if (!s) throw fail(404, 'No such table.');
  return s;
}

// Column meta for the browser (no SQL).
export function columnsMeta(d, spec) {
  return spec.columns.map((c) => ({
    key: c.key, label: c.label, type: c.type, sortable: c.sortable !== false, hidden: !!c.hidden, internal: !!c.internal, total: !!c.total,
    link: c.link || undefined, filter: c.filter || null, options: c.filter === 'select' ? (typeof c.options === 'function' ? c.options(d) : c.options || []) : undefined, labels: c.labels,
  }));
}

// Reads ?q= & f.<key>= into WHERE pieces over the inner query's columns.
function whereOf(spec, params = {}) {
  const parts = [], args = [], used = [];
  const qv = String(params.q ?? '').trim().slice(0, 80);
  if (qv) {
    const cols = spec.columns.filter((c) => TEXTY.has(c.type));
    parts.push(`(${cols.map((c) => `${q(c.key)} LIKE ?`).join(' OR ')})`);
    cols.forEach(() => args.push(`%${qv}%`));
  }
  for (const c of spec.columns) {
    if (!c.filter) continue;
    let v = params[`f.${c.key}`] ?? params.f?.[c.key];
    if (Array.isArray(v)) v = v.join(',');
    if (v === undefined || v === null || String(v) === '') continue;
    v = String(v).slice(0, 200);
    if (c.filter === 'text') { parts.push(`${q(c.key)} LIKE ?`); args.push(`%${v}%`); used.push([c, v]); }
    else if (c.filter === 'select' && c.contains) {
      const list = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 30);
      if (list.length) { parts.push(`(${list.map(() => `(', ' || COALESCE(${q(c.key)},'') || ', ') LIKE ?`).join(' OR ')})`); args.push(...list.map((x) => `%, ${x.replace(/[%_]/g, '')}, %`)); used.push([c, v]); }
    } else if (c.filter === 'select') {
      const list = v.split(',').map((x) => (x === '(none)' ? '' : x)).slice(0, 30);
      parts.push(`COALESCE(${q(c.key)},'') IN (${list.map(() => '?').join(',')})`); args.push(...list); used.push([c, v]);
    } else if (c.filter === 'daterange') {
      const [a, b] = v.split('..');
      if (a && DAY.test(a)) { parts.push(`substr(${q(c.key)},1,10) >= ?`); args.push(a); }
      if (b && DAY.test(b)) { parts.push(`substr(${q(c.key)},1,10) <= ?`); args.push(b); }
      if ((a && DAY.test(a)) || (b && DAY.test(b))) used.push([c, `${a || '…'} to ${b || '…'}`]);
    } else if (c.filter === 'number') {
      const [a, b] = v.includes('..') ? v.split('..') : [v, v];
      const okA = a !== '' && Number.isFinite(+a), okB = b !== '' && Number.isFinite(+b);
      if (okA) { parts.push(`${q(c.key)} >= ?`); args.push(+a); }
      if (okB) { parts.push(`${q(c.key)} <= ?`); args.push(+b); }
      if (okA || okB) used.push([c, v.includes('..') ? `${okA ? a : '…'} to ${okB ? b : '…'}` : v]);
    }
  }
  return { sql: parts.length ? `WHERE ${parts.join(' AND ')}` : '', args, used, q: qv };
}

const innerOf = (spec) => `SELECT ${spec.columns.map((c) => `${c.sql} AS ${q(c.key)}`).join(', ')} ${spec.from}${spec.where ? ` WHERE ${spec.where}` : ''}`;

function orderOf(spec, params) {
  const want = String(params.sort || '');
  const col = spec.columns.find((c) => c.key === want && c.sortable !== false);
  const key = col ? col.key : spec.sort[0];
  const dir = col ? (String(params.dir).toLowerCase() === 'asc' ? 'ASC' : 'DESC') : spec.sort[1].toUpperCase() === 'ASC' ? 'ASC' : 'DESC';
  const c = spec.columns.find((x) => x.key === key);
  const tie = spec.columns[0].key === key ? '' : `, ${q(spec.columns[0].key)} ${dir}`;
  return { sql: `ORDER BY ${TEXTY.has(c.type) ? `${q(key)} COLLATE NOCASE` : q(key)} ${dir}${tie}`, key, dir: dir.toLowerCase() };
}

// Counts per value of a few columns, with the table's filters: the scans header.
export function groupCounts(d, name, params = {}, keys = [], limit = 6) {
  const spec = specOf(name);
  const w = whereOf(spec, params);
  const inner = innerOf(spec);
  const out = { total: d.prepare(`SELECT COUNT(*) n FROM (${inner}) t ${w.sql}`).get(...w.args).n };
  for (const k of keys) {
    const c = spec.columns.find((x) => x.key === k); if (!c) continue;
    out[k] = d.prepare(`SELECT COALESCE(${q(k)},'') v, COUNT(*) n FROM (${inner}) t ${w.sql} GROUP BY 1 ORDER BY n DESC LIMIT ?`).all(...w.args, limit);
  }
  return out;
}

export function queryTable(d, name, params = {}, { all = false } = {}) {
  const spec = specOf(name);
  const w = whereOf(spec, params);
  const o = orderOf(spec, params);
  const inner = innerOf(spec);
  const totalCols = spec.columns.filter((c) => c.total);
  const agg = d.prepare(`SELECT COUNT(*) AS n${totalCols.map((c) => `, COALESCE(SUM(${q(c.key)}),0) AS ${q(c.key)}`).join('')} FROM (${inner}) t ${w.sql}`).get(...w.args);
  const size = all ? Math.min(agg.n, 200000) : SIZES.includes(+params.size) ? +params.size : 50;
  const pages = Math.max(1, Math.ceil(agg.n / (size || 1)));
  const page = all ? 1 : Math.min(pages, Math.max(1, Math.floor(+params.page) || 1));
  const rows = d.prepare(`SELECT * FROM (${inner}) t ${w.sql} ${o.sql} LIMIT ? OFFSET ?`).all(...w.args, size || 0, (page - 1) * size);
  const totals = {}; for (const c of totalCols) totals[c.key] = agg[c.key];
  return {
    title: spec.title, columns: columnsMeta(d, spec), rows, total: agg.n, totals, page, size, pages, sort: o.key, dir: o.dir,
    filters: w.used.map(([c, v]) => ({ key: c.key, label: c.label, value: v })), q: w.q,
  };
}

// ---------- export ----------
const istNow = (ms = Date.now()) => new Date(ms + 5.5 * 3600e3).toISOString().replace('T', ' ').slice(0, 16);
export const fileName = (name, ext, ms = Date.now()) => `loyalty-${name}-${istNow(ms).slice(0, 10)}.${ext}`;

function shownColumns(spec, params) {
  const want = String(params.cols || '').split(',').filter(Boolean);
  const vis = spec.columns.filter((c) => !c.internal);
  if (!want.length) return vis.filter((c) => !c.hidden);
  const picked = want.map((k) => vis.find((c) => c.key === k)).filter(Boolean);
  return picked.length ? picked : vis.filter((c) => !c.hidden);
}
const labelOf = (c, v) => (c.labels && v != null && c.labels[v] !== undefined ? c.labels[v] : v);
function filterLine(res) {
  const bits = res.filters.map((f) => `${f.label}: ${f.value}`);
  if (res.q) bits.unshift(`Search: "${res.q}"`);
  return bits.length ? bits.join(' · ') : 'All rows (no filters)';
}
// 'YYYY-MM-DD[ HH:MM:SS]' already in India time -> a Date Excel shows as that same wall time.
function excelDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s || ''));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0))) : null;
}
const FMT = { money: '"₹"#,##,##0.00', points: '#,##0', int: '#,##0', date: 'dd-mmm-yyyy', datetime: 'dd-mmm-yyyy hh:mm', phone: '@', text: '@' };
const WIDTH = { money: 14, points: 11, int: 9, date: 13, datetime: 18, phone: 13, chip: 14 };
const colLetter = (n) => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };

export async function exportXlsx(d, name, params = {}, { now = Date.now() } = {}) {
  const spec = specOf(name);
  const res = queryTable(d, name, params, { all: true });
  const cols = shownColumns(spec, params);
  const wb = new ExcelJS.Workbook();
  wb.creator = fill('%APP% Loyalty'); wb.created = new Date(now);
  const ws = wb.addWorksheet(spec.title.slice(0, 31), { views: [{ state: 'frozen', ySplit: 3, xSplit: 0, showGridLines: false }] });
  const last = colLetter(cols.length - 1);
  ws.mergeCells(`A1:${last}1`); ws.mergeCells(`A2:${last}2`);
  ws.getCell('A1').value = fill(`%APP% Loyalty · ${spec.title}`);
  ws.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF18181B' } };
  ws.getCell('A2').value = `${filterLine(res)} · ${res.total.toLocaleString('en-IN')} rows · made ${istNow(now)} IST`;
  ws.getCell('A2').font = { size: 10, color: { argb: 'FF6B6B76' } };
  ws.getRow(1).height = 22;
  const head = ws.getRow(3);
  cols.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c.label;
    cell.font = { bold: true, color: { argb: 'FF18181B' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4EEFA' } };
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFCBB8DC' } } };
    cell.alignment = { vertical: 'middle', horizontal: NUMERIC.has(c.type) ? 'right' : 'left' };
  });
  head.height = 20;
  const widths = cols.map((c) => Math.max(WIDTH[c.type] || 10, c.label.length + 2));
  res.rows.forEach((r, ri) => {
    const row = ws.getRow(4 + ri);
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      let v = r[c.key];
      if (c.type === 'date' || c.type === 'datetime') v = excelDate(v);
      else if (NUMERIC.has(c.type)) v = v === null || v === undefined || v === '' ? null : Number(v);
      else v = v === null || v === undefined ? '' : String(labelOf(c, v));
      cell.value = v;
      if (FMT[c.type]) cell.numFmt = FMT[c.type];
      if (typeof v === 'string') widths[i] = Math.min(48, Math.max(widths[i], v.length + 2));
    });
  });
  const first = 4, end = 3 + res.rows.length;
  ws.autoFilter = { from: { row: 3, column: 1 }, to: { row: Math.max(3, end), column: cols.length } };
  if (cols.some((c) => c.total)) {
    const tr = ws.getRow(end + 1);
    cols.forEach((c, i) => {
      const cell = tr.getCell(i + 1);
      if (i === 0 && !c.total) cell.value = 'Total';
      if (c.total) {
        const L = colLetter(i);
        cell.value = res.rows.length ? { formula: `SUBTOTAL(109,${L}${first}:${L}${end})`, result: Number(res.totals[c.key]) || 0 } : 0;
        cell.numFmt = FMT[c.type] || '#,##0';
      }
      cell.font = { bold: true };
      cell.border = { top: { style: 'thin', color: { argb: 'FF18181B' } } };
    });
  }
  ws.columns.forEach((col, i) => { col.width = widths[i]; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function exportCsv(d, name, params = {}) {
  const spec = specOf(name);
  const res = queryTable(d, name, params, { all: true });
  const cols = shownColumns(spec, params);
  const lines = [cols.map((c) => csvCell(c.label)).join(','), ...res.rows.map((r) => cols.map((c) => csvCell(labelOf(c, r[c.key]))).join(','))];
  return '﻿' + lines.join('\r\n') + '\r\n';
}
// One CSV cell. Numbers go as they are; text that Excel would run as a formula
// (starting = + - @, tab or CR) gets a leading ' (shared with server.mjs sleeping.csv).
export function csvCell(v) {
  if (typeof v === 'number') return String(v);
  const s = String(v ?? ''), risky = /^[=+\-@\t\r]/.test(s);
  return risky || /[",\n\r]/.test(s) ? `"${(risky ? "'" : '') + s.replace(/"/g, '""')}"` : s;
}
