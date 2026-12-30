import React, { useEffect, useMemo, useState } from 'react';
import { roleText } from '../../server/lib/companyProfileCore.mjs';
import { nativeAuthRepo, type NativeUser, type ServiceAppRole } from '../data/repositories/nativeAuthRepo';
import { iamRepo } from '../data/repositories/iamRepo';
import { salesmanDistributionRepo } from '../data/repositories';
import { SalesmanGroupPicker } from '../components/people/SalesmanGroupPicker';
import { PageAccessMatrix } from '../components/people/PageAccessMatrix';
import { useCloudAuth } from '../app/useCloudAuth';
import { useApp } from '../app/store';
import { useFirmOptions } from '../app/firmScope';
import { NAV, filterNavByRole } from '../app/nav';
import type { AppUser, Role, SalesmanProfile } from '../types/iam';


const DESIGNATIONS: { role: Role; blurb: string }[] = [
  { role: 'Admin', blurb: 'Everything, including this page.' },
  { role: 'Senior Salesman', blurb: 'Their own sales plus every salesman reporting to them.' },
  { role: 'Salesman', blurb: 'Their own retailers, orders, visits and points.' },
  { role: 'Accountant', blurb: 'Money: outstanding, collections, credit control.' },
  { role: 'Dispatcher', blurb: 'Dispatch, packing and shortages.' },
];
const SALESMAN_ROLES: Role[] = ['Salesman', 'Senior Salesman'];

const SERVICE_APP_ROLES: { value: ServiceAppRole; label: string }[] = [
  { value: 'SERVICE_CENTRE', label: 'Centre staff (their centre only)' },
  { value: 'REGISTRAR', label: 'Registrar (registers complaints)' },
  { value: 'ADMIN', label: 'Admin (every centre)' },
];
type ServiceCentreChoice = { id: number; name: string };

function useServiceCentres(firm: string): ServiceCentreChoice[] {
  const [centres, setCentres] = useState<ServiceCentreChoice[]>([]);
  useEffect(() => {
    if (!firm || firm === '__combined__') return;
    let alive = true;
    fetch(`/api/customer-operations/service-centres?firm=${encodeURIComponent(firm)}`)
      .then((response) => (response.ok ? response.json() : { rows: [] }))
      .then((body) => { if (alive) setCentres((body?.rows || []).filter((row: any) => row.active !== 0).map((row: any) => ({ id: Number(row.id), name: String(row.ledger_name || '').replace(/\s*\[legacy [^\]]+\]$/, '') }))); })
      .catch(() => { if (alive) setCentres([]); });
    return () => { alive = false; };
  }, [firm]);
  return centres;
}

function serviceAppBadge(user: NativeUser, centres: ServiceCentreChoice[]): string | null {
  if (!user.serviceRole) return null;
  const centre = user.serviceCentreId ? centres.find((c) => c.id === user.serviceCentreId)?.name || `centre ${user.serviceCentreId}` : '';
  const role = user.serviceRole === 'SERVICE_CENTRE' ? 'CENTRE' : user.serviceRole;
  return `Service app: ${role}${centre ? ` · ${centre}` : ''}`;
}

function nativeRoleFor(designation: Role): 'admin' | 'member' {
  return designation === 'Admin' ? 'admin' : 'member';
}

function randomPassword(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz';
  const digits = '23456789';
  const symbols = '!@#$%^&*-_=+';
  const pick = (pool: string) => pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
  const all = letters + digits + symbols;
  const rest = Array.from({ length: 13 }, () => pick(all)).join('');
  return `${pick(letters)}${pick(digits)}${pick(symbols)}${rest}`;
}

function ChangeOwnPasswordCard() {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [open, setOpen] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csrfToken || !current || !next) return;
    setBusy(true); setMessage(null);
    const res = await nativeAuthRepo.changeOwnPassword(current, next, csrfToken);
    setBusy(false);
    if (!res.ok) { setMessage({ kind: 'error', text: res.error || 'Could not change password' }); return; }
    setMessage({ kind: 'ok', text: 'Password changed.' });
    setCurrent(''); setNext('');
  };

  if (!open) {
    return <button className="btn-ghost mb-5 text-sm" onClick={() => setOpen(true)}>Change your own password</button>;
  }
  return (
    <form onSubmit={submit} className="card mb-5 p-5">
      <h2 className="mb-3 text-sm font-semibold text-[var(--text-2)]">Your password</h2>
      <div className="mb-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Current password</label>
          <input className="input mt-1 w-full" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
        <div>
          <label className="label">New password</label>
          <input className="input mt-1 w-full" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
        </div>
      </div>
      {message && <p className={`mb-3 text-sm ${message.kind === 'error' ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>{message.text}</p>}
      <div className="flex gap-2">
        <button className="btn-primary text-sm" type="submit" disabled={busy || !current || !next}>{busy ? 'Changing…' : 'Change password'}</button>
        <button className="btn-ghost text-sm" type="button" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </form>
  );
}

function DesignationGuide({ role }: { role: Role }) {
  const sections = useMemo(() => filterNavByRole(NAV, role, true), [role]);
  const total = sections.reduce((sum, section) => sum + section.items.length, 0);
  return (
    <div className="rounded-[var(--r-md)] border p-3" style={{ borderColor: 'var(--border-soft)', background: 'var(--surface-2)' }}>
      <p className="mb-2 text-xs font-semibold text-[var(--text-2)]">
        A {role} opens {total} screen{total === 1 ? '' : 's'}
        {role === 'Admin' ? ' — everything in the app.' : ':'}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {sections.map((section) => (
          <span key={section.title} className="chip bg-[var(--accent-soft)] text-[11px] text-[var(--accent-text)]">
            {section.title} · {section.items.length}
          </span>
        ))}
        {!sections.length && <span className="text-xs text-[var(--text-4)]">Nothing yet — check the permission matrix.</span>}
      </div>
    </div>
  );
}

interface Person {
  native: NativeUser;
  staff: AppUser | null;
  profile: SalesmanProfile | null;
}

function PersonRow({ person, serviceCentres, onChanged, onResetDone }: {
  person: Person;
  serviceCentres: ServiceCentreChoice[];
  onChanged: () => void;
  onResetDone: (email: string, password: string, companyId: string) => void;
}) {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const { firm, companies } = useApp();
  const { native, staff, profile } = person;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(native.name);
  const [email, setEmail] = useState(native.email);
  const [designation, setDesignation] = useState<Role>(staff?.role || 'Admin');
  const [ledgerGroup, setLedgerGroup] = useState(profile?.linkedLedgerGroup || '');
  const [mfaExempt, setMfaExempt] = useState(native.mfaExempt);
  const [replacementRole, setReplacementRole] = useState<'' | 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER'>(native.replacementRole || '');
  const [replacementCompany, setReplacementCompany] = useState(native.replacementCompany || '');
  const [serviceRole, setServiceRole] = useState<'' | ServiceAppRole>(native.serviceRole || '');
  const [serviceCentreId, setServiceCentreId] = useState(native.serviceCentreId ? String(native.serviceCentreId) : '');
  const companyChoices = useFirmOptions().filter((c) => c.key !== '__combined__');
  const [busy, setBusy] = useState<'save' | 'delete' | 'reset' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [customPassword, setCustomPassword] = useState('');
  const isOwner = native.role === 'owner';

  const startEdit = () => {
    setName(native.name); setEmail(native.email);
    setDesignation(staff?.role || 'Admin');
    setLedgerGroup(profile?.linkedLedgerGroup || '');
    setMfaExempt(native.mfaExempt); setReplacementRole(native.replacementRole || ''); setReplacementCompany(native.replacementCompany || '');
    setServiceRole(native.serviceRole || ''); setServiceCentreId(native.serviceCentreId ? String(native.serviceCentreId) : '');
    setError(null); setEditing(true);
  };

  const save = async () => {
    if (!csrfToken) return;
    setBusy('save'); setError(null);
    const res = await nativeAuthRepo.updateUser(native.id, { name, email, role: nativeRoleFor(designation), mfaExempt, replacementRole, replacementCompany: replacementRole ? (replacementCompany || null) : null, serviceRole, serviceCentreId: serviceRole === 'SERVICE_CENTRE' && serviceCentreId ? Number(serviceCentreId) : null }, csrfToken);
    if (!res.ok) { setBusy(null); setError(res.error || 'Could not save changes'); return; }
    if (staff) {
      try {
        const staffRes = await iamRepo.updateUser(staff.id, {
          name, email, role: designation,
          ...(SALESMAN_ROLES.includes(designation) ? { linkedLedgerGroup: ledgerGroup } : {}),
        });
        if (!staffRes.ok) { setBusy(null); setError(staffRes.error || 'Login saved, but the designation did not change.'); return; }
      } catch (e: any) {
        setBusy(null); setError(e?.message || 'Login saved, but the designation did not change.'); return;
      }
    }
    setBusy(null); setEditing(false); onChanged();
  };

  const remove = async () => {
    if (!csrfToken) return;
    if (!window.confirm(`Delete ${native.name} (${native.email})? This removes the account and signs them out everywhere immediately. This cannot be undone.`)) return;
    setBusy('delete'); setError(null);
    const res = await nativeAuthRepo.deleteUser(native.id, csrfToken);
    if (!res.ok) { setBusy(null); setError(res.error || 'Could not delete this account'); return; }
    if (staff) { try { await iamRepo.updateUser(staff.id, { active: false }); } catch {  } }
    setBusy(null); onChanged();
  };

  const resetPassword = async () => {
    if (!csrfToken) return;
    if (!window.confirm(`Reset the password for ${native.name} (${native.email})? Their current password stops working immediately.`)) return;
    setBusy('reset'); setError(null);
    const password = customPassword.trim() || randomPassword();
    const res = await nativeAuthRepo.resetPassword(native.id, password, csrfToken);
    if (!res.ok) { setBusy(null); setError(res.error || 'Could not reset password'); return; }
    if (staff) { try { await iamRepo.updateUser(staff.id, { password }); } catch {  } }
    setBusy(null); setCustomPassword('');
    onResetDone(native.email, password, native.companyId);
  };

  if (editing) {
    return (
      <tr className="border-t border-[var(--border)] bg-[var(--surface-2)]">
        <td className="p-3" colSpan={5}>
          <div className="flex flex-wrap items-end gap-3">
            <label className="block text-xs"><span className="label">Name</span>
              <input className="input mt-1 w-40" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <label className="block text-xs"><span className="label">Login id</span>
              <input className="input mt-1 w-56" type="text" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="block text-xs"><span className="label">Designation</span>
              <select className="input mt-1 w-44" value={designation} onChange={(e) => setDesignation(e.target.value as Role)}>
                {DESIGNATIONS.map((d) => <option key={d.role} value={d.role}>{roleText(d.role)}</option>)}
              </select></label>
            {SALESMAN_ROLES.includes(designation) && (
              <label className="block text-xs"><span className="label">Salesman group in Tally</span>
                <div className="mt-1 w-72"><SalesmanGroupPicker firm={String(firm)} value={ledgerGroup} onChange={setLedgerGroup} id={`salesman-group-edit-${person.native.id}`} /></div></label>
            )}
            <label className="mb-2 flex items-center gap-1.5 text-xs">
              <input type="checkbox" checked={mfaExempt} onChange={(e) => setMfaExempt(e.target.checked)} /> Skip MFA
            </label>
            <label className="block text-xs"><span className="label">Replacement app</span>
              <select className="input mt-1 w-40" value={replacementRole} onChange={(e) => setReplacementRole(e.target.value as typeof replacementRole)}>
                <option value="">Not used</option>
                <option value="ADMIN">Admin</option>
                <option value="PICKUP">Pickup staff</option>
                <option value="OFFICE">Office staff</option>
                <option value="VIEWER">Viewer</option>
              </select></label>
            {replacementRole && (
              <label className="block text-xs"><span className="label">Replacement parcels of</span>
                <select className="input mt-1 w-48" value={replacementCompany} onChange={(e) => setReplacementCompany(e.target.value)}>
                  <option value="">Every company</option>
                  {companyChoices.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
                </select></label>
            )}
            <label className="block text-xs"><span className="label">Service Centre app</span>
              <select className="input mt-1 w-52" value={serviceRole} onChange={(e) => setServiceRole(e.target.value as typeof serviceRole)}>
                <option value="">Not used</option>
                {SERVICE_APP_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
              </select></label>
            {serviceRole === 'SERVICE_CENTRE' && (
              <label className="block text-xs"><span className="label">Centre</span>
                <select className="input mt-1 w-48" value={serviceCentreId} onChange={(e) => setServiceCentreId(e.target.value)}>
                  <option value="">From their old phone login</option>
                  {serviceCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></label>
            )}
            <button className="btn-primary mb-1 text-xs" disabled={busy === 'save' || !name.trim() || !email.trim()} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save'}</button>
            <button className="btn-ghost mb-1 text-xs" disabled={!!busy} onClick={() => setEditing(false)}>Cancel</button>
          </div>
          {!staff && <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">This login has no staff record, so its designation cannot be changed here. Create the person again, or set it in People &amp; Salesmen.</p>}
          {error && <p className="mt-2 text-sm text-red-500">{error}</p>}
        </td>
      </tr>
    );
  }

  return (
    <tr className="border-t border-[var(--border)]">
      <td className="py-2.5 pr-3">
        <div className="font-medium text-[var(--text)]">{native.name}</div>
        <div className="text-xs text-[var(--text-4)]">{native.email}</div>
        { }
        {firm === '__combined__' && <div className="text-xs text-[var(--text-4)]">{companies.find((c) => c.key === native.companyId)?.name || native.companyId}</div>}
      </td>
      <td className="py-2.5 pr-3">
        {staff ? (
          <span className="chip bg-[var(--accent-soft)] text-[11px] text-[var(--accent-text)]">{roleText(staff.role)}</span>
        ) : (
          <span className="chip bg-amber-100 text-[11px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300" title="No staff record — this login falls back to a guessed role">No designation</span>
        )}
        {native.replacementRole && <span className="ml-1.5 rounded bg-[var(--accent-soft-2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-text)]">Replacement: {native.replacementRole}{native.replacementCompany ? ` · ${native.replacementCompany}` : ''}</span>}
        {serviceAppBadge(native, serviceCentres) && <span className="ml-1.5 rounded bg-[var(--accent-soft-2)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-text)]">{serviceAppBadge(native, serviceCentres)}</span>}
      </td>
      <td className="py-2.5 pr-3 text-[var(--text-3)]">
        {profile?.linkedLedgerGroup || (staff && SALESMAN_ROLES.includes(staff.role)
          ? <span className="text-amber-600 dark:text-amber-400">Not linked</span>
          : <span className="text-[var(--text-4)]">—</span>)}
      </td>
      <td className="py-2.5 pr-3 text-[var(--text-3)]">
        {native.mfaEnabled ? 'On' : native.mfaExempt ? 'Skipped' : 'Not set up'}
      </td>
      <td className="py-2.5">
        {!isOwner ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            <button className="btn-ghost text-xs" onClick={startEdit}>Edit</button>
            <input className="input w-28 text-xs" placeholder="new password" value={customPassword}
              onChange={(e) => setCustomPassword(e.target.value)} title="Leave blank to generate a random one" />
            <button className="btn-ghost text-xs" disabled={busy === 'reset'} onClick={resetPassword}>{busy === 'reset' ? 'Resetting…' : 'Reset'}</button>
            <button className="btn-ghost text-xs text-red-600" disabled={busy === 'delete'} onClick={remove}>{busy === 'delete' ? 'Deleting…' : 'Delete'}</button>
          </div>
        ) : <span className="block text-right text-xs text-[var(--text-4)]">Owner</span>}
        {error && <p className="mt-1 text-right text-xs text-red-500">{error}</p>}
      </td>
    </tr>
  );
}

const NO_SALESMAN = '(No salesman)';
const SALESMAN_NOISE = /\b(salesman|salesmen|sales|smn|s\/m|a\/c|account|group)\b/g;
const NOT_A_PERSON = /\b(tour|market|project|service|centre|center|debtor|debtors|payment|payments|counter|parties|party|office|f\.?m\.?c\.?g|crockery|other|others|misc)\b/i;

function usernameFor(group: string): string {
  const cleaned = group.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(SALESMAN_NOISE, ' ');
  const slug = cleaned.normalize('NFKD').replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '').replace(/\.{2,}/g, '.');
  const base = slug || group.toLowerCase().replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '') || 'salesman';
  return base.length >= 3 ? base.slice(0, 40) : `${base}.sm`;
}

function displayNameFor(group: string): string {
  const cleaned = group.replace(/\([^)]*\)/g, ' ').replace(new RegExp(SALESMAN_NOISE.source, 'gi'), ' ').replace(/\s+/g, ' ').trim() || group.trim();
  return cleaned.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function phonePassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  const pick = (pool: string) => pool[crypto.getRandomValues(new Uint32Array(1))[0] % pool.length];
  return `${Array.from({ length: 4 }, () => pick(letters)).join('')}${Array.from({ length: 4 }, () => pick(digits)).join('')}`;
}

interface SalesmanDraft { group: string; name: string; login: string; password: string; designation: 'Salesman' | 'Senior Salesman'; include: boolean }
interface SalesmanResult { group: string; name: string; login: string; password: string; ok: boolean; note?: string }

function SalesmanLoginsCard({ salesmanGroups, profiles, natives, staff, firm, onDone }: {
  salesmanGroups: string[];
  profiles: SalesmanProfile[];
  natives: NativeUser[] | null;
  staff: AppUser[];
  firm: string;
  onDone: () => void;
}) {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const [drafts, setDrafts] = useState<SalesmanDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<SalesmanResult[] | null>(null);
  const [copied, setCopied] = useState(false);

  const missing = useMemo(() => {
    const linked = new Set(profiles.map((profile) => (profile.linkedLedgerGroup || '').trim().toLowerCase()).filter(Boolean));
    return salesmanGroups.filter((group) => group && group !== NO_SALESMAN && !linked.has(group.trim().toLowerCase()));
  }, [salesmanGroups, profiles]);

  const open = () => {
    const taken = new Set<string>([
      ...(natives || []).map((native) => (native.email || '').toLowerCase()),
      ...staff.flatMap((row) => [(row.email || '').toLowerCase(), (row.username || '').toLowerCase()]),
    ]);
    setResults(null);
    setDrafts(missing.map((group) => {
      const base = usernameFor(group);
      let login = base;
      for (let n = 2; taken.has(login); n += 1) login = `${base}${n}`;
      taken.add(login);
      return { group, name: displayNameFor(group), login, password: phonePassword(), designation: 'Salesman', include: !NOT_A_PERSON.test(group.replace(/"/g, ' ')) };
    }));
  };

  const patch = (index: number, change: Partial<SalesmanDraft>) => setDrafts((rows) => rows && rows.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const createAll = async () => {
    if (!drafts || !csrfToken) return;
    const chosen = drafts.filter((row) => row.include);
    setBusy(true); setProgress(0);
    const done: SalesmanResult[] = [];
    for (const row of chosen) {
      const login = row.login.trim().toLowerCase();
      const res = await nativeAuthRepo.createUser({ email: login, name: row.name.trim(), password: row.password, role: 'member', mfaExempt: true, firm }, csrfToken);
      if (!res.ok) {
        done.push({ ...row, login, ok: false, note: res.error || 'Could not create the login' });
      } else {
        const companyId = firm;
        try {
          const staffRes = await iamRepo.createUser({
            name: row.name.trim(), email: login, username: login, password: row.password,
            role: row.designation, active: true,
            firmAccess: companyId && companyId !== '__combined__' ? [companyId] : [],
            linkedLedgerGroup: row.group,
          });
          done.push({ ...row, login, ok: !!staffRes.ok, note: staffRes.ok ? undefined : `Login made, designation not: ${staffRes.error || 'unknown error'}` });
        } catch (err: any) {
          done.push({ ...row, login, ok: false, note: `Login made, designation not: ${err?.message || 'unknown error'}` });
        }
      }
      setProgress(done.length);
    }
    setBusy(false);
    setResults(done);
    setDrafts(null);
    onDone();
  };

  const copyAll = async () => {
    if (!results) return;
    const lines = results.filter((row) => row.ok).map((row) => `${row.name}\t${row.login}\t${row.password}`);
    try { await navigator.clipboard.writeText(['Name\tUsername\tPassword', ...lines].join('\n')); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };

  const chosenCount = drafts?.filter((row) => row.include).length || 0;
  const combined = firm === '__combined__';

  return (
    <div className="card mb-6 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-2)]">Salesman logins</h2>
        {!drafts && !results && (
          <span className="text-xs text-[var(--text-4)]">
            {combined ? 'Pick one company at the top — salesmen come from its Tally data.'
              : missing.length ? `${missing.length} salesm${missing.length === 1 ? 'an has' : 'en have'} no login yet` : 'Every salesman in Tally has a login.'}
          </span>
        )}
      </div>

      {!drafts && !results && !combined && missing.length > 0 && (
        <button className="btn-primary mt-3 text-sm" onClick={open}>Prepare logins for {missing.length} salesm{missing.length === 1 ? 'an' : 'en'}</button>
      )}

      {drafts && (
        <>
          <p className="mt-2 text-xs text-[var(--text-4)]">
            Each gets a Salesman login linked to their Tally group, with no authenticator app. Change any username, name or password before creating.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[var(--text-4)]">
                <tr>
                  <th className="pb-2 pr-2"><input type="checkbox" aria-label="Include all" checked={chosenCount === drafts.length} onChange={(e) => setDrafts(drafts.map((row) => ({ ...row, include: e.target.checked })))} /></th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Tally group</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Name</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Username</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Password</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-[0.05em]">Designation</th>
                </tr>
              </thead>
              <tbody>
                {drafts.map((row, index) => (
                  <tr key={row.group} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                    <td className="py-1.5 pr-2"><input type="checkbox" aria-label={`Include ${row.group}`} checked={row.include} onChange={(e) => patch(index, { include: e.target.checked })} /></td>
                    <td className="py-1.5 pr-3 text-xs text-[var(--text-3)]">{row.group}</td>
                    <td className="py-1.5 pr-3"><input className="input w-40 text-sm" value={row.name} onChange={(e) => patch(index, { name: e.target.value })} /></td>
                    <td className="py-1.5 pr-3"><input className="input w-36 font-mono text-sm" autoCapitalize="none" value={row.login} onChange={(e) => patch(index, { login: e.target.value.toLowerCase().replace(/[^a-z0-9._@-]/g, '') })} /></td>
                    <td className="py-1.5 pr-3"><input className="input w-28 font-mono text-sm" value={row.password} onChange={(e) => patch(index, { password: e.target.value })} /></td>
                    <td className="py-1.5">
                      <select className="input text-sm" value={row.designation} onChange={(e) => patch(index, { designation: e.target.value as SalesmanDraft['designation'] })}>
                        <option value="Salesman">Salesman</option>
                        <option value="Senior Salesman">Senior Salesman</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button className="btn-primary text-sm" disabled={busy || !chosenCount || drafts.some((row) => row.include && (row.login.trim().length < 3 || row.password.length < 6 || row.name.trim().length < 2))} onClick={createAll}>
              {busy ? `Creating ${progress + 1} of ${chosenCount}…` : `Create ${chosenCount} login${chosenCount === 1 ? '' : 's'}`}
            </button>
            <button className="btn-ghost text-sm" disabled={busy} onClick={() => setDrafts(null)}>Cancel</button>
          </div>
        </>
      )}

      {results && (
        <div className="mt-3">
          <p className="mb-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
            {results.filter((row) => row.ok).length} of {results.length} created. Save these now: the passwords are not shown again.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[var(--text-4)]">
                <tr>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Name</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Username</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Password</th>
                  <th className="pb-2 text-xs font-semibold uppercase tracking-[0.05em]">Result</th>
                </tr>
              </thead>
              <tbody>
                {results.map((row) => (
                  <tr key={row.group} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                    <td className="py-1.5 pr-3">{row.name}</td>
                    <td className="py-1.5 pr-3 font-mono">{row.login}</td>
                    <td className="py-1.5 pr-3 font-mono">{row.ok || row.note?.startsWith('Login made') ? row.password : '—'}</td>
                    <td className={`py-1.5 text-xs ${row.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>{row.ok ? 'Created' : row.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary text-sm" onClick={copyAll}>{copied ? 'Copied' : 'Copy all'}</button>
            <button className="btn-ghost text-sm" onClick={() => setResults(null)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

const LOGIN_ID = /^([^\s@]+@[^\s@]+\.[^\s@]{2,}|[a-z0-9][a-z0-9._-]{2,63})$/;
interface ServiceLegacyUser { login: string; name: string; role: ServiceAppRole; centreId: number | null; centreName: string }
interface ServiceDraft extends ServiceLegacyUser { password: string; include: boolean }

function ServiceLoginsCard({ firm, natives, onDone }: { firm: string; natives: NativeUser[] | null; onDone: () => void }) {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const [people, setPeople] = useState<ServiceLegacyUser[] | null>(null);
  const [drafts, setDrafts] = useState<ServiceDraft[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ name: string; login: string; password: string; ok: boolean; note?: string }[] | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!firm || firm === '__combined__') return;
    let alive = true;
    fetch(`/api/native/mobile/service/legacy-users?firm=${encodeURIComponent(firm)}`)
      .then((response) => (response.ok ? response.json() : { rows: [] }))
      .then((body) => { if (alive) setPeople(body?.rows || []); })
      .catch(() => { if (alive) setPeople([]); });
    return () => { alive = false; };
  }, [firm]);

  const missing = useMemo(() => {
    const existing = new Set((natives || []).map((native) => (native.email || '').toLowerCase()));
    return (people || []).filter((person) => !existing.has(person.login));
  }, [people, natives]);

  const createAll = async () => {
    if (!drafts || !csrfToken) return;
    setBusy(true);
    const done: NonNullable<typeof results> = [];
    for (const row of drafts.filter((d) => d.include)) {
      const res = await nativeAuthRepo.createUser({ email: row.login, name: row.name, password: row.password, role: 'member', mfaExempt: true, serviceRole: row.role, serviceCentreId: row.centreId }, csrfToken);
      done.push({ name: row.name, login: row.login, password: row.password, ok: res.ok, note: res.ok ? undefined : res.error });
    }
    setBusy(false); setResults(done); setDrafts(null); onDone();
  };

  const copyAll = async () => {
    if (!results) return;
    const lines = results.filter((row) => row.ok).map((row) => `${row.name}\t${row.login}\t${row.password}`);
    try { await navigator.clipboard.writeText(['Name\tUsername\tPassword', ...lines].join('\n')); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setCopied(false); }
  };

  const chosen = drafts?.filter((d) => d.include) || [];
  return (
    <div className="card mb-6 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-[var(--text-2)]">Service Centre logins</h2>
        {!drafts && !results && (
          <span className="text-xs text-[var(--text-4)]">
            {people === null ? 'Loading…'
              : !people.length ? "Appears once the old Service app's records are moved to the cloud."
                : missing.length ? `${missing.length} people from the old Service app have no login yet` : 'Everyone from the old Service app has a login.'}
          </span>
        )}
      </div>
      {!drafts && !results && missing.length > 0 && (
        <button className="btn-primary mt-3 text-sm" onClick={() => setDrafts(missing.map((person) => ({ ...person, password: phonePassword(), include: LOGIN_ID.test(person.login) })))}>
          Prepare logins for {missing.length} {missing.length === 1 ? 'person' : 'people'}
        </button>
      )}
      {drafts && (
        <>
          <p className="mt-2 text-xs text-[var(--text-4)]">Same username, role and centre they had on the old app, a new password each, no authenticator. These logins open the Service Centre phone app only.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[var(--text-4)]">
                <tr>
                  <th className="pb-2 pr-2" />
                  {['Name', 'Username', 'Password', 'Role', 'Centre'].map((h) => <th key={h} className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {drafts.map((row, index) => {
                  const valid = LOGIN_ID.test(row.login);
                  const patch = (change: Partial<ServiceDraft>) => setDrafts((all) => all && all.map((d, i) => (i === index ? { ...d, ...change } : d)));
                  return (
                    <tr key={row.login} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                      <td className="py-1.5 pr-2"><input type="checkbox" aria-label={`Include ${row.name}`} checked={row.include} disabled={!valid} onChange={(e) => patch({ include: e.target.checked })} /></td>
                      <td className="py-1.5 pr-3">{row.name}</td>
                      <td className="py-1.5 pr-3 font-mono">{row.login}{!valid && <span className="ml-1 text-xs text-red-500">not a usable username</span>}</td>
                      <td className="py-1.5 pr-3"><input className="input w-28 font-mono text-sm" value={row.password} onChange={(e) => patch({ password: e.target.value })} /></td>
                      <td className="py-1.5 pr-3 text-xs">{SERVICE_APP_ROLES.find((r) => r.value === row.role)?.label || roleText(row.role)}</td>
                      <td className="py-1.5 pr-3 text-xs">{row.centreName || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary text-sm" disabled={busy || !chosen.length || chosen.some((d) => d.password.length < 6)} onClick={createAll}>{busy ? 'Creating…' : `Create ${chosen.length} login${chosen.length === 1 ? '' : 's'}`}</button>
            <button className="btn-ghost text-sm" disabled={busy} onClick={() => setDrafts(null)}>Cancel</button>
          </div>
        </>
      )}
      {results && (
        <div className="mt-3">
          <p className="mb-2 text-sm font-semibold text-emerald-700 dark:text-emerald-300">{results.filter((r) => r.ok).length} of {results.length} created. Save these now: the passwords are not shown again.</p>
          <table className="w-full text-sm">
            <tbody>
              {results.map((row) => (
                <tr key={row.login} className="border-t" style={{ borderColor: 'var(--border-soft)' }}>
                  <td className="py-1.5 pr-3">{row.name}</td>
                  <td className="py-1.5 pr-3 font-mono">{row.login}</td>
                  <td className="py-1.5 pr-3 font-mono">{row.ok ? row.password : '—'}</td>
                  <td className={`py-1.5 text-xs ${row.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500'}`}>{row.ok ? 'Created' : row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex gap-2">
            <button className="btn-primary text-sm" onClick={copyAll}>{copied ? 'Copied' : 'Copy all'}</button>
            <button className="btn-ghost text-sm" onClick={() => setResults(null)}>Done</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function CloudTeamPage() {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const activeCompanyId = useCloudAuth((s) => s.activeCompanyId);
  const { firm, companies } = useApp();
  const companyName = (key: string) => companies.find((c) => c.key === key)?.name || key;
  const [natives, setNatives] = useState<NativeUser[] | null>(null);
  const [staff, setStaff] = useState<AppUser[]>([]);
  const [profiles, setProfiles] = useState<SalesmanProfile[]>([]);
  const [salesmanGroups, setSalesmanGroups] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [designation, setDesignation] = useState<Role>('Salesman');
  const [ledgerGroup, setLedgerGroup] = useState('');
  const [seniorId, setSeniorId] = useState('');
  const [mfaExempt, setMfaExempt] = useState(false);
  const [replacementRole, setReplacementRole] = useState<'' | 'ADMIN' | 'PICKUP' | 'OFFICE' | 'VIEWER'>('');
  const [serviceRole, setServiceRole] = useState<'' | ServiceAppRole>('');
  const [serviceCentreId, setServiceCentreId] = useState('');
  const serviceCentres = useServiceCentres(firm !== '__combined__' ? String(firm) : String(activeCompanyId || ''));
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ email: string; password: string; companyId: string; designation: Role; replacementCompany?: string | null } | null>(null);

  const load = () => {
    nativeAuthRepo.listUsers(firm ? String(firm) : undefined).then((r) => { if (r.ok) setNatives(r.users); else setError(r.error); });
    iamRepo.users().then((rows) => setStaff(Array.isArray(rows) ? rows : [])).catch(() => setStaff([]));
    iamRepo.salesmanProfiles().then((rows) => setProfiles(Array.isArray(rows) ? rows : [])).catch(() => setProfiles([]));
  };
  useEffect(load, [firm]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let alive = true;
    salesmanDistributionRepo.overview(firm, 'sales', null)
      .then((res) => { if (alive) setSalesmanGroups(((res as any)?.salesmen || []).map((row: any) => row.name).filter(Boolean)); })
      .catch(() => { if (alive) setSalesmanGroups([]); });
    return () => { alive = false; };
  }, [firm]);

  const people: Person[] = useMemo(() => {
    const staffByEmail = new Map(staff.map((row) => [(row.email || '').toLowerCase(), row]));
    const profileByUser = new Map(profiles.map((row) => [row.userId, row]));
    return (natives || []).map((native) => {
      const match = staffByEmail.get((native.email || '').toLowerCase()) || null;
      return { native, staff: match, profile: match ? profileByUser.get(match.id) || null : null };
    });
  }, [natives, staff, profiles]);

  const seniors = useMemo(() => staff.filter((row) => row.role === 'Senior Salesman' && row.active), [staff]);
  const isSalesman = SALESMAN_ROLES.includes(designation);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csrfToken || !name.trim() || !email.trim()) return;
    setBusy(true); setError(null); setCreated(null);
    const finalPassword = password.trim() || randomPassword();
    const res = await nativeAuthRepo.createUser({
      email: email.trim(), name: name.trim(), password: finalPassword,
      role: nativeRoleFor(designation), mfaExempt,
      ...(replacementRole ? { replacementRole } : {}),
      ...(replacementRole && firm && firm !== '__combined__' ? { replacementCompany: String(firm) } : {}),
      ...(serviceRole ? { serviceRole, serviceCentreId: serviceRole === 'SERVICE_CENTRE' && serviceCentreId ? Number(serviceCentreId) : null } : {}),
    }, csrfToken);
    if (!res.ok) { setBusy(false); setError(res.error); return; }
    const companyId = res.user?.companyId || activeCompanyId || '';
    try {
      const staffRes = await iamRepo.createUser({
        name: name.trim(), email: email.trim(), username: email.trim(), password: finalPassword,
        role: designation, active: true,
        firmAccess: companyId && companyId !== '__combined__' ? [companyId] : [],
        ...(isSalesman && ledgerGroup ? { linkedLedgerGroup: ledgerGroup } : {}),
        ...(designation === 'Salesman' && seniorId ? { seniorSalesmanId: Number(seniorId) } : {}),
      });
      if (!staffRes.ok) {
        setError(`The login was created, but the ${designation} designation was not: ${staffRes.error || 'unknown error'}. They can sign in but will not see the right screens yet.`);
      }
    } catch (err: any) {
      setError(`The login was created, but the ${designation} designation was not: ${err?.message || 'unknown error'}. They can sign in but will not see the right screens yet.`);
    }
    setBusy(false);
    setCreated({ email: email.trim(), password: finalPassword, companyId, designation, replacementCompany: replacementRole ? (res.user?.replacementCompany ?? null) : undefined });
    setName(''); setEmail(''); setPassword(''); setLedgerGroup(''); setSeniorId(''); setMfaExempt(false); setReplacementRole(''); setServiceRole(''); setServiceCentreId('');
    load();
  };

  const missingDesignation = people.filter((person) => !person.staff && person.native.role !== 'owner').length;

  return (
    <div className="mx-auto max-w-4xl p-6">
      <datalist id="avatar-salesman-groups">{salesmanGroups.map((group) => <option key={group} value={group} />)}</datalist>

      <h1 className="mb-1 text-xl font-bold text-[var(--text)]">People</h1>
      <p className="mb-5 text-sm text-[var(--text-4)]">
        Everyone who signs in to {activeCompanyId}. A person is a login and a designation — this page creates both at once.
      </p>

      <ChangeOwnPasswordCard />

      <SalesmanLoginsCard salesmanGroups={salesmanGroups} profiles={profiles} natives={natives} staff={staff} firm={String(firm)} onDone={load} />

      <ServiceLoginsCard firm={firm !== '__combined__' ? String(firm) : String(activeCompanyId || '')} natives={natives} onDone={load} />

      <form onSubmit={submit} className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-2)]">Add a person</h2>

        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Name</label>
            <input className="input mt-1 w-full" value={name} onChange={(e) => setName(e.target.value)} placeholder="Their full name" />
          </div>
          <div>
            <label className="label">Login id (username or email)</label>
            <input className="input mt-1 w-full" type="text" autoCapitalize="none" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="rajesh or name@example.com" />
          </div>
        </div>

        <div className="mb-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Password</label>
            <input className="input mt-1 w-full" type="text" placeholder="leave blank to generate one" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div>
            <label className="label">Designation</label>
            <select className="input mt-1 w-full" value={designation} onChange={(e) => setDesignation(e.target.value as Role)}>
              {DESIGNATIONS.map((d) => <option key={d.role} value={d.role}>{roleText(d.role)} — {d.blurb}</option>)}
            </select>
          </div>
        </div>

        {isSalesman && (
          <div className="mb-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Salesman group in Tally</label>
              <SalesmanGroupPicker firm={String(firm)} value={ledgerGroup} onChange={setLedgerGroup} id="salesman-group-new" />
              <p className="mt-1 text-xs text-[var(--text-4)]">
                {salesmanGroups.length
                  ? `${salesmanGroups.length} salesmen found in this company's Tally data. This is what ties their retailers, sales and points to them.`
                  : 'No salesmen read from Tally yet — type the group name exactly as it appears there.'}
              </p>
            </div>
            {designation === 'Salesman' && (
              <div>
                <label className="label">Reports to (optional)</label>
                <select className="input mt-1 w-full" value={seniorId} onChange={(e) => setSeniorId(e.target.value)}>
                  <option value="">Nobody</option>
                  {seniors.map((senior) => <option key={senior.id} value={senior.id}>{senior.name}</option>)}
                </select>
                <p className="mt-1 text-xs text-[var(--text-4)]">A senior salesman sees everything their juniors do.</p>
              </div>
            )}
          </div>
        )}

        <div className="mb-3"><DesignationGuide role={designation} /></div>

        <label className="mb-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={mfaExempt} onChange={(e) => setMfaExempt(e.target.checked)} />
          Skip the authenticator app for this account (for a shared work phone)
        </label>

        <button type="button" className="btn-ghost mb-3 text-xs" onClick={() => setShowAdvanced((v) => !v)}>
          {showAdvanced ? 'Hide' : 'Also uses the Replacement or Service Centre app?'}
        </button>
        {showAdvanced && (
          <div className="mb-3">
            <label className="label">Replacement app role</label>
            <select className="input mt-1 w-full" value={replacementRole} onChange={(e) => setReplacementRole(e.target.value as typeof replacementRole)}>
              <option value="">Not a replacement-app account</option>
              <option value="ADMIN">Admin (everything)</option>
              <option value="PICKUP">Pickup staff (add entries picked from market)</option>
              <option value="OFFICE">Office staff (receive, types code blind)</option>
              <option value="VIEWER">Viewer (read-only)</option>
            </select>
            <label className="label mt-3 block">Service Centre app</label>
            <select className="input mt-1 w-full" value={serviceRole} onChange={(e) => setServiceRole(e.target.value as typeof serviceRole)}>
              <option value="">Not a Service Centre app account</option>
              {SERVICE_APP_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
            {serviceRole === 'SERVICE_CENTRE' && (
              <>
                <label className="label mt-3 block">Which centre</label>
                <select className="input mt-1 w-full" value={serviceCentreId} onChange={(e) => setServiceCentreId(e.target.value)}>
                  <option value="">From their old phone login (same email or username)</option>
                  {serviceCentres.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </>
            )}
            {serviceRole && <p className="mt-1 text-xs text-[var(--text-4)]">They sign in to the Service Centre app with this username and password, no authenticator.</p>}
          </div>
        )}

        {error && <p className="mb-3 text-sm text-red-500">{error}</p>}
        <button className="btn-primary" type="submit" disabled={busy || !name.trim() || !email.trim()}>
          {busy ? 'Creating…' : `Create ${designation.toLowerCase()}`}
        </button>
      </form>

      {created && (
        <div className="mb-6 rounded-lg border border-emerald-300 bg-emerald-50 p-4 text-sm dark:border-emerald-800 dark:bg-emerald-950/30">
          <p className="mb-2 font-semibold text-emerald-800 dark:text-emerald-300">{created.designation} created — save this now, the password won't be shown again:</p>
          <p>Login id: <code className="font-mono">{created.email}</code></p>
          <p>Password: <code className="font-mono">{created.password}</code></p>
          {created.replacementCompany !== undefined ? (
            <>
              <p>Replacement parcels: <strong>{created.replacementCompany ? `${created.replacementCompany} only` : 'every company'}</strong></p>
              <p className="mt-2 text-[var(--text-3)]">
                On the Replacement app they sign in with just the login id and password — no authenticator. An older copy of the app that still asks for a Firm ID takes <code className="font-mono">{created.companyId}</code>: every company's parcels live in that one shared list, and this login only sees its own company's.
              </p>
            </>
          ) : (
            <>
              <p>Company / Firm ID: <code className="font-mono">{created.companyId}</code></p>
              <p className="mt-1 text-[var(--text-3)]">They'll set up an authenticator app the first time they sign in, unless it was skipped.</p>
            </>
          )}
        </div>
      )}

      <div className="card p-5">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-2)]">Everyone in {firm === '__combined__' ? 'every company you can open' : companyName(firm)}</h2>
          {missingDesignation > 0 && (
            <span className="chip bg-amber-100 text-[11px] text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              {missingDesignation} login{missingDesignation === 1 ? '' : 's'} with no designation
            </span>
          )}
        </div>
        {!natives ? <p className="text-sm text-[var(--text-4)]">Loading…</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-[var(--text-4)]">
                <tr>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Person</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Designation</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Salesman group</th>
                  <th className="pb-2 pr-3 text-xs font-semibold uppercase tracking-[0.05em]">Authenticator</th>
                  <th className="pb-2 text-right text-xs font-semibold uppercase tracking-[0.05em]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => (
                  <PersonRow key={person.native.id} person={person} serviceCentres={serviceCentres} onChanged={load}
                    onResetDone={(userEmail, newPassword, companyId) => setCreated({ email: userEmail, password: newPassword, companyId, designation: person.staff?.role || 'Admin' })} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <PageAccessPanel />
    </div>
  );
}

function PageAccessPanel() {
  const [open, setOpen] = useState(false);
  return (
    <div className="card mt-6 p-5">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((v) => !v)}>
        <span>
          <span className="text-sm font-semibold text-[var(--text-2)]">Page access by designation</span>
          <span className="ml-2 text-xs text-[var(--text-4)]">Choose exactly which screens each designation can open</span>
        </span>
        <span className="text-sm text-[var(--text-4)]">{open ? 'Hide' : 'Open'}</span>
      </button>
      {open && <div className="mt-4"><PageAccessMatrix isCloud /></div>}
    </div>
  );
}
