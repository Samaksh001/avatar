# Helping with Avatar

Bug reports, translations, ideas and fixes are welcome.

## Start

Needs Node.js 22.

```
npm install
npm run build
npm run demo
```

The demo uses made-up books and cannot reach Tally, WhatsApp or the internet.

## Before you send a change

1. Keep it small: one problem, one pull request.
2. Run `npx tsc --noEmit` and the tests for the files you touched: `node scripts/run-write-tests.mjs <test file>`. It works on a copy of the made-up books, so run `npm run demo:data` once first. `npm test` runs all of them and makes its own books.
3. For anything on screen, add a picture at phone size and computer size.
4. Never include real company names, phone numbers, GSTINs, books or keys, in code, tests or pictures.
5. Use short, plain words on screen. The people using it run shops.

Anything that writes into Tally needs a test showing it writes once, and only after approval.

Changes are accepted under the project's licence, AGPL-3.0.
