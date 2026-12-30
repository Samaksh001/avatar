import { classify } from './whatsappBot.mjs';
import { isPaymentReminderTemplateCompatible } from './whatsappConnect.mjs';
import { ledgerStatement } from './reports.mjs';

let passed = 0;
const failures = [];

function check(name, condition) {
  if (condition) {
    passed += 1;
    console.log('  PASS', name);
  } else {
    failures.push(name);
    console.log('  FAIL', name);
  }
}

console.log('\nExact retailer order commands');
{
  const confirmed = await classify('CONFIRM ORDER');
  const cancelled = await classify('cancel order.');
  const ordinary = await classify('confirm order for 10 pieces');
  check('exact confirmation is deterministic', confirmed.intent === 'confirm_order' && confirmed.confidence === 1);
  check('exact cancellation is deterministic', cancelled.intent === 'cancel_order' && cancelled.confidence === 1);
  check('an ordinary sentence is not mistaken for confirmation', ordinary.intent !== 'confirm_order');
}

console.log('\nPayment-reminder Meta template contract');
{
  check('approved four-field utility template accepted', isPaymentReminderTemplateCompatible({
    status: 'APPROVED',
    category: 'UTILITY',
    body: 'Hello {{1}}, reminder from {{2}}: INR {{3}} as of {{4}}.',
  }));
  check('wrong template shape rejected', !isPaymentReminderTemplateCompatible({
    status: 'APPROVED',
    category: 'UTILITY',
    body: 'Order {{1}} is {{2}}.',
  }));
  check('marketing template rejected', !isPaymentReminderTemplateCompatible({
    status: 'APPROVED',
    category: 'MARKETING',
    body: 'Hello {{1}}, reminder from {{2}}: INR {{3}} as of {{4}}.',
  }));
  check('unapproved template rejected', !isPaymentReminderTemplateCompatible({
    status: 'PENDING',
    category: 'UTILITY',
    body: 'Hello {{1}}, reminder from {{2}}: INR {{3}} as of {{4}}.',
  }));
}

console.log('\nLedger statement period opening');
{
  const warehouse = {
    name: 'Test Firm',
    ledgerByName: new Map([['test party', { opening: 100 }]]),
    items: [], 
    ledgerEntries: [
      { ledger: 'Test Party', postsToLedger: true, date: '20260401', amount: 50, voucherId: 1, narration: 'Before period' },
      { ledger: 'Test Party', postsToLedger: true, date: '20260501', amount: -20, voucherId: 2, narration: 'In period' },
      { ledger: 'Test Party', postsToLedger: false, date: '20260415', amount: 999, voucherId: 3, narration: 'Excluded' },
    ],
    voucherById: new Map([
      [1, { no: 'S-1', type: 'Sales' }],
      [2, { no: 'R-1', type: 'Receipt' }],
      [3, { no: 'X-1', type: 'Other' }],
    ]),
  };
  const statement = ledgerStatement([warehouse], {
    ledger: 'Test Party',
    range: { from: '20260501', to: '20260531' },
  });
  check('pre-period posted movement rolls into opening', statement.opening === 150);
  check('in-period movement changes closing', statement.closing === 130);
  check('only in-period posted movement is listed', statement.lines.length === 1 && statement.lines[0].voucherNo === 'R-1');
}

console.log(`\nwhatsappCommerce: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const failure of failures) console.log('  FAILED:', failure);
  process.exit(1);
}
