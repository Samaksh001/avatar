# Loyalty

One QR code on each product.

| Who scans | What they get |
|---|---|
| Customer, with the phone camera | Is it genuine, and how much warranty is left. Can ask for service |
| Shop | Records the sale and the customer's warranty, collects points, records replacements |
| Electrician | Collects points for each piece fitted. Asks for a gift or a cash-out |
| Your staff | Scan each box when it leaves, so every piece is tied to its bill and shop |

The admin approves people, prints labels, sets points and warranty, pays cash-outs, and sees which codes look fake.

## Start

It comes with Avatar and starts with it. Nothing more to install.

1. In Avatar open **Control → Loyalty** and press **Open loyalty admin**. It signs you in.
2. **Sign-in codes**: choose how shops and electricians get their code by SMS. Until you choose, only you can get in.
3. **Web address**, on the Loyalty page in Avatar: the address phones will open, such as `https://loyalty.yourshop.com`. Set it before you print: it is inside every code. `deploy/nginx.conf.example` shows how to point an address to this app.
4. **Rules** and **Products**: points, warranty, smallest cash-out. Products and shops come from your own books by themselves.
5. **Codes & labels**: make codes and print them.

The name, logo, colour, phone and address on every page come from **Company settings** in Avatar.

## Sign-in codes

- **Your own Android phone** sends them from its SIM (needs a companion SMS app made for this; it is not part of this copy).
- **httpSMS**, a free app on an Android phone.
- **An SMS company**, with the web link they give you.
- **Off**: nobody but the admin can sign in.

A code is never shown on a page in a real install. Only the demo shows it.

## Cash-outs

You pay by hand and type the bank's reference. To pay with one press, add your own RazorpayX keys in the admin. It is off until you do that.

## Photos and 3D

Put pictures in `<data>/loyalty/media/<item code>/` (jpg, png, webp, or a `.glb` 3D model). A product without a picture shows a plain box with its name.

## Good to know

- Data: `<Avatar data>/loyalty`. The Avatar backup takes it along. The photos people send for KYC are there too, never public.
- Port: 5400. Change it with `AVATAR_LOYALTY_PORT`. Leave loyalty out with `AVATAR_LOYALTY=off`.
- On a server of its own: see `deploy/settings.env.example`.
- Try it with made-up people: `npm run demo` in the Avatar folder.
- Check it: `npm test` here (about half a minute).
