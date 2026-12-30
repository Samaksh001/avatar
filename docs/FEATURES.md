# Everything Avatar does

A list of what is in the code today, big and small. It comes in three parts: the main app, Avatar Sync and the mobile apps.

**Good to know first**

- Off until you switch them on: sending orders to Tally, the service and replacement phone apps, online payments and one-press payouts.
- WhatsApp needs your own Meta keys, online payments your own Razorpay keys, and online AI your own service keys. AI on your own computer needs [Ollama](https://ollama.com).
- SMS codes and messages need an SMS service or a phone with a gateway app.
- Phone camera, location and links for shops need a public https address.
- Being on this list does not mean it was tried with real accounts. See [what has been tested, and what has not](../README.md#what-has-been-tested-and-what-has-not).

**Find it quickly**

- [**The main app**](#the-main-app): [Getting around](#getting-around) · [First set-up](#first-set-up) · [Home and daily work](#home-and-daily-work) · [Orders](#orders) · [Dispatch](#dispatch) · [Shops and customers](#shops-and-customers) · [Shops to visit and maps](#shops-to-visit-and-maps) · [Salesmen, targets and tasks](#salesmen-targets-and-tasks) · [Schemes and advertising](#schemes-and-advertising) · [Price Book](#price-book) · [Pricing workbook (Older pages)](#pricing-workbook-older-pages) · [Buying and stock](#buying-and-stock) · [Accounts from Tally](#accounts-from-tally) · [Tables, exports and comparing](#tables-exports-and-comparing) · [Credit and collections](#credit-and-collections) · [Online payments](#online-payments) · [Expenses and transport](#expenses-and-transport) · [Staff attendance and pay](#staff-attendance-and-pay) · [Service and complaints](#service-and-complaints) · [Spares](#spares) · [Replacements](#replacements) · [Electrician Meet](#electrician-meet) · [WhatsApp](#whatsapp) · [Shop app control](#shop-app-control) · [Team chat and alerts](#team-chat-and-alerts) · [AI help](#ai-help) · [People and access](#people-and-access) · [Make it yours](#make-it-yours) · [Security](#security) · [Backups, sync and health](#backups-sync-and-health)
- [**Avatar Sync**](#avatar-sync): [Setting up](#setting-up) · [Staying up to date](#staying-up-to-date) · [Going easy on Tally](#going-easy-on-tally) · [What is copied](#what-is-copied) · [Stock per godown](#stock-per-godown) · [Approved orders to Tally](#approved-orders-to-tally) · [Advanced tools](#advanced-tools) · [Running by itself](#running-by-itself) · [Local connection for Avatar and other programs](#local-connection-for-avatar-and-other-programs)
- [**The mobile apps**](#the-mobile-apps): [Phone app for salesmen, dispatch, accounts and owner](#phone-app-for-salesmen-dispatch-accounts-and-owner) · [Service centre app](#service-centre-app) · [Replacement pickup app](#replacement-pickup-app) · [Shop app](#shop-app) · [Loyalty app for electricians and shops](#loyalty-app-for-electricians-and-shops) · [Loyalty admin](#loyalty-admin)
- [**WhatsApp, AI and the setup file**](#whatsapp-ai-and-the-setup-file): [WhatsApp bot](#whatsapp-bot) · [AI and order reading](#ai-and-order-reading) · [Windows setup file](#windows-setup-file)

## The main app

Opens in a browser on the office computer. Owner, office, accounts, dispatch and admin use it.

### Getting around
- **Sidebar**: every page grouped by job; groups fold, and you can pin the pages you use most.
- **Command search (Ctrl K)**: finds pages, shops, products, salesmen and orders, and starts common jobs; understands some Hindi words and suggests "did you mean".
- **Ask from search**: a question that matches nothing can be passed to Avatar AI, if your login may use it.
- **All apps**: one page listing every screen you may open, with a filter box.
- **Workspace pages**: a landing page for each group of screens.
- **Related tabs**: pages on the same subject are linked by tabs at the top.
- **Role home pages**: owner, accounts, salesman and dispatch logins each open on their own first page.
- **Company picker**: choose one company or all companies combined.
- **Old books and test copies**: closed books and test companies sit in their own groups, and a banner shows when you are looking at old books.
- **Date presets**: today, week, month, quarter, financial year, all, or your own dates, with a warning if they are the wrong way round.
- **Sync age badge**: shows how old the Tally data is and turns red after one hour.
- **Data check chip**: shows whether the last check of the synced data passed.
- **Offline chip**: tells you when the browser has lost its connection.
- **Simple and Advanced view**: hide or show the extra controls.
- **Dark and light theme**: choose either.
- **Filters in the address**: the company, dates and filters stay in the web address, so a view can be bookmarked or shared with a colleague.
- **Narrow screens**: the layout changes to fit a small window.
- **Clear refusals**: a page that is switched off, or not open to your role, says so.
- **Update banner**: tells you when a newer version of the app is ready to load.

### First set-up
- **Setup wizard**: six steps for the admin: test the Tally connection, choose the data folder, start the sync program, set a web address, bring in the data, and finish.
- **Folder check**: checks the data folder and the free space before using it.
- **Keeps your place**: typed answers survive a page refresh, and steps can be skipped.
- **Sample books**: look around with made-up data, then press "Leave sample" to use your own.
- **First password change**: the printed first password must be changed at first login.

### Home and daily work
- **Dashboard**: sales, collections, outstanding, overdue and own-brand share for the dates chosen.
- **Ageing blocks**: click an age group to see the shops in it.
- **Billed against collected**: a chart of money billed and money received.
- **Brand split**: sales by brand.
- **Work waiting**: counts of orders to approve, orders on hold, orders waiting for Tally and goods to dispatch.
- **Team today**: visits made and the share that brought an order.
- **Recent activity**: the latest events across the app.
- **Needs you today**: named jobs such as overdue shops, late or broken promises, held orders, stock running out, orders to pack and delivery problems.
- **Act from the list**: call, open WhatsApp with a ready message (you press send), record a promise, give a task, or open the record.
- **Priorities page**: the same list on a full page.

### Orders
- **Order Workspace**: one screen for all orders, split into stages, with search, keyboard use and full screen.
- **New order from the catalogue**: pick a shop, items and quantities.
- **New order from pasted text**: paste a message and the app reads the shop and items, even for several shops at once; lines it cannot match are listed.
- **Teach a word**: tell the app which item a shop's word means, and it remembers.
- **Approve all or part**: approve the full order or only some quantities.
- **Hold and release**: keep an order waiting with a reason.
- **Reject or cancel**: with a reason and a message for the shop.
- **Undo**: take back a recent decision.
- **Edit and swap items**: change quantity, rate or product; the swap can be remembered.
- **Fill rates**: put in rates for lines that have none.
- **Notes and history**: every change on an order is kept with name and time.
- **Duplicate warning**: warns when a similar order already exists.
- **Credit check**: shows the shop's dues and limit before you approve.
- **Stock and promised stock**: shows stock by godown and company, and how much is already promised.
- **Override with reason**: an allowed person can pass a warning by writing why.
- **Orders into Tally**: an approved order goes in as an optional Sales Order; nothing goes before approval. This is off at first.
- **Checks before Tally**: company, date, godown, unit and rate are checked first.
- **No double entry**: each order carries its own ID so a retry does not create a second one.
- **Attempt log and retry**: see why an order did not go in, and try again.
- **WhatsApp orders tab**: orders read from WhatsApp messages wait for a person. Needs WhatsApp set up.
- **Tally Orders page**: sales orders that are already in Tally.
- **Order link for shops**: a private link where a shop can see its order. Needs a public web address.

### Dispatch
- **Bills Today**: bills to send, not sent, sent today, and orders waiting, for any dates.
- **Mark sent or delivered**: with undo.
- **Bills Flow**: follows a bill from being made to being delivered.
- **Orders to dispatch**: search, filter by status, and sort.
- **Bulk marking**: mark many orders packed, or put them on one vehicle.
- **Dispatch window**: record part dispatch, transporter, station, packages, freight, who pays, vehicle, LR number, driver and expected date.
- **Rate card help**: suggests freight from your transport rate card.
- **Packing slip**: print one for an order.
- **Payment hold**: stops dispatch for a held shop unless an allowed person gives a reason.
- **Two people at once**: the app stops one person's save from wiping out another's.
- **Transport report**: a printable list of LRs with days of delay.
- **Shortages**: list of short items; mark billed, part billed or not needed, assign it, add a reason and follow-up date.
- **Stock now on shortages**: shows when a short item is back.
- **Lost revenue**: sales lost to shortage by product, salesman, shop and reason.
- **Pending confirmation**: hold or release optional bills, with the items shown.
- **Dispatcher performance**: work done by each dispatcher.

### Shops and customers
- **Retailer 360**: a work page for each shop with dues, history, holds, promises, reminders and a message to its salesman.
- **Shop page tabs**: sales, products, outstanding, orders, schemes, complaints, visits, risk, prestige, statement, timeline and notes.
- **Risk and opportunity scores**: explained in words, can be overridden, with old versions kept.
- **Shop directory**: search all shops and change credit limits in bulk.
- **Celebrations**: birthdays and similar dates saved for shops.
- **Account statement**: make a fixed statement, save it as PDF, and send it for confirmation.
- **Statement check**: the app can tell if a saved statement has been changed.
- **Account confirmation link**: the shop opens a link, confirms its phone with a code, then agrees or disputes, and can attach proof. Needs a public address and WhatsApp for the code.
- **Inactive customers**: shops that stopped buying, and what they used to buy.
- **Retailer prestige**: shop tiers from a score, with your own rules, preview, benefits, and overrides that expire.

### Shops to visit and maps
- **Shops to visit**: who to visit, what to offer, and how much money is at stake.
- **Reasons to visit**: missing ranges, items that sell together, items to replace with your own brand, or a brand to push.
- **Act on it**: call, WhatsApp, give a task, or export to Excel.
- **Maps of India**: sales shaded by district and town, with full screen.
- **Territory and depth**: which towns are covered, and how many products each shop buys.
- **Product distribution**: where each product sells and where it does not.
- **Opportunity list**: with how each figure was worked out.
- **Where you can grow**: towns with room to sell more, and towns near them.
- **Address checks**: shops whose town or address is unclear, with town name fixes.

### Salesmen, targets and tasks
- **Sales targets**: for total sales, own brand, one brand or collection; per salesman, senior or city.
- **Set targets fast**: set for everyone at once, or load a month-wise Excel sheet and download it.
- **Pace marker**: shows whether a target is on course for the date.
- **Target details**: open a target to see its orders, bills, cities and shops.
- **Tasks**: give a task by type, brand, product or shop, with repeats and points.
- **Tasks that tick themselves**: some tasks complete when the sale shows in Tally.
- **Accept or send back**: finished work can be checked before points are given.
- **Points record**: each salesman's points, with undo.
- **Smart goals (Task Machine)**: goals such as new buyers, wider spread, quantity, value, new shops or winning back old shops.
- **Leaderboard and gift store**: compare salesmen and let them use points for gifts.
- **Attendance and visits**: check-in and check-out, day by day and by month.
- **Visit check**: visits show distance from the shop on a map; flagged ones can be passed, refused, or used to correct the shop's place.
- **No-order reasons**: why a visit brought no order.
- **Salesman distribution**: range and coverage by salesman.

### Schemes and advertising
- **Schemes**: by product, group or brand, with quantity targets, incentive or ratio, and a choice of who sees them.
- **Scheme progress**: shops ranked by how close they are, and a list of shops not buying yet.
- **Two checks**: accountant and salesman both confirm before a scheme is passed.
- **Notice board**: post notices with files and see who has read them.
- **Distribution scheme**: growth bonus for top shops, with a salesman budget, own terms per shop, rules, and Excel in and out.
- **Advertising requests**: ask, approve or reject, issue and complete, with cost, a message for the shop and reports.

### Price Book
- **Sheet like Excel**: type, move with arrows, copy and paste with Excel, fill down, undo, and see count, sum and average.
- **Start your way**: from your Tally items or from your own Excel workbook.
- **Import with preview**: tick sheets, choose update or replace, see big price moves first, and undo later.
- **Price lists by rule**: build a list from cost or from another list, with rounding; prices typed by hand are kept.
- **List for orders**: choose which price list new orders use.
- **Bulk change**: raise, lower or set many prices by percent or rupees.
- **Own columns**: add text or number columns.
- **Helpful filters**: needs a look, below cost, not in Tally, typed by hand.
- **Download**: the whole book, or a price list without costs.
- **Margins**: by sheet, range, product, salesman, shop or month, using supplier bill rates, freight and company credit notes.
- **Raise the margin**: set a target percent, see the price needed, and give it as a task.
- **Purchase check**: compares supplier bill rates with your book and shows more, less, same or missing.
- **Tally links**: match book items to Tally items, set pack sizes, and see items sold but not in the book.
- **Duplicate check**: finds products entered twice.
- **History**: every change can be seen and undone.

### Pricing workbook (Older pages)
- **Price list import**: by category, with column matching and item matching to Tally.
- **Cost methods**: latest, average, highest or locked cost, plus freight, packing and buffer.
- **Price simulator**: try a price and see the margin.
- **Review and locks**: approve or refuse changes and lock prices.
- **Competitor prices**: keep them next to your own.

### Buying and stock
- **Buy now**: what to order from each supplier, or take from another of your companies.
- **Minimum stock**: worked out from sales speed and delivery days, or typed by you.
- **Make an order**: saved in the app, with text to copy to the supplier. It is not written to Tally.
- **Orders tick themselves**: marked part or fully received when the purchase bill shows in Tally.
- **Supplier facts**: real delivery days, gaps between bills, past rates, and a preferred supplier.
- **Low stock alerts**: in the bell when an item falls below its minimum.
- **"We don't keep this"**: take an item off the buying list.
- **Stock report**: opening, in, out and closing, by godown.
- **Item movement, stock groups and categories**: the same stock seen in other ways.
- **Inactive items**: stock that has stopped selling.
- **Product Intelligence**: weekly advice to push, reorder, hold, clear or stop, with a list for hand checking.
- **Product status**: mark items as complaint, cost issue, keep in range or new launch, one by one or in bulk.
- **Own brand sorting**: rules to split own brand from bought-in goods, with preview.
- **Product plan**: order now, sell more, money stuck, do not push, and shops to deepen.
- **Market Intelligence**: gaps, chances, risks and shops gone quiet, by market and category.

### Accounts from Tally
- **Sales, purchase, receipt and payment reports**: group by shop, item, brand, salesman, month and more.
- **Gross, returns and net**: shown apart; purchase can be with or without GST.
- **Day Book and voucher register**: every voucher, opening down to items, HSN, GST and ledger entries.
- **Ledger statement**: any ledger for any dates.
- **Trial Balance**: checks that debit equals credit and lists vouchers that do not match.
- **Profit and Loss**: uses Tally's stock values.
- **GST summary**: by rate, month and HSN, with checks on GSTIN and state. For reading only; it does not file returns.
- **Cash and Bank**: balances and entries.
- **Receivable and payable**: aged 0–30, 31–60, 61–90 and over 90 days.
- **Month-wise, company-wise and ledger group reports**: Company-wise shows when you have two or more companies.
- **Tax invoice PDF**: with your letterhead for each business.
- **Own-company bills**: bills between your own companies are left out or noted, so sales are not counted twice.
- **Reconciliation**: checks a shop's figures and vouchers.

### Tables, exports and comparing
- **Every main table**: sort, search, page, tighten rows, tick rows for a total, and print.
- **Export**: CSV and Excel. Text that could run as a formula is made safe in CSV files.
- **Filter builder**: add several conditions, shown as chips.
- **Compare columns**: put two periods side by side by amount or quantity, as change or share.
- **Compare tray**: collect views and download them as one Excel file with a sheet for each.
- **Top reports**: top shops, items and more.
- **Advanced analytics**: trend, compare, growth, range depth, collection and forecast, by any grouping.

### Credit and collections
- **Credit control**: who owes, who is over limit, and what is over 90 days.
- **Edit limits**: change a limit in place, with reason, undo, and a way back to the formula.
- **Holds**: stop a shop's orders and release them later.
- **Promises to pay**: record, approve or cancel; matched with receipts from Tally.
- **Promise reliability**: how often each shop pays when it says it will.
- **Rules**: overdue days, limits and who must approve.
- **Limit formula**: works out limits from usual buying; see old and new before you apply.
- **Bulk limits by file**: CSV or Excel in and out, with checks and roll back.
- **Limits on a past date**: see what a limit was on any earlier day.
- **Payment reminders**: a call list, biggest first; call, open WhatsApp, note a promise or pass to a salesman.
- **Reminder plans**: scheduled call lists, campaigns, results, and shops not to call. A person makes the calls; the app calls nobody.
- **Payment inbox**: collections reported by salesmen, to accept, mark as entered, or dispute.

### Online payments
- **Razorpay**: take shop payments with your own keys. Off at first.
- **Test and live modes**: in test mode only the logins you tick can use it.
- **Payment list**: status, fees and the shop.
- **To enter in Tally**: a list of paid amounts for the accountant to enter and mark, with undo. The app does not enter them in Tally.
- **No webhook needed**: without one, the app checks for payments every minute.

### Expenses and transport
- **Expense ratio**: expenses as a percent of sales, with target and limit bands.
- **Expense heads**: move Tally ledgers under heads, or tie them to a salesman.
- **Cost of each salesman**: compared with sales and margin, also by team.
- **What if**: try a pay raise, or a forecast up to 31 March.
- **Service and replacement cost**: cost of faults as a percent of sales, by product, shop, town and salesman, and what suppliers gave back.
- **Transport expenses**: freight on purchase and sales bills, paid or pending, and who pays.
- **Rate card**: paste from Excel, with special party rates; shows what freight should have cost.
- **Freight reports**: by month, transporter, station and party, with Excel.

### Staff attendance and pay
- **Daily attendance**: present, tour, half day, leave, absent or off, with late marks and holidays.
- **Month to salary**: days worked turned into pay, daily allowance and travel cost.
- **Tours**: filled from visits, with a fare list and hotel cost.
- **Private pay**: hidden from office logins unless allowed.
- **Excel**: download the month.

### Service and complaints
- **Complaints**: register, warn on a repeated phone number, assess, send a technician and close.
- **Happy code**: a code the customer gives when the work is done.
- **Photos and PDFs**: photos on a complaint, an acknowledgement and a job sheet.
- **Late list**: complaints past your time limit.
- **Clean-up**: admin can remove wrong complaints and put them back.
- **Service centres**: areas, products, visit plan, spares, and a ledger with reversals.
- **Technicians and visits**: who goes where, and visit fees.
- **Service catalogue**: warranty months and the spares that fit each product.
- **Service logins**: make logins for centres and technicians.
- **Product health**: complaints and replacements per 100 sold, with cost.
- **Complaint sheet**: upload an Excel file, or link a shared Google sheet that is read every 30 minutes.

### Spares
- **Spare requests**: ask, approve, send and receive.
- **Spare stock**: in the godown and at each centre; fresh, used and faulty.
- **Stock work**: count, transfer, reserve, and a 14-day shortage forecast.
- **Spares plan**: what each centre needs, what to send or buy, and what is slow.
- **Sudden use**: shows spares whose use has jumped.

### Replacements
- **Replacement cases**: approve all or part, reserve stock, add proof, send, receive and close.
- **Parcels with a code**: track returned goods by parcel.
- **Simple register**: a plain list, with Excel in and out and reminders.
- **Recently deleted**: put back an entry removed by mistake.
- **Replacement ratio**: replacements per 100 sold, by month against last year, with a forecast.

### Electrician Meet
- **Plan meets**: by city and date, and mark them held.
- **Register**: electricians and their sites; works offline and sends later.
- **Site visits and calls**: a calling list with follow-up dates.
- **Groups taken and commission**: worked out by product group, with Excel.
- **Cost of a meet**: per electrician and per site.

### WhatsApp
- **WhatsApp Connect**: type your own Meta keys, check them, or remove them; saved secrets are never shown again.
- **Inbox**: chats sorted into folders, with the 24-hour reply time shown.
- **Take over or hand back**: a person can stop the bot on a chat and give it back.
- **Work from a chat**: make an order, complaint or replacement, or send a statement PDF or reminder.
- **Unknown numbers**: link them to a shop or block them.
- **Bot settings**: business hours, automatic replies, keywords, and an answer when staff are silent.
- **Test Bot**: try the bot without sending anything.
- **Templates and send log**: read your approved templates and see what was sent.
- **Send to many shops**: the owner picks shops, sees the exact message and cost for each, and sends or schedules. Needs approved templates.
- **SMS from your own SIM**: through a gateway app on a phone; needs setup and is sent only when you press.
- **Opt-outs**: shops that do not want messages are left out.

### Shop app control
- **Shop logins**: make, reset or switch off.
- **Messages to shops**: choose who gets them, with ready texts.
- **What shops look for**: items wanted and searches that found nothing.
- **Better price elsewhere**: shop reports of competitor prices, with an answer and a matched rate until a date.
- **What shops see**: choose products, featured ranges, pictures and dates, or switch the app off.
- **Use of the app**: never opened, gone quiet, or used today.

### Team chat and alerts
- **Chat**: one-to-one and group chat with photos, and replies to shops.
- **Notifications**: over 20 kinds, grouped, with unread and important filters; open the record from the alert.
- **Mute**: switch off the kinds you do not want.

### AI help
- **Avatar AI**: ask in plain words; answers use your real figures and only what your login may see.
- **Asks before acting**: it can prepare a task or notification, which waits for you to confirm.
- **Your own keys**: works with nine online services, including Groq, Gemini, OpenRouter and Mistral; set the order, test or remove them. Needs keys.
- **Public data only**: a service can be marked so it never gets your ledgers.
- **AI Command Centre**: questions in English or Hinglish, follow-ups, the rows behind each answer, and saved answers.
- **Report builder**: describe a report, edit the plan, preview it and download Excel.
- **Local AI**: can use Ollama on your own computer. Needs Ollama installed.
- **AI training**: teach product names and order rules.
- **Question log and model test**: see past questions and compare models.
- **Order message test**: see how a message would be read as an order.
- **Daily limits**: cap use per person or for all on AI, WhatsApp, exports and orders to Tally.

### People and access
- **Roles**: Admin, Accountant, Salesman, Senior Salesman, Dispatcher and Company Salesman.
- **Page access table**: choose which role opens which page.
- **Permission switches**: allow or stop single actions.
- **Company ticks**: a login sees only the companies ticked; none ticked means none seen.
- **Brand login**: a supplier's own salesman sees only that brand's sales, shops, bills and stock, and can send orders to the office.
- **Teams**: set who reports to whom.
- **Make logins from sales**: create salesman logins from names in your Tally sales.
- **Shops for each salesman**: from Tally groups or picked by hand.
- **Leaving staff**: switch off or delete a login, and pass open tasks to someone else.
- **Sign-in history**: who signed in and when.

### Make it yours
- **Name and look**: app name, small line, colour, logo and contact details.
- **Companies**: short names, order, and hide.
- **Own brand**: say which words or stock groups are your brand, or that you have none.
- **Voucher types**: say what each Tally voucher type means and see the effect on sales first.
- **Orders into Tally**: choose voucher type, ledger, godown and narration.
- **Business rules**: credit days, inactive days, complaint times, visit fees and map centre.
- **Menu words and role names**: use your own; switch pages on or off.
- **Copy settings**: save to a file and load on another set-up.
- **Payment details for shops**: UPI, bank details and office WhatsApp number.

### Security
- **Passwords**: stored scrambled with scrypt; you set the shortest length allowed.
- **Login limits**: too many wrong passwords stops more tries for a while.
- **Sessions**: you set how long a login lasts; changing a password or role ends old ones.
- **Company wall**: the server checks every request against the companies the login may see.
- **Request limits**: on AI, messages, exports, codes and changes.
- **Saved keys**: payment and service keys are locked with a key kept outside the data folder.
- **Upload check**: files are checked by their content, not just their name.
- **Browser protection headers**: stop other sites from putting the app inside their page.

### Backups, sync and health
- **Backups**: one press, or every night after 2 a.m., to a folder you choose.
- **Download and restore steps**: get the backup file and follow the written steps. Saved keys are left out.
- **Late backup warning**: tells you when backups have stopped.
- **Sync control**: full or new-only sync, stop, and automatic sync from every 5 minutes to every 24 hours.
- **Tally test**: check that Tally answers.
- **Data Quality**: counts, failed batches and history of each sync.
- **System health**: status of Tally, sync, AI, WhatsApp and backups on one page.
- **Sync queue**: entries made offline on phones; retry, drop or mark as checked.
- **Audit log**: who did what in every module, with search, CSV and Excel.

## Avatar Sync

The Windows program that keeps a live copy of your Tally books. It is useful without the rest of Avatar too. [How to use it](../sync/README.md).

### Setting up
- **Find Tally**: looks for Tally on this computer, port 9000, and lists the companies open in it. If nothing answers, it shows the steps to connect Tally.
- **Tally on another computer**: type its address and port.
- **Choose companies**: tick one or more. They are copied one after the other, with a percentage for each.
- **Add a company later**: press "Add a company". A company already copied can be ticked again to copy it afresh.
- **This year or all years**: copy from the start of the company's current financial year, or from the day its books begin.
- **No installer needed**: the built program is a folder you can copy to another Windows computer.

### Staying up to date
- **How often**: every 5, 10, 15 or 30 minutes, or every 1, 6 or 24 hours. It sets itself to 5 minutes after the first copy.
- **By hand**: turn automatic sync off and press "Sync now" for a company.
- **Checks for changes first**: asks Tally for its last-change numbers. If they are the same, it reads no vouchers.
- **Quick look for new entries**: with automatic sync on, checks those numbers every 15 seconds and syncs a changed company without waiting for the timer. In office hours, not within 30 minutes of that company's last sync.
- **Three sizes of check**: the last 7 days (3 in the working day), the last 45 days (hourly, or every 2 hours in the working day), and this whole financial year, normally in the evening or at night. From April to June the year check includes last year.
- **Back-dated and future entries**: the wider checks find back-dated entries. Every check looks 14 days ahead.
- **Closed companies**: a company that is not open in Tally is skipped, and syncs again once it is opened.

### Going easy on Tally
- **One request at a time**: requests wait in a queue, normally 1.5 seconds apart.
- **Office hours**: set your own (8:00 to 21:00 at first). In these hours automatic syncs ask for at most 20 vouchers at a time, two days at a time, with 2-second pauses.
- **Backs off when Tally is slow**: in office hours, one answer over 20 seconds or 4 incomplete answers ends the sync, and Tally is left alone for 10 minutes.
- **Waits after Tally starts**: 0 to 60 minutes, 5 at first, so people can log in. "Look again" or "Check Tally" goes on at once.
- **Waits if Tally closes**: if Tally closes within about 15 seconds of a request, it waits at least 15 minutes, then 30, then 60.
- **No blind repeats**: after a timeout it waits, up to 5 minutes, until Tally answers a tiny request before sending more.
- **Request size adjusts**: starts at 40 vouchers and goes up to 250 at most, sized by how large and slow Tally's last answers were.
- **Read-only guard**: blocks any read request that contains Tally import, create, alter or delete commands.

### What is copied
- **Accounts**: ledgers (address, GSTIN, contact, credit limit, price level), ledger groups, opening and closing balances, trial balance, receivables and payables.
- **Stock**: items (units, HSN, GST rate, aliases), stock groups, categories, units, godowns, batches and stock summary.
- **Price level names**: collected from the ledgers and items. No separate request is sent to Tally.
- **Vouchers**: every voucher in the chosen period, with its ledger lines, item lines, bill references and batches.
- **Orders**: sales orders and purchase orders with their items.
- **Other lists**: voucher types, cost categories, cost centres, currencies and budgets. A list your Tally edition does not have is skipped.
- **Edits**: a changed voucher replaces the old copy, even if it was changed while the sync was running.
- **Deletions**: a voucher no longer in Tally is removed from the copy. If Tally sends an empty list for a period that has vouchers, nothing is deleted.
- **One database per company**: a normal SQLite file that other programs can read.

### Stock per godown
- **Godown split**: quantity of each item in each godown. An item whose godowns do not add up to its total shows no split.
- **Long read outside office hours**: at most every 12 hours, and it stops an hour before the office opens. If interrupted, it goes on from where it stopped.
- **Daytime updates**: after the first full read, items that moved are read again in small batches. Totals are refreshed at most every 30 minutes.

### Approved orders to Tally
- **Off at first**: nothing is written to Tally until you tick "Send approved orders to Tally".
- **Optional sales orders**: every order goes in as an optional voucher.
- **Checked first**: company, party, items, voucher type, sales ledger, and quantity x rate against the amount.
- **No duplicates**: an order already recorded as sent is refused.
- **Between reads**: during a normal sync, an order goes in between two reads. A fresh full sync or date range sync has to finish first.
- **Dry run**: makes and checks the order without sending it.
- **Log**: every dry run and send is logged, with the request and Tally's reply kept as files.
- **Voucher type, number and sales ledger**: finds the company's own sales order type, the next number, and the sales ledger it uses most, unless you name them.

### Advanced tools
- **Quick sync**: reads only what changed.
- **Fresh full sync**: copies everything again into a separate file, checks it, then replaces the old copy.
- **Unfinished full copy is kept**: it can be continued later. A checked copy that could not replace the old one can be tried again without asking Tally, or discarded.
- **Date range sync**: reads only the dates you choose, and only the voucher types you name if you want.
- **Live progress and Stop**: Stop works between two requests. What was already saved is kept.
- **Totals**: saved row counts for each kind of data.
- **Data explorer**: search and page through the copied tables.
- **Sync report**: after each sync, a file with counts, failed parts and dates that have no vouchers.
- **Diagnostics**: sync batches, runs, errors, file locations and Tally address.
- **Export**: ledgers, stock items, vouchers, or all, as JSON files.
- **Clean-up**: delete debug files, exports, or one company's copied data.

### Running by itself
- **Background**: closing the window does not stop it. It can also start without a window.
- **Start with Windows**: a tick box.
- **Stuck syncs are ended**: an automatic sync with no progress for 15 minutes, or longer than 2 hours, is asked to stop, and ended 3 minutes later if it does not.
- **One copy per data folder**: a second copy is refused, so the books are not mixed up.
- **Recovers after a crash or power cut**: at the next start it closes interrupted syncs and restores the last good database.
- **Keeper mode**: started with `--keep-running` (for example from Windows Task Scheduler), it starts Sync if it is not running and replaces it if frozen. After File > Exit it leaves it off for an hour.
- **Debug files kept small**: last 12 runs per type, 7 days, 2 GB in all. The newest 2 always stay.

### Local connection for Avatar and other programs
- **Local API**: port 5175 (can be changed), for status, sync start and stop, totals, runs and orders.
- **This computer only**: listens on 127.0.0.1, refuses other host names and web pages from elsewhere, and takes commands only as JSON.
- **Try it without Tally**: a pretend Tally with made-up books is included.

## The mobile apps

They open in the phone's browser and go on the home screen. Each person sees only their own work.

### Phone app for salesmen, dispatch, accounts and owner

- **One web app, a menu per role**: salesman, senior salesman, dispatcher, accountant and owner each get their own home page and menu.
- **Home page**: shows what needs doing today, such as approvals, overdue promises, late tasks, held orders and disputes.
- **Owner home**: sales, collections, money to receive and to pay, orders to approve, bills not sent, margin.
- **Sales target**: progress, how far behind, and which shops to push.
- **Check in and out**: records time and GPS place. Checking in without a location needs a written reason, and the senior is told.
- **Shop visits**: start a visit from today's route or by searching, see the distance from the shop's saved spot, add a photo, end the visit.
- **Visit reasons**: asks why when the place does not match, the visit is long or no order was taken.
- **Visit history**: past visits by date, town, salesman, order taken and time spent.
- **Pick products order**: product search that accepts rough spelling, the shop's own rate, stock, and a note per line.
- **Typed order**: write the order in Hindi, English or a mix. The app shows each matched product to check before sending.
- **Speak an order**: a mic button uses the browser's own speech-to-text, where the browser has it, to fill in the order text.
- **Remember a word**: link a shop's short name for an item to the right product, so it matches next time.
- **Credit shown on the order**: credit limit and amount due show while ordering, and a payment promise can be added.
- **Saved cart**: each shop's unfinished cart is kept.
- **Order tracking**: status from review to Tally, packed, sent and delivered. Quantity or product can be changed until approval, or the order cancelled.
- **Approve orders**: approve, hold or reject with a reason, with a credit check and a duplicate warning.
- **Collections**: list of who to collect from, promises to pay, kept and broken promises, receipts from Tally.
- **Statements and bills**: share account statements, bills, orders and credit notes as PDF from the phone.
- **Payment link**: make an online payment link for a shop. Off at first; needs your own Razorpay keys.
- **Shop page**: sales, products, brands, dues, orders, dispatch, shortages, visits, notes and complaints of one shop, with call and WhatsApp buttons.
- **Shop filters**: find shops that owe money, never bought a brand, or have no bill in 45 days.
- **Area map**: shops by town on a map. Needs internet.
- **Dispatch**: bills to send, sent, or not sent with a reason. Records packing, vehicle, LR number, packages, freight and who pays.
- **Transporter rates**: a rate card per package for each transporter.
- **Part dispatch**: send part of an order, note the short items, add the transport receipt photo and expected date, report a problem.
- **Undo dispatch**: take back the last dispatch mark.
- **Purchase transport**: record transport, freight and arrival date for goods coming in.
- **Shortages**: short items by bill, product or shop. Mark them billed, back in stock, lost or not needed, and share a PDF.
- **Stock**: by brand, group and godown, with search, sort and share.
- **Price list**: rates with product photos. Take, replace or remove your own photo.
- **Buying and safety stock**: view what to buy now and which orders are waiting. Purchase orders are made on the PC.
- **Schemes and notice board**: read, acknowledge and share.
- **Display requests**: ask for shop boards and displays, and track them.
- **Competitor report**: note a rival's brand, price and scheme with a photo.
- **Review QR**: show a Google review code to a customer. The admin sets the link first.
- **Tasks**: give one-time, daily or weekly tasks. Some finish on their own from sales, visits or payments.
- **Points and gifts**: points for finished tasks, a leaderboard and a gift store.
- **Electrician meets**: record meets from the phone.
- **Team page**: a senior salesman sees each team member's work.
- **Chat**: talk with shops and the team. Team chats are started from the PC.
- **Notifications**: list inside the app with search, mute and undo.
- **Reports**: sales, collections, purchases, payments, returns, day book, cash and bank, and shops not buying. Open any line down to the bill.
- **Search everything**: one search for shops, products, bills and orders.
- **Ask the assistant**: ask about the business in English or Hindi. Anything it wants to change waits for Confirm. Needs AI set up.
- **Works offline**: earlier pages stay readable. Visits and orders are saved on the phone and sent later, without duplicates.
- **Sync status**: shows what is saved, waiting or failed, with retry and discard.
- **Home-screen install**: opens like an app from the phone's home screen. Camera, location and full install need an https address.
- **Dark mode**: light, dark or follow the phone.
- **Company switch**: change company if the login allows more than one.
- **PC pages on the phone**: open the full PC pages when needed.

### Service centre app

- **Switched on by the office**: off at first. Turn on "Phone apps" in Settings and give each person a role.
- **Register a complaint**: a customer's mobile number brings up earlier records. Add product, model, serial, bill number, purchase date and problem.
- **Warranty check**: works out from the purchase date whether the product is in warranty, or set it by hand.
- **Send to a centre**: service centres in the customer's city come first, with a fee for the job.
- **Centre's own jobs**: a centre can register its own complaint. The office agrees the fee.
- **Centre actions**: start a job, reject it with a reason, or finish it and record the spares used.
- **Happy Code**: the customer gives a 4-digit code after the repair, needed to finish the job. The office can close without it.
- **Customer SMS**: sends the complaint number and Happy Code, and shows if it was sent. Needs SMS set up in the loyalty app.
- **WhatsApp text**: prepares a message to send yourself.
- **Photos**: bill, warranty card and product photos. Offline photos are kept on the phone and sent later.
- **Replacement tags**: numbered tag with PDF. The office approves, refuses or corrects it.
- **Late jobs**: lists of complaints not sent, still at centres, ready to close, or over a set number of days.
- **Call and directions**: one tap to call the customer or open directions.
- **Centre account**: money earned per job, payments, adjustments, opening balance and a statement to share.
- **Centre logins**: the admin makes a login, switches it off or sets a new password.
- **Spare parts stock**: fresh and used parts at the office and at each centre, with minimum levels and history.
- **Move spares**: send with transport details, receive, request urgently, and return used parts for credit.
- **Stock count**: enter a count, with a reason for any difference.
- **Running-short forecast**: shows which centre will soon run out of which spare.
- **Warranty follow-up**: list of customers whose warranty is ending or has ended.
- **Reports**: service reports with a file that opens in Excel.
- **Works offline**: work is saved and sent later. Changes the server refuses are undone and shown.

### Replacement pickup app

- **Switched on by the office**: uses the same "Phone apps" switch and staff roles, off at first.
- **New pickup**: find the shop by name or nearest location, add items and quantities, several customers, and mark urgent.
- **Pickup code**: a 4-digit code to write on the bundle, with a slip to print or share.
- **Duplicate warning**: warns if the same pickup seems to be entered already.
- **Where the goods are**: with a person, at a shop, at home, at the office or with transport, with movement history.
- **Pieces from the loyalty app**: faulty pieces that shops list there show up to be ticked at pickup.
- **Receive at the office**: receive by code, in full or in part, with a note for missing items.
- **Follow-up notes**: notes with a date to check again.
- **Dashboard**: pending, delayed, picked up today, received, and with each staff member.
- **Reports**: delayed, by staff, by shop and by place, with Excel download.
- **Service centre visits**: collect used parts, leave fresh ones and charge the difference.
- **SMS from your phone**: opens the phone's SMS app with the message filled in.
- **Staff roles**: admin, office, pickup and view only, with password reset.
- **Offline**: shows the last saved list only. Saving needs internet.

### Shop app

- **Shop login**: the office gives each shop an ID and password. The shop sees only its own account.
- **Home**: amount due, credit used, last bill, order again, schemes, order progress and items still to come.
- **Products**: browse by category or search, with the shop's own rate.
- **Order**: cart, note and total with GST. The office reviews every order.
- **Order tracking**: confirmed, packed, sent with LR and vehicle number, delivered, part sent, or cancelled with a reason.
- **Items owed**: list of items ordered but not yet sent.
- **Bills**: paid and unpaid bills, with PDF to open or share.
- **Statement**: account statement for chosen dates, with PDF.
- **Payments and promises**: past payments, and a promise to pay by a date.
- **Confirm the balance**: agree with the balance or dispute it.
- **Pay by UPI or bank**: shows the company's UPI link, QR code and bank details, once entered in settings.
- **Pay online**: off at first; needs your own Razorpay keys. Test mode shows only to the admin and chosen test shops. The office enters the receipt in the books.
- **Complaints and warranty claims**: send with photos, fill in from a scanned unit code, follow the status and expected date.
- **Better elsewhere**: report a lower price or better product seen elsewhere, with bill photo or short video, and follow the reply.
- **Ask**: questions in Hindi, English or a mix about rates, dues, past bills and orders. It places an order only after Confirm. Many answers work without AI; free questions need AI set up.
- **Learn**: ready answers to common product questions. Electrical trade only.
- **Counter calculators**: number of lights, fan size, wire and MCB, and geyser litres. Electrical trade only.
- **Chat**: messages with the office and the salesman.
- **Ask for a board or display**: send a request and see its status.
- **Shop profile**: contact details and location, with consent.
- **Notices**: a bell with updates and schemes.
- **Open loyalty**: goes to the loyalty app already signed in. Needs loyalty running.
- **English and Hindi**: switch the language in the app.
- **Offline**: the last saved pages stay readable. Orders need internet.
- **Home-screen install**: has its own icon and name.

### Loyalty app for electricians and shops

- **Sign in by SMS code**: a 6-digit code to the mobile. Off until the admin sets up a way to send SMS; the demo shows the code on screen.
- **Join**: electricians, shops, stockists and channel partners sign up. The admin approves them.
- **Scan a code**: use the camera, pick a photo or type the code. A torch button is included.
- **Points on scan**: each product pays the points you set. Each unit pays one electrician only.
- **Genuine check**: any customer can scan a unit, without a login, to see if the code is real.
- **Warranty check**: shows the sale date and warranty left, by code, or by customer mobile for shops.
- **Report a fake**: send a report about a code that is not genuine.
- **How-to page**: a scanned product can show fitting steps, video, photos and a 3D view, where added.
- **Record a sale**: the shop scans units and adds the customer's mobile, which starts the warranty. Sales can be dated back up to 30 days.
- **Warranty SMS**: sends the customer the end date. Needs SMS set up.
- **Replacement**: swap a faulty unit for a new one. The old end date stays.
- **Replacements for pickup**: the shop lists faulty pieces it replaced, with or without a QR code, for the company to collect.
- **Shop warranty list**: active, expiring in 30 days, expired and claimed.
- **Shop staff**: add counter staff with an SMS code. Their sales count for the shop.
- **Receive stock**: stockists scan the stock they receive.
- **Wallet**: points earned, on hold, ready and paid, with history.
- **Cash out**: to UPI or bank, and shops can also take bill credit. The lowest amount is ₹100 at first.
- **KYC**: PAN, bank or UPI details, and Aadhaar photos with only the last 4 digits of the number kept. The rule that KYC is needed before cash-out is off at first.
- **Gift store**: swap points for gifts, with delivery address, status and courier tracking.
- **Badges and top 30**: a monthly leaderboard and badges.
- **Points list and calculator**: see what each product pays and add up a job.
- **Invite others**: share an invite code.
- **Where to buy**: distributors and shops by town or location. Showing joined shops is off at first.
- **Catalogue**: PDFs and videos added by the admin.
- **Help**: common questions, and tickets with a photo.
- **Notices and banners**: offers shown inside the app.
- **English and Hindi**: switch the language in the app.
- **Delete my data**: a member can ask for their data to be removed.

### Loyalty admin

- **Opens from Avatar**: go to Control > Loyalty. Loyalty can be left out when starting the server.
- **Overview**: scans, points owed, codes printed and scanned, and what needs a decision.
- **Approvals**: approve or reject new members and link each shop to its Tally name.
- **Members**: profile, ledger, scans, notes and activity. Block, unblock or change role.
- **Adjust points**: add or take away points by hand, with a reason. Above 5,000 points a second owner must approve.
- **Checks**: flags unknown codes, scans far apart, too many scans in a day, repeated mobile or PAN, and no location.
- **KYC review**: view, approve or reject documents.
- **Payouts by hand**: pay outside the app and enter the bank reference number.
- **One-press payouts**: off at first; needs your own RazorpayX account and keys. Has test mode, a daily limit and a ₹1 test payment.
- **TDS on rewards**: works out 10% tax above ₹20,000 a year for each member.
- **Gifts**: set up gifts, approve requests, add courier details.
- **Products**: taken from Tally through Avatar. Set points, guarantee and warranty by product or group.
- **Excel import and export**: change many products in one file, with a preview and error list first.
- **Make codes**: a unique code for each unit, in label jobs and batches.
- **Print labels**: PDF, Word, SVG or direct print, with sheet layouts, start position and printer alignment.
- **Dispatch scan**: scan boxes to a bill and shop, so you know where each code went.
- **Look up a code**: its product, batch, shop, scans, sale and warranty.
- **Boosts**: extra points for a time, town, member, group or product, with a budget.
- **Announcements**: to chosen roles, state or district. Shown in the app only.
- **Help desk**: answer tickets and assign them to staff.
- **Reports**: scans, sales, warranties, redemptions and a map of where products are fitted.
- **Tables**: filter, sort, choose columns, and export to Excel or CSV.
- **Rules**: change points holds, limits, warranty defaults and cash-out rules.
- **Audit log**: records what each admin changed.

## WhatsApp, AI and the setup file

### WhatsApp bot

- **Your own WhatsApp account**: needs a Meta WhatsApp Business API account, your own keys and an https address. Without saved keys nothing is sent.
- **Knows the shop by its number**: matches the sender to phone numbers in Tally. Account details go only to a linked number.
- **Unknown numbers**: staff link the number to a shop. If two shops share a number, it is never linked by itself.
- **Balance, bills and orders**: a shop can ask for its balance, latest bills, order status, dispatch and short items.
- **Statement PDF**: sends the account statement in the chat.
- **Order by text**: write items in one or more messages. The bot collects them into a draft for staff to check and approve.
- **Order page link**: a private page for one shop to pick items and quantities. Off at first; it is switched on in the server's settings file, not on a screen.
- **WhatsApp cart**: a cart sent from WhatsApp goes in the same way. It needs the order page switched on.
- **Complaints and warranty claims**: registers them, saves the product and bill photos, and sends back a PDF receipt.
- **Menus and buttons**: a tap menu for common requests, in place of typing.
- **English, Hindi and mixed**: understands common words in all three. Reworded replies follow the customer's language and need AI.
- **Figures checked**: an AI-worded reply is used only if its numbers match the facts from the books.
- **No prices or stock to shops**: these questions are passed to the salesman.
- **New customers**: answers product questions, takes dealer, project and electrician enquiries, and notes complaints.
- **Talk to a person**: hands the chat to staff and the bot goes quiet.
- **Staff inbox**: all chats in one place. Reply, assign, block, mark as done, or take over and hand back to the bot.
- **Folders**: sorts chats into leads, orders, payments, service, complaints, dispatch and more. A chat moved by hand stays there.
- **From chat to work**: turn a chat into an order, a service complaint or a replacement.
- **Payment reminder**: preview first, then send within WhatsApp's free 24-hour reply window.
- **24-hour window**: shows the time left. After that, use the shop app or your own phone.
- **If staff are silent**: the bot answers after 60 minutes, and the chat stays marked for a person.
- **Business hours**: set hours and an after-hours reply. Off at first.
- **Owner alerts**: SMS about new leads and chats waiting over an hour. Needs SMS set up in the loyalty app.
- **Templates**: bring approved message templates in from Meta.
- **Test the bot**: try a message and see the reply without sending anything.
- **Connection check**: watches the key, web address and Meta link, and warns the admin when messages stop coming in.
- **Send log**: every message sent, its delivery status and any error.

### AI and order reading

- **Reads typed orders**: finds shop, product, size, quantity and unit in messy text, including mixed Hindi and English. This works without AI.
- **Reads pasted WhatsApp chats**: splits a long chat into orders by shop.
- **How sure it is**: each line is marked high, medium, low or no match, and a person checks it.
- **Warns on doubt**: tells you when the size, colour or a word does not fit the product, or when a number could be a size or a quantity.
- **Learns your words**: teach it local names and short forms for products, and see or remove them later.
- **Order test page**: paste a message to see how each line was read and why.
- **AI for hard lines**: lines it is not sure of can go to an AI model to fix spelling. Needs AI set up.
- **AI on your own PC**: works with Ollama, installed separately, so questions can stay on your computer.
- **Online AI services**: or use your own keys for Groq, NVIDIA, Cerebras, SambaNova, GitHub Models, Cloudflare, Gemini, Mistral or OpenRouter. If one fails, the next is tried.
- **Private data rule**: Gemini, Mistral and OpenRouter are marked "public data only" and are not sent ledgers, phone numbers or orders.
- **Assistant**: ask about dues, sales, stock, shops and salesmen. It uses the same access rights as the person asking.
- **Confirm first**: tasks, notifications, orders and complaints it prepares wait for a person to press Confirm.
- **Usage page**: shows each question, which service answered, the tokens used and the time taken.
- **AI watch**: warns the admin when the AI stops answering.

### Windows setup file

- **One file**: installs Avatar for the current Windows user, with no admin password. It brings its own Node runtime.
- **Not signed yet**: Windows shows a warning the first time. A checksum file is made with it.
- **Made-up books or your own**: start with sample books, or connect your own Tally. The two are kept apart and you can switch.
- **Your own admin password**: you choose it during setup.
- **Starts with Windows**: runs in the background, one copy only.
- **Restarts by itself**: if the program stops, it starts again, and gives up after repeated quick failures.
- **Busy port**: moves to a free port and tells you.
- **Shortcuts**: open Avatar, Avatar Sync, let phones connect, change books, stop and remove.
- **Let phones connect**: off at first. Opens Avatar to your local network only and shows a QR code. Windows asks for permission.
- **Update**: run the newer file. It backs up the data first and refuses an older version.
- **Go back if an update fails**: checks that the new version starts, and if not puts the old program and data back.
- **Interrupted update**: finishes or undoes a half-done update at the next start.
- **Remove**: takes away the program, shortcuts and firewall rule. Your data folder stays.
- **Limits**: phone camera and location need an https address. Loyalty opens only on that computer until it has one. Saved keys must be typed again on another computer.

## Not in Avatar

- It makes no phone calls by itself. The voice call screens are a simulation.
- The WhatsApp bot reads text only, not voice notes or photos of orders.
- It does not file GST returns.
- Payments and purchase orders are not written into Tally. Only approved sales orders are.
- Avatar Sync reads only Tally, not other accounting programs.
