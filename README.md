# Avatar

**Your Tally knows your business. Avatar puts it in your whole team's hands.**

Avatar is a free, open-source business app for Indian wholesalers and distributors who keep their books in Tally. Orders, dispatch, dues, stock, service, replacements, a retailer app and electrician loyalty, all working from your own Tally books.

I first built it for my own electrical goods distribution business, where it runs on our real Tally books. Some screens still show that trade. **[Read how it began and how my business uses it](docs/STORY.md).** This is the clean public version: every company, shop, phone number and rupee you see here is made up.

**[See every feature, big and small](docs/FEATURES.md)** (about 550 of them)

![The dashboard](docs/pictures/dashboard.png)

| Salesman | Shop | Electrician |
|---|---|---|
| ![The salesman's phone app](docs/pictures/salesman.png) | ![The shop's phone app](docs/pictures/retailer.png) | ![The electrician's loyalty app](docs/pictures/electrician.png) |

![Orders, from approval to dispatch](docs/pictures/orders.png)

## Three parts that work together

| Part | Who uses it | What it does |
|---|---|---|
| **The main app** | Owner, office, accounts, dispatch | Opens in a browser. Run it on your office computer or on your own cloud server |
| **[Avatar Sync](sync/README.md)** | The computer with Tally | Keeps a live copy of your Tally books, and puts approved orders back |
| **The mobile apps** | Salesmen, dispatch, service and replacement teams, shops, electricians | Open in the phone's browser and go on the home screen. Each person sees only their own work |

Your books stay on your own computer or server. Avatar has no cloud of its own and no account to make.

## Special mention: Avatar Sync

Tally keeps the books, but asking it for too much freezes it for everyone who is working in it. Avatar Sync is the part that solves this, and it is useful **even without the rest of Avatar**.

- **Goes easy on Tally.** One question at a time, smaller ones in office hours, and a rest when Tally answers slowly. It never closes or restarts Tally.
- **Keeps up.** It checks Tally's change numbers first and skips companies where nothing changed.
- **Checks the copy.** A full new copy is built beside the old one and checked before it takes over.
- **A normal database.** Each company is one SQLite file on your computer, so Excel, Power BI or your own program can read it.
- **Careful with writing.** Sending orders to Tally is off at first. Avatar sends an order only after someone approves it, and a repeat of the same order is refused.

[Read more about Avatar Sync](sync/README.md)

## AI on your own computer

The order reader and the WhatsApp bot can use a free AI model that runs on your own computer through [Ollama](https://ollama.com). Avatar uses `qwen2.5:14b-instruct` unless you choose another one. The model is not in the setup file, because it is a 9 GB download:

```
ollama pull qwen2.5:14b-instruct
```

On a smaller computer use `qwen2.5:7b-instruct` and choose it under AI settings. Without a model, Avatar still reads orders with its own rules. You can also enter a key for an online AI service.

## What's inside

This is the short version. [The full list is here](docs/FEATURES.md).

**Owner's view**
- Dashboard, sales reports, month by month, firm by firm, compare brands, salesmen and shops
- Several companies together or one at a time
- Priorities, top reports, sales targets

**Orders and pricing**
- Order Workspace: take, check, approve and send orders to Tally
- Price book with price levels, schemes, credit limit checks

**Dispatch and transport**
- What to pack, what is short, part dispatch, transporter details
- Transport expenses on purchase and sales

**Money and accounts**
- Dues, payment promises, reminders, credit control
- Receipts, payments, day book, any ledger, trial balance, profit and loss, cash and bank, GST summaries
- Expense ratio, service and replacement cost, account confirmation

**Stock and buying**
- Stock report, items that stopped selling, item movement, buying plan with safety stock

**Sales and field team**
- Phone app for salesmen, attendance, shop visits, tasks, targets
- Retailer 360: everything about one shop on one page
- Shops to visit, electrician meets from plan to follow-up calls

**Customers and retailer app**
- Shops see their own orders, bills and dues, place orders and raise complaints

**Service and replacements**
- Service centres, spares, complaints, replacement pickup, replacement ratio

**Electricians and loyalty**
- One QR code for each piece: genuine check and warranty for the customer, points for shops and electricians
- Label printing, approvals, KYC, gifts, cash-outs, fake-code checks

**WhatsApp and AI (optional)**
- Each company connects its own WhatsApp and AI keys inside the app

**Control**
- Roles and page rights, audit log, backups, data quality checks, system health

## Try it with made-up books

Needs [Node.js 22](https://nodejs.org).

```
npm install
npm run build
npm run demo
```

Open http://localhost:5290 and sign in as `admin` / `admin123`. Other logins:

| Who | Address | Login | Password |
|---|---|---|---|
| Salesman, accounts, dispatch | http://localhost:5290 | `ravi`, `accounts`, `dispatch` | `demo12345` |
| A shop | http://localhost:5290/r | `shop` | `Front-counter-27` |
| A service centre | http://localhost:5290/s | `centre` | `Repair-desk-45` |

The electrician app opens from **Control > Loyalty**. The demo cannot reach Tally, WhatsApp or the internet.

## Use it with your own Tally

Follow [INSTALL.md](INSTALL.md). There is a [Windows setup file to download](https://github.com/Samaksh001/avatar/releases/latest), so you do not need Node.js for this.

## Make it your own

**Control > Company settings**: app name, logo, colour, firm names, own brand, Tally voucher names, credit days, service rules, menu words and role names.

Some customisations come from the business it was first made for. [They are listed here](docs/STORY.md#customisations-you-may-notice).

## What has been tested, and what has not

**In the business it was made for:** the original app reads our real Tally books through the day, has put approved orders into Tally and answers on WhatsApp. [The story page](docs/STORY.md) says how each part is used, what comes next, and the results we measured.

**In this public version:** private details and keys were taken out, logins were tightened and a new setup file was made, so it was tested again. This table covers only this version.

This is a first public release. Tell us what breaks.

| Part | Tested |
|---|---|
| Reading from a real TallyPrime | Yes, on a test company holding real books: over 8,000 bills, and thousands of ledgers and stock items. The number of bills of every type matched Tally, and so did the balance of every shop and supplier. The first copy took 25 minutes, the next one a minute |
| Writing an approved order into Tally | In this version, against a pretend Tally only: nothing before approval, exactly once after it. Try it on a copy of your company first |
| The app and loyalty | 248 app test files (`npm test`) and 31 loyalty test files, and the pages opened in a real browser with made-up books |
| Windows setup file | Install, update, undo of a bad update, and removal on one Windows 10 PC. It is not signed, so Windows shows a warning |
| AI on your own computer | One short try with Ollama: it read a made-up order line in mixed Hindi and English correctly |
| WhatsApp, online AI, SMS, online payments and cash-outs | Not yet tried in this version with real accounts |
| Real phones | Not yet tried in this version. The phone pages were checked in a computer browser |

**Before you connect Tally:** take a backup of your company. Sending orders into Tally is off until you switch it on.

## The parts

| Folder | What it is |
|---|---|
| `src`, `server` | the app and its server |
| `sync` | Avatar Sync, the Windows program that reads Tally |
| `loyalty` | the electrician and shop loyalty app |
| `installer` | makes the Windows setup file |
| `demo` | the made-up books |

Built with React, TypeScript, Node.js, Express and SQLite.

## Help and licence

What comes next: [the roadmap](docs/ROADMAP.md). Ideas and fixes are welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Security problems: [SECURITY.md](SECURITY.md).

[AGPL-3.0](LICENSE): free to use, change and share. If you offer a changed version to others over a network, share your changes too.

Avatar is an independent project. It is not made or approved by Tally Solutions, Meta or Anthropic. Tally and TallyPrime are trademarks of their owner.
