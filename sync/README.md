# Avatar Sync

Avatar Sync copies your Tally books to Avatar, so your team can see sales, dues, bills and stock without opening Tally.

- It only reads from Tally. It writes one thing, and only if you switch it on: approved orders.
- It asks Tally for one thing at a time, and for less during your office hours.
- It never closes or restarts Tally.
- Your books stay on your own computer.

It also works without the rest of Avatar: each company is a normal SQLite file that Excel, Power BI or your own program can read. Never write to these files.

```sql
-- the items on the most bills
SELECT item_name, COUNT(*) AS bill_lines
FROM voucher_items
WHERE voucher_type = 'Sales'
GROUP BY item_name
ORDER BY bill_lines DESC
LIMIT 10;
```

The main tables are `ledgers`, `stock_items`, `vouchers`, `voucher_items`, `voucher_ledger_entries`, `bill_references`, `sales_orders` and `price_levels`. All of them are in [`src/main/db/migrations.ts`](src/main/db/migrations.ts).

[Every feature of Avatar Sync, big and small](../docs/FEATURES.md#avatar-sync)

## Start

You need Windows, and Tally open with your company.

1. Open `Avatar Sync.exe`. (From the source code: double-click `Start Avatar Sync.bat`. It needs Node.js 22.)
2. It looks for Tally on this computer, port 9000. If your Tally is on another computer or port, type it and press **Look again**.
3. Tick the companies you want to see in Avatar.
4. Choose this financial year or all years, then press **Start**.

The first copy can take from a few minutes to some hours, depending on how big your books are. After that it stays up to date by itself.

### If it cannot find Tally

1. Open Tally and log in to your company.
2. In TallyPrime press **F1** (Help), then **Settings**, then **Connectivity**.
3. Open **Client/Server configuration**.
4. Set **TallyPrime acts as** to **Both** (or **Server**) and **Port** to **9000**.
5. Save, let Tally restart, open your company, and press **Look again**.

## When Tally has just started

Tally can close if it is asked something while a person is on its start or login screen. So Avatar Sync keeps away at those times:

- After Tally starts, it waits 5 minutes before the first question. Change this under **Settings** ("After Tally starts, wait").
- If Tally closes soon after a question, it waits at least 15 minutes, then 30, then 60.
- If no company is open in Tally, it waits too.
- Approved orders also wait, and go in by themselves afterwards.

On this computer it sees when Tally started without touching Tally. For Tally on another computer it can only see when the port opened, so it counts from there.

Already logged in? Press **Look again** or **Check Tally** and it goes on at once. Log in to your company first.

## Send approved orders to Tally

This is off at first. Tick **Send approved orders to Tally** to use it. Avatar sends an order only after someone approves it. It goes in as an optional sales order, and a repeat of the same order is refused. The Advanced screen can also make and send one by hand, after asking you to confirm.

Avatar finds your company's own sales order voucher type. If you have several, write the name you want in Avatar under **Company settings**, and only that one is used.

## Folders and ports

| What | Where | Change it with |
| --- | --- | --- |
| Data folder | `%LOCALAPPDATA%\Avatar Sync\data` | `AVATAR_SYNC_DATA_ROOT` |
| Books of each company | `<data folder>\companies\<company>\avatar-sync.db` | follows the data folder |
| Settings and logs | `<data folder>\settings.json`, `<data folder>\logs` | follows the data folder |
| Port Avatar talks to | `5175`, this computer only | `AVATAR_SYNC_BRIDGE_PORT` |
| Tally | `localhost`, port `9000` | on the screen |

Avatar's server needs two settings to find it:

- `AVATAR_SYNC_DATA` = `<data folder>\companies`
- `AVATAR_SYNC_BRIDGE_URL` = `http://127.0.0.1:<port>`

So if Avatar keeps everything in `<data>`:

```text
AVATAR_SYNC_DATA_ROOT  = <data>\sync
AVATAR_SYNC_DATA       = <data>\sync\companies
AVATAR_SYNC_BRIDGE_URL = http://127.0.0.1:5175
```

Two more, for an installer:

- `AVATAR_SYNC_MANAGED=1` hides the "Start Avatar Sync when Windows starts" box, because Avatar starts it.
- `--background` starts it without a window. `--user-data-dir=<data>\sync\window` keeps the window's own files there.

## Build and test

```text
npm install
npm run rebuild:native
npm run build
npm run test:sync
node scripts/build-portable.mjs
```

The last line makes `release\Avatar Sync\`, a folder you can copy to another Windows computer and run.

To try it without Tally, start the pretend one with made-up books, then use port 5601 in Avatar Sync:

```text
node tests/fake-tally/server.mjs 5601
```
