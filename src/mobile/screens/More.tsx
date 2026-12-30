import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../app/useAuth';
import { useApp } from '../../app/store';
import { moreForRole, MORE_GROUPS } from '../nav';
import { Group, ListRow } from '../ui';
import { useOutbox } from '../offline/outbox';
import { clearOfflineDataForUser } from '../offline/db';
import { setPcMode } from '../../app/pcMode';
import { NAV, filterNavByRole } from '../../app/nav';
import { useRoleName } from '../../app/company';
import { pageOff, profile, wordText } from '../../../server/lib/companyProfileCore.mjs';

const PC_SHORTCUTS = [
  { to: '/retailer-app', label: 'Retailer logins', sub: 'Shop app logins, PINs, who is using it' },
  { to: '/loyalty', label: 'Loyalty', sub: 'Points, QR codes, rewards, replacements' },
  { to: '/team', label: 'Staff logins', sub: 'Create salesman, dispatcher, accountant logins' },
];

export default function More() {
  const { user, logout, isCloud } = useAuth();
  const { theme, setTheme, themePicked, followDeviceTheme, companies, firm } = useApp();
  const nav = useNavigate();
  const roleName = useRoleName();
  const [find, setFind] = React.useState('');
  if (!user) return null;
  const items = moreForRole(user.role);
  const openPc = (to: string) => { setPcMode(true); nav(to); };
  const q = find.trim().toLowerCase();
  const pcSections = user.role === 'Admin'
    ? filterNavByRole(NAV, user.role, isCloud)
      .map((s) => ({ ...s, items: s.items.filter((it) => !q || wordText(it.label).toLowerCase().includes(q) || it.label.toLowerCase().includes(q) || s.title.toLowerCase().includes(q)) }))
      .filter((s) => s.items.length)
    : [];

  const handleSignOut = async () => {
    const unsynced = useOutbox.getState().items.filter((i) => i.ownerUserId === user.id && i.status !== 'synced' && i.status !== 'conflict').length;
    if (unsynced > 0) {
      const proceed = window.confirm(`You have ${unsynced} offline item(s) not yet synced to the server (Outbox). Signing out clears all offline data from this device, including these — they cannot be recovered afterwards.\n\nSign out anyway?`);
      if (!proceed) return;
    }
    useOutbox.getState().purgeAll();
    await clearOfflineDataForUser(user.id);
    await logout();
  };

  const company = firm === '__combined__' ? 'All Firms' : (companies.find((c) => c.key === firm)?.name || firm);
  const icon = (Icon: any) => <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-text)]"><Icon width={19} height={19} /></span>;

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 px-1 pt-1">
        <div aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[var(--accent)] font-[family-name:var(--f-display)] text-[19px] font-semibold text-[var(--on-accent)]">{user.name.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0">
          <div className="break-words font-[family-name:var(--f-display)] text-[18px] font-semibold text-[var(--text)]">{user.name}</div>
          <div className="break-words text-[13px] text-[var(--text-3)]">{roleName(user.role)} · {company}</div>
        </div>
      </div>

      {MORE_GROUPS.map((group) => {
        const inGroup = items.filter((it) => it.group === group);
        return inGroup.length ? (
          <Group key={group} title={wordText(group)}>
            {inGroup.map((it) => <ListRow key={it.to} title={wordText(it.label)} leading={icon(it.icon)} onClick={() => nav(it.to)} />)}
          </Group>
        ) : null;
      })}

      {user.role === 'Admin' && (
        <>
          <Group title="Most asked">
            {PC_SHORTCUTS.filter((it) => !pageOff(it.to)).map((it) => <ListRow key={it.to} title={wordText(it.label)} subtitle={it.sub} onClick={() => openPc(it.to)} />)}
          </Group>
          <div className="px-1">
            <div className="mb-2 font-[family-name:var(--f-display)] text-[15px] font-semibold text-[var(--text)]">Everything on the PC</div>
            <input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a page (loyalty, expenses, stock...)" className="min-h-11 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] px-3 text-[15px] text-[var(--text)]" />
            <div className="mt-1 text-[12px] text-[var(--text-4)]">Opens the computer's page on this phone. Tap "Phone view" at the top to come back.</div>
          </div>
          {pcSections.map((s) => (
            <Group key={s.title} title={wordText(s.title)}>
              {s.items.map((it) => <ListRow key={it.to} title={wordText(it.label)} leading={icon(it.icon)} onClick={() => openPc(it.to)} />)}
            </Group>
          ))}
          {q && !pcSections.length && <div className="px-1 text-[14px] text-[var(--text-3)]">No page called "{find}". Try another word.</div>}
        </>
      )}

      <Group title="This phone">
        <ListRow title="Dark mode" subtitle={themePicked ? undefined : 'Same as the phone'} right={theme === 'dark' ? 'On' : 'Off'} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} />
        {themePicked && <ListRow title="Light or dark: same as the phone" onClick={followDeviceTheme} />}
        <ListRow title="Connection status" subtitle="Internet, server, sign-in and saved work" onClick={() => nav('/m/health')} />
        { }
        <ListRow title="PC screens" subtitle="Everything the computer has. Menu at the top; Phone view to come back" onClick={() => { setPcMode(true); nav('/'); }} />
      </Group>

      <button onClick={() => handleSignOut()} className="min-h-12 w-full rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[15px] font-semibold text-[var(--bad)] active:bg-[var(--surface-3)]">Sign out</button>
      <div translate="no" className="pb-2 text-center text-[12px] text-[var(--text-4)]">{profile().app.name} · signed in as {user.username}</div>
    </div>
  );
}
