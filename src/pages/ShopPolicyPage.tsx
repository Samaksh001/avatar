import React, { useEffect } from 'react';
import { useCompany, useElectrical, useWord } from '../app/company';
import { AppMark } from '../components/brand/AppMark';

const UPDATED = '13 December 2026';

/** Everything about the company comes from Company settings; a part that is not filled in is left out. */
function useContact() {
  const { app, company } = useCompany((s) => s.profile), electrical = useElectrical(), word = useWord();
  const digits = (company.whatsapp || company.phone).replace(/\D/g, '');
  return {
    title: app.name, app: <span translate="no">{app.name}</span>, name: <span translate="no">{company.legalName || app.name}</span>,
    electrical, who: electrical ? word('shops and electricians') : 'shops', address: company.address, email: company.email, phone: company.phone, website: company.website,
    tel: company.phone.replace(/[^\d+]/g, ''), whatsapp: company.whatsapp || company.phone,
    wa: digits.length === 10 ? `91${digits}` : digits,
  };
}

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="mt-7 text-[17px] font-bold text-[var(--accent-text)]">{children}</h2>;
}
function P({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 leading-relaxed">{children}</p>;
}
function L({ items }: { items: React.ReactNode[] }) {
  return <ul className="mt-2 list-disc space-y-1.5 pl-5 leading-relaxed">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

function Contact() {
  const c = useContact();
  return (
    <L items={[
      c.phone && <>Phone: <a className="font-semibold text-[var(--accent-text)] underline" href={`tel:${c.tel}`}>{c.phone}</a></>,
      c.wa && <>WhatsApp: <a className="font-semibold text-[var(--accent-text)] underline" href={`https://wa.me/${c.wa}`}>{c.whatsapp}</a></>,
      c.email && <>Email: <a className="font-semibold text-[var(--accent-text)] underline" href={`mailto:${c.email}`}>{c.email}</a></>,
      c.address && <>Post: {c.name}, {c.address}</>,
      <>In the app: Chat, or tell your salesman or the office.</>,
    ].filter(Boolean)} />
  );
}

function Privacy() {
  const c = useContact();
  return (
    <>
      <h1 className="text-[24px] font-extrabold">Privacy policy</h1>
      <p className="mt-1 text-[13px] text-[#686b76]">The {c.app} app ({c.who}) · Last updated {UPDATED}</p>
      <P>
        This app is run by {c.name}. It is for shops that buy
        from {c.name}. A shop gets its login from {c.name}; there is no public sign-up. This page says what the app
        collects, why, and what you can do about it.
      </P>

      <H>What we collect</H>
      <L items={[
        <><b>Your shop account:</b> shop name, login id and password (the password is stored scrambled, never as typed), and the shop's name in our accounting books.</>,
        <><b>What you fill in under "My shop":</b> owner's name, who places orders, WhatsApp number, email, birthday and anniversary, type and size of shop, people working, brands and goods you sell, language, best time to call, notes. All of it is optional.</>,
        <><b>Shop location:</b> only when you press the button to share it in "My shop". It is saved once as your shop's location. The app does not track where you are and never reads location in the background.</>,
        <><b>Orders and requests:</b> your cart, orders, payment promises, complaints and warranty claims, chat messages with {c.name}, board and display requests, and "better elsewhere" reports.</>,
        <><b>Photos and videos you choose to attach</b> to a complaint, a warranty claim or a "better elsewhere" report (for example a photo of a product, its serial number or a bill).</>,
        <><b>Questions you type in "Ask".</b></>,
        <><b>Technical details:</b> a sign-in token on your phone, and our server's normal records of requests (internet address, time, page) and app errors, kept to keep the app safe and working.</>,
      ]} />
      <P>
        We also show you records that come from our own books, not from you: your bills, payments, balance, credit
        limit, schemes and order status.
      </P>
      <P>
        We do <b>not</b> collect your contacts, SMS, call logs, other apps, advertising ID or background location.
        If you pay by UPI from the app, the payment happens in your own UPI app: we never see your bank or card details.
        The app has no advertising and no third-party tracking.
      </P>

      <H>Why we use it</H>
      <L items={[
        'To take, approve, bill and deliver your orders at your own prices.',
        'To show your account: bills, statement, dues, credit and schemes.',
        'To handle complaints, warranty replacements and service.',
        <>To contact you about your orders, account and {c.name} offers (your salesman or the office).</>,
        'To answer questions you ask in the app.',
        'To keep the app secure, fix problems, and keep the accounts that tax law asks of us.',
      ]} />

      <H>Who can see it</H>
      <L items={[
        <>{c.name} staff who serve your shop: the office, your salesman, dispatch and the service team.</>,
        'Companies that work for us and only for these purposes: our server host, our own backup storage, and AI services that write the answer to a question you type in "Ask" (they get the question and the product or account facts needed to answer it).',
        'Government or courts, only when the law requires it.',
      ]} />
      <P>We do <b>not</b> sell your data, and we do not give it to anyone for their own advertising.</P>

      <H>Where it is kept and how it is protected</H>
      <P>
        Your data is kept on our own server in India, with backup copies in our private storage. Everything between the
        app and the server travels encrypted (HTTPS). Data the app keeps on your phone for use without signal is locked
        with your sign-in and is cleared when you sign out.
      </P>

      <H>How long we keep it</H>
      <P>
        As long as your shop has an account with us. When an account is deleted, its app data is removed within 30
        days. Bills, payments and ledger entries in our accounting books are kept for as long as Indian tax law
        requires (GST law: at least 6 years). See <a className="font-semibold text-[var(--accent-text)] underline" href="/delete-account">Delete your account</a>.
      </P>

      <H>Your choices</H>
      <L items={[
        'See and correct your shop details any time in "My shop".',
        'Do not share location, or turn it off in your phone settings; the rest of the app still works.',
        <>Ask for a copy of your data, a correction, or deletion of your account: <a className="font-semibold text-[var(--accent-text)] underline" href="/delete-account">Delete your account</a>, or contact us below.</>,
      ]} />

      {c.electrical && <H>Electricians</H>}
      {c.electrical && <P>
        The {c.app} app also opens {c.app} Scan for electricians (product QR scanning, points and UPI payouts), which runs
        on its own server. For what it collects and how it is used, ask us at the contacts below{c.website
          ? <> or see <a className="font-semibold text-[var(--accent-text)] underline" href={c.website}>{c.website.replace(/^https?:\/\//, '')}</a></> : ''}.
        The QR scanner uses the phone camera only while you scan; the app asks for it first.
      </P>}

      <H>Children</H>
      <P>This app is for business owners and their staff. It is not meant for anyone under 18.</P>

      <H>Changes</H>
      <P>If this policy changes, we will update this page and the date at the top.</P>

      <H>Contact</H>
      <Contact />
    </>
  );
}

function DeleteAccount() {
  const c = useContact();
  return (
    <>
      <h1 className="text-[24px] font-extrabold">Delete your account</h1>
      <p className="mt-1 text-[13px] text-[#686b76]">The {c.app} app ({c.who}) · Last updated {UPDATED}</p>
      <P>A shop can ask us to close its app account and delete its data at any time. It is free.</P>
      {c.electrical && <P>
        Electricians ({c.app} Scan): open your account page in the app and press "Delete my data", or ask us at the
        contacts below.{c.website && <> Our website is <a className="font-semibold text-[var(--accent-text)] underline" href={c.website}>{c.website.replace(/^https?:\/\//, '')}</a>.</>}
      </P>}

      <H>How to ask</H>
      <L items={[
        <>Ask us in any of these ways: <Contact /></>,
        <>Say: "Please delete my {c.app} app account", with your shop name and login id.</>,
        'Send it from the phone number or email we have for your shop, or tell your salesman, so we know the request is really from you.',
      ]} />
      <P>We confirm within 7 days and finish the deletion within 30 days. We tell you when it is done.</P>

      <H>What is deleted</H>
      <L items={[
        'Your app login and every sign-in on every phone.',
        'Your "My shop" details: owner and contact names, numbers, email, dates, shop details, notes and shop location.',
        'Chat messages, questions asked in "Ask", saved carts, and photos and videos you sent through the app, once any open complaint or warranty claim is closed.',
      ]} />

      <H>What we have to keep</H>
      <P>
        Indian tax law (GST and income tax) requires us to keep our business records. So these stay in our accounting
        books, for at least 6 years, even after the app account is deleted:
      </P>
      <L items={[
        'Bills (invoices), credit notes, payments received and your ledger balance.',
        'Orders that became bills, and warranty replacements that were given.',
        'Your shop name, address and GST number as printed on those bills.',
      ]} />
      <P>
        These records are used only for accounts, tax and legal reasons. If you still owe money or are owed money,
        the account balance stays until it is settled.
      </P>

      <H>Only some data?</H>
      <P>
        You can also ask us to delete only part of your data (for example your location, photos, or birthday) and keep
        using the app. You can clear most "My shop" details yourself in the app.
      </P>

      <H>Contact</H>
      <Contact />
      <P><a className="font-semibold text-[var(--accent-text)] underline" href="/privacy">Privacy policy</a></P>
    </>
  );
}

export default function ShopPolicyPage({ page }: { page: 'privacy' | 'delete-account' }) {
  const c = useContact();
  useEffect(() => {
    document.title = `${page === 'privacy' ? 'Privacy policy' : 'Delete your account'} · ${c.title}`;
  }, [page, c.title]);
  return (
    <div className="h-screen overflow-y-auto bg-[#f3f4f8] text-[#121318]">
      <main className="mx-auto max-w-[720px] px-5 pb-16 pt-6 text-[15px]">
        <div className="mb-5 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-[12px] text-[20px]" />
          <div>
            <div className="text-[16px] font-bold">{c.app}</div>
            <div className="text-[12.5px] text-[#686b76]">{c.name}</div>
          </div>
        </div>
        <article className="rounded-[18px] border border-[#e3e5eb] bg-white p-5 shadow-sm sm:p-7">
          {page === 'privacy' ? <Privacy /> : <DeleteAccount />}
        </article>
        <nav className="mt-5 flex flex-wrap gap-4 text-[13px] font-semibold text-[#686b76]">
          <a className="underline" href="/privacy">Privacy policy</a>
          <a className="underline" href="/delete-account">Delete your account</a>
          <a className="underline" href="/r">Open the shop app</a>
        </nav>
      </main>
    </div>
  );
}
