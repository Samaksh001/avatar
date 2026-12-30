# Where Avatar comes from

I run an electrical goods distribution business in India. I built this app for my own business first, in 2026, with Claude Code. Avatar is the clean public version. That is why some screens fit an electrical wholesaler so closely: they were made for one.

On this page, "the original" means the app my business runs. "Avatar" means this public copy.

## The problem

Our books are in Tally. Tally is good at accounts, but only the people sitting at it can see them. A salesman in the market could not check what a shop owed. Dispatch could not see which bills were still to go. A shop had to phone us to ask its balance. All of those questions came to the office.

So I started with one job: copy the Tally books safely to a place where the whole team could see them. Everything else grew on top of that.

## How my business uses the original

This is the picture at the end of December 2026.

In regular use:

- **Tally sync.** It runs through the day and feeds everything else.
- **Owner and office screens.** Sales, dues and the full page for each shop are the ones opened most.
- **Dispatch.** The list of bills to send is among the most opened pages.
- **Replacements.** Pickup staff record the faulty goods they collect from shops, in tagged bundles.

In use, and still being rolled out:

- **Orders into Tally.** An order waits for approval, then goes into Tally as an optional sales order.
- **Salesmen's phones.** Part of the team uses the phone app for shops, dues and visits.
- **Shop app.** It began as a trial with a few shops.
- **WhatsApp bot.** It answers a small number of real chats. Many people ask for a person, so it learned to give the number of the salesman for that area.
- **Service.** Customer complaints from our service centres are kept and followed up in it.

Built and next in line. We plan to start using these across the business in the next month or so:

- Electrician loyalty
- Electrician meets
- Logins for a supplier's own salesman
- Online payments

## Results we measured

| What was checked | Result |
|---|---|
| Avatar Sync on a Tally company holding real books, over 8,000 bills | The number of bills of every type matched Tally, and so did the balance of every shop and supplier |
| Time to copy those books | 25 minutes the first time, about a minute the next |
| Three approved orders in the original on 30 December 2026 | Each went into Tally exactly once. The send itself took 4, 7 and 16 seconds |
| Time from approval to Tally for those three, with the wait included | 94 seconds and 136 seconds. The third waited 19 minutes because the connection had dropped; we fixed how the app recovers from that the same day |
| Expense ratio in the original, against Tally | Matched to the rupee |
| October tour sheets of eight salesmen, in the original | Matched to the rupee |
| Avatar's automatic tests on 30 December 2026 | All passed: 248 app test files, 232 Avatar Sync tests and 31 loyalty test files |

## What real books taught us

Made-up data never shows these problems. Real books did.

| What happened | What we changed in the original |
|---|---|
| Asking Tally for too much made it hang for the staff | Sync asks for one thing at a time, and for less in office hours |
| Bills between our own companies were counted as sales | Own-company bills are left out or marked |
| Goods sent back to suppliers looked like sales | They are counted as returns. This fix is new, and is not in Avatar yet |
| A new Tally book hid the earlier months | Old and new books of one company can be read together |
| An order could be typed in Tally by hand and also sent by the app | A resend first looks for a bill that was already typed by hand |
| A shop's price in Tally was older than its last bill | The shop's own newer bill is used |
| Totals looked right but were not | Figures are counted again from the Tally data before a change is trusted |

## Customisations you may notice

These came from my trade. Many can be changed in **Control > Company settings** or on the page itself, and pages you don't need can be switched off.

- **Own brand and bought-in brands.** We sell both, so targets, buying and margins can treat them separately.
- **More than one company.** One login can see several Tally companies, together or one by one.
- **Stock by godown.** Stock is shown for each godown, not only as one total.
- **Optional sales orders.** Orders go into Tally as optional, so they don't touch the accounts until someone makes them regular.
- **Salesmen by Tally group.** A salesman's shops can come from the groups you already keep in Tally.
- **Transport the Indian way.** LR or bilty number, station, packages, and who pays the freight.
- **Happy Code.** The customer gives this code only when the complaint is really solved.
- **Replacement tags.** Faulty goods travel in tagged parcels, so a bundle can be traced.
- **Electrician meets.** Electricians bring us sites. The first setting is Rs 250 for each product group sold, and you can change it.
- **Hindi and Hinglish words.** Orders often arrive as "2 peti 9 watt", so the order reader understands words like these.

## What changed for the public version

- Our company names, shops, phone numbers, prices and keys were taken out. The sample books are made up.
- Names, logo, roles, rules and Tally voucher names became settings.
- Logins were tightened and a Windows setup file was added.

Real use of the original does not prove this copy. [What has been tested in Avatar, and what has not](../README.md#what-has-been-tested-and-what-has-not) is listed separately.
