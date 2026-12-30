import React, { useMemo, useState } from 'react';
import { roleText, wordText } from '../../../server/lib/companyProfileCore.mjs';
import { companyFamily } from '../../app/firmScopeRules';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { COMBINED, useCombinedEligible } from '../../app/firmScope';
import { SalesmanGroupPicker } from '../../components/people/SalesmanGroupPicker';
import { PageAccessMatrix } from '../../components/people/PageAccessMatrix';
import { useAsync } from '../../app/useAsync';
import { useDebouncedValue } from '../../app/useDebouncedValue';
import { Loading, ErrorState } from '../../components/common/States';
import { iamRepo } from '../../data/repositories/iamRepo';
import { taskRepo } from '../../data/repositories/taskRepo';
import type { AppUser, Role, RetailerAssignmentRow } from '../../types/iam';
import SalesmanSetupPanel from './SalesmanSetupPanel';
import { useCloseOnBack } from '../../mobile/ui';

/** This page also runs inside the phone app, where Back must close the open window, not the page. */
const inPhoneApp = () => window.location.pathname.startsWith('/m');

const TABS = ['People', 'Salesmen', 'What they can open', 'More'] as const;
type Tab = typeof TABS[number];
const MORE = [
  { key: 'senior', title: 'Who reports to whom', hint: 'Put salesmen under a senior salesman.' },
  { key: 'retailers', title: 'Which shops each salesman has', hint: 'Give a shop to a salesman by hand, or refresh from Tally.' },
  { key: 'tally', title: 'Link a login to its Tally name', hint: 'The salesman name Tally has against their sales.' },
  { key: 'firms', title: 'Company access', hint: 'Keep a person to one company only.' },
  { key: 'permissions', title: 'What each role is allowed to do', hint: 'Detailed switches: see all firms, manage users, assign shops.' },
  { key: 'security', title: 'Password and sign-in rules', hint: 'How long a sign-in lasts, shortest password.' },
  { key: 'history', title: 'Sign-in history', hint: 'Who signed in or out, and from which device.' },
] as const;
type MoreKey = typeof MORE[number]['key'];
/** Which roles open every company when none is ticked. The server follows the same switch ("viewAllFirms"). */
function useOpensAll(): (role: string) => boolean {
  const { data } = useAsync(() => iamRepo.permissionMatrix().catch(() => []), []);
  return (role) => {
    const row = data?.find((m) => m.role === role);
    return role === 'Admin' || (row ? !!(row.permissions as any)?.viewAllFirms : role === 'Accountant');
  };
}
const ROLES: Role[] = ['Admin', 'Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher', 'Company Salesman'];

/** A company with one firm sees its name, never "all". */
const allFirmsWord = () => { const { companies } = useApp.getState(); return companies.length === 1 ? companies[0].name : 'All companies'; };
function roleTone(role: string) {
  return { Admin: 'bg-purple-100 text-purple-700 dark:bg-purple-950/40 dark:text-purple-300', Salesman: 'bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300',
    'Senior Salesman': 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300', Accountant: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
    Dispatcher: 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300' }[role] || 'bg-[var(--surface-3)] text-[var(--text-2)]';
}

function RetailerAssignmentPicker({ firm, onFirmChange, selected, onToggle, onSelectAllVisible, currentUserName }: {
  firm: string; onFirmChange: (f: string) => void; selected: Set<string>; onToggle: (ledgerName: string) => void;
  onSelectAllVisible: (rows: RetailerAssignmentRow[], allChecked: boolean) => void; currentUserName?: string;
}) {
  const { companies } = useApp();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const asked = useDebouncedValue(search); 
  const { data, loading } = useAsync(() => iamRepo.retailerAssignments(firm, source || undefined, asked || undefined), [firm, source, asked]);
  const rows = (data?.rows || []).slice(0, 500);
  const allVisibleChecked = rows.length > 0 && rows.every((r) => selected.has(`${r.firm}::${r.retailerLedgerName}`));
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-[var(--text-3)]">Initial retailer assignment{selected.size > 0 ? ` (${selected.size} selected)` : ''}</div>
      <div className="flex flex-wrap gap-1.5">
        <select className="input py-1 text-xs" value={firm} onChange={(e) => onFirmChange(e.target.value)}>
          {companies.map((c) => <option key={c.key} value={c.key}>{c.name}</option>)}
        </select>
        <input className="input min-w-0 flex-1 py-1 text-xs" placeholder="Search retailer or Tally group…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input py-1 text-xs" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option><option value="manual_override">Manual override</option><option value="tally_ledger_group">Tally group</option><option value="unknown">Unassigned</option>
        </select>
      </div>
      <div className="max-h-40 overflow-y-auto rounded-lg border border-[var(--border)]">
        {loading && <div className="p-2 text-[11px] text-[var(--text-4)]">Loading…</div>}
        {!loading && rows.length === 0 && <div className="p-2 text-[11px] text-[var(--text-4)]">No retailers match this filter.</div>}
        {!loading && rows.length > 0 && (
          <>
            <label className="flex items-center gap-1.5 border-b border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-[11px] font-medium">
              <input type="checkbox" checked={allVisibleChecked} onChange={() => onSelectAllVisible(rows, allVisibleChecked)} /> Select all {rows.length} shown
            </label>
            {rows.map((r) => {
              const key = `${r.firm}::${r.retailerLedgerName}`;
              return (
                <label key={key} className="flex items-center gap-1.5 border-b border-[var(--border)] px-2 py-1 text-[11px] last:border-0 hover:bg-[var(--surface-2)]">
                  <input type="checkbox" checked={selected.has(key)} onChange={() => onToggle(key)} />
                  <span className="min-w-0 flex-1 break-words">{r.retailerLedgerName}</span>
                  <span className="shrink-0 text-[var(--text-4)]">{r.tallyGroup || '—'}</span>
                  {r.source === 'manual_override' && <span className="chip shrink-0 bg-purple-100 px-1 py-0 text-[10px] text-purple-700 dark:bg-purple-950/40 dark:text-purple-300">assigned</span>}
                </label>
              );
            })}
          </>
        )}
      </div>
      <p className="text-[11px] text-[var(--text-4)]">{currentUserName ? `Applied as a manual override to ${currentUserName} once saved.` : 'Applied once the user is created — more can be given later under More › Which shops each salesman has.'}</p>
    </div>
  );
}

const REPLACEMENT_ROLE_WORDS: Record<string, string> = { PICKUP: 'Pickup', OFFICE: 'Office (receives parcels)', ADMIN: 'Replacement admin', VIEWER: 'Viewer' };
const SERVICE_ROLE_WORDS: Record<string, string> = { REGISTRAR: 'Registrar', SERVICE_CENTRE: 'Service centre', ADMIN: 'Service admin' };
const familyOf = (name?: string | null) => companyFamily(String(name || ''));
function phoneAppWords(p?: AppUser['phoneApps'], companyName?: (family: string) => string) {
  if (!p) return [] as string[];
  const out: string[] = [];
  if (p.replacementRole) out.push(`Replacement: ${REPLACEMENT_ROLE_WORDS[p.replacementRole] || p.replacementRole}${p.replacementCompanies?.length ? ` · ${p.replacementCompanies.map((f) => (companyName ? companyName(f) : f)).join(' + ')}` : ''}`);
  if (p.serviceRole) out.push(`Service: ${wordText(SERVICE_ROLE_WORDS[p.serviceRole] || p.serviceRole)}${p.serviceCentreName ? ` · ${p.serviceCentreName}` : ''}`);
  return out;
}

function UserModal({ user, onClose, onSaved }: { user: AppUser | null; onClose: () => void; onSaved: () => void }) {
  const { companies, firm } = useApp();
  const opensAll = useOpensAll();
  const { data: allUsers } = useAsync(() => iamRepo.users(), []);
  const { data: profiles } = useAsync(() => iamRepo.salesmanProfiles(), []);
  const existingProfile = user ? (profiles || []).find((p) => p.userId === user.id) : undefined;
  const seniors = (allUsers || []).filter((u) => u.role === 'Senior Salesman' && u.id !== user?.id);
  const salesmenAll = (allUsers || []).filter((u) => u.role === 'Salesman' && u.id !== user?.id).sort((a, b) => a.name.localeCompare(b.name));
  const teamBefore = useMemo(() => new Set<number>(user ? salesmenAll.filter((u) => Number(u.seniorSalesmanId) === Number(user.id)).map((u) => u.id) : []), [allUsers, user?.id]);
  const [team, setTeam] = useState<Set<number> | null>(null);
  const teamNow = team || teamBefore;
  const toggleTeam = (id: number) => setTeam(() => { const n = new Set<number>(teamNow); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [teamQuery, setTeamQuery] = useState('');
  const [form, setForm] = useState({
    name: user?.name || '', email: user?.email || '', mobile: user?.mobile || '', username: user?.username || '',
    password: '', role: user?.role || 'Salesman', active: user?.active ?? true, firmAccess: user?.firmAccess || [],
    linkedLedgerGroup: '', seniorSalesmanId: user?.seniorSalesmanId ? String(user.seniorSalesmanId) : '', brandAccess: user?.brandAccess || [],
  });
  const isCompanyRole = form.role === 'Company Salesman';
  const { data: brands, error: brandsError } = useAsync(() => (isCompanyRole ? iamRepo.brands() : Promise.resolve([])), [isCompanyRole]);
  const brandKey = (b: string) => b.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const brandTicks = [...(brands || []).map((b) => b.name), ...form.brandAccess.filter((b) => !(brands || []).some((x) => x.key === brandKey(b)))];
  const toggleBrand = (name: string) => setForm((f) => { const k = brandKey(name); const rest = f.brandAccess.filter((b) => brandKey(b) !== k); return { ...f, brandAccess: rest.length === f.brandAccess.length ? [...rest, name] : rest }; });
  React.useEffect(() => {
    if (existingProfile && !form.linkedLedgerGroup) setForm((f) => ({ ...f, linkedLedgerGroup: existingProfile.linkedLedgerGroup || '' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingProfile?.linkedLedgerGroup]);
  const { data: serviceCentres } = useAsync(() => iamRepo.serviceCentresForLogins(), []);
  const repOptions = [...companies].filter((c) => !c.oldBooks && !/\btesting\b/i.test(c.name || '')).filter((c, i, all) => all.findIndex((x) => familyOf(x.name || x.key) === familyOf(c.name || c.key)) === i)
    .map((c) => ({ family: familyOf(c.name || c.key), name: c.name || c.key }));
  const repBefore = [...(user?.phoneApps?.replacementCompanies || [])].sort();
  const [apps, setApps] = useState({
    replacementRole: user?.phoneApps?.replacementRole || '', replacementCompanies: repBefore,
    serviceRole: user?.phoneApps?.serviceRole || '', serviceCentreId: user?.phoneApps?.serviceCentreId ? String(user.phoneApps.serviceCentreId) : '',
  });
  const appsChanged = JSON.stringify(apps) !== JSON.stringify({
    replacementRole: user?.phoneApps?.replacementRole || '', replacementCompanies: repBefore,
    serviceRole: user?.phoneApps?.serviceRole || '', serviceCentreId: user?.phoneApps?.serviceCentreId ? String(user.phoneApps.serviceCentreId) : '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const makePassword = () => {
    const first = String(form.name || form.username || 'avatar').trim().split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '') || 'avatar';
    const digits = Array.from(crypto.getRandomValues(new Uint32Array(1)))[0] % 9000 + 1000;
    setForm((f) => ({ ...f, password: `${first}${digits}` }));
    setShowPassword(true);
  };
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [tasksTo, setTasksTo] = useState(0);
  const openTasks = useAsync(async () => {
    if (!confirmDelete || !user) return null;
    const [mine, people] = await Promise.all([taskRepo.list({ assignedToUserId: user.id }), taskRepo.assignees()]);
    const open = mine.rows.filter((t) => t.status !== 'Completed' && t.status !== 'Failed');
    const firms = [...new Set(open.map((t) => t.firm))].filter((f) => f !== COMBINED);
    return { count: open.length, people: people.rows.filter((p) => p.id !== user.id && (!p.firms?.length || firms.every((f) => p.firms!.includes(f)))) };
  }, [confirmDelete, user?.id]);
  const removeLogin = async () => {
    if (!user) return;
    setDeleting(true); setError(null);
    try {
      const res = await iamRepo.deleteUser(user.id, tasksTo || undefined);
      if (!res.ok) throw new Error(res.error || 'Not deleted');
      onSaved(); onClose();
    } catch (e: any) { setError(e.message || String(e)); } finally { setDeleting(false); }
  };
  const toggleFirm = (key: string) => setForm((f) => ({ ...f, firmAccess: f.firmAccess.includes(key) ? f.firmAccess.filter((x) => x !== key) : [...f.firmAccess, key] }));
  const isSalesmanRole = form.role === 'Salesman' || form.role === 'Senior Salesman';
  const combinedEligible = useCombinedEligible();
  const groupFirm = (() => {
    const own = companies.filter((c) => form.firmAccess.includes(c.key) && !c.oldBooks && !/\btesting\b/i.test(c.name || ''));
    const families = new Set(own.map((c) => familyOf(c.name || c.key)));
    if (own.length && families.size === 1) return { key: own[0].key, name: own[0].name || own[0].key };
    if (combinedEligible && (!form.firmAccess.length || own.length)) return { key: COMBINED, name: 'any current company' };
    const any = companies.find((c) => form.firmAccess.includes(c.key));
    return { key: any?.key || String(firm), name: any?.name || String(firm) };
  })();

  const [assignFirm, setAssignFirm] = useState(companies[0]?.key || '');
  const [assignSelected, setAssignSelected] = useState<Set<string>>(new Set());
  const toggleAssign = (key: string) => setAssignSelected((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const selectAllVisible = (rows: RetailerAssignmentRow[], allChecked: boolean) => setAssignSelected((s) => {
    const n = new Set(s);
    for (const r of rows) { const key = `${r.firm}::${r.retailerLedgerName}`; if (allChecked) n.delete(key); else n.add(key); }
    return n;
  });

  useCloseOnBack(inPhoneApp(), onClose);
  const save = async () => {
    setSaving(true); setError(null);
    try {
      const body: Record<string, any> = {
        ...form,
        linkedLedgerGroup: isSalesmanRole ? form.linkedLedgerGroup : undefined,
        brandAccess: isCompanyRole ? form.brandAccess : undefined,
        seniorSalesmanId: form.role === 'Salesman' && form.seniorSalesmanId ? Number(form.seniorSalesmanId) : null,
      };
      if (!body.password) delete body.password;
      if (!user || appsChanged) body.phoneApps = { ...apps, serviceCentreId: apps.serviceCentreId ? Number(apps.serviceCentreId) : null };
      const byFirm = new Map<string, string[]>();
      for (const key of assignSelected) {
        const sep = key.indexOf('::');
        const f = key.slice(0, sep), ledgerName = key.slice(sep + 2);
        if (!byFirm.has(f)) byFirm.set(f, []);
        byFirm.get(f)!.push(ledgerName);
      }
      let targetUserId: number | undefined = user?.id;
      if (user) {
        const res = await iamRepo.updateUser(user.id, body);
        if (!res.ok) throw new Error(res.error || 'Save failed');
        if (Array.isArray(res.orphanedJuniors) && res.orphanedJuniors.length > 0) {
          const names = res.orphanedJuniors.map((id) => (allUsers || []).find((u) => Number(u.id) === Number(id))?.name || `login ${id}`).join(', ');
          window.alert(`${names} reported to ${form.name} and now ${res.orphanedJuniors.length === 1 ? 'needs' : 'need'} a new senior. Put them under someone else in More › Who reports to whom.`);
        }
        if (isSalesmanRole && assignSelected.size > 0 && targetUserId) {
          for (const [f, retailerLedgerNames] of byFirm) {
            await iamRepo.bulkAssignRetailers({ firm: f, retailerLedgerNames, assignedSalesmanUserId: targetUserId });
          }
        }
      } else {
        if (isSalesmanRole && byFirm.size > 0) {
          body.initialRetailerAssignments = Array.from(byFirm, ([firm, retailerLedgerNames]) => ({ firm, retailerLedgerNames }));
        }
        const res = await iamRepo.createUser(body);
        if (!res.ok) throw new Error(res.error || 'Save failed');
        targetUserId = res.id;
      }
      if (form.role === 'Senior Salesman' && targetUserId && team) {
        const failed: string[] = [];
        for (const u of salesmenAll) {
          const was = teamBefore.has(u.id), now = team.has(u.id);
          if (was === now) continue;
          const r = await iamRepo.updateUser(u.id, { seniorSalesmanId: now ? targetUserId : null });
          if (!r.ok) failed.push(`${u.name}: ${r.error || 'not saved'}`);
        }
        if (failed.length) throw new Error(`Saved, but these salesmen were not moved: ${failed.join('; ')}`);
      }
      onSaved(); onClose();
    } catch (e: any) { setError(e.message || String(e)); } finally { setSaving(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div className={`w-full ${isSalesmanRole ? 'max-w-[34rem]' : 'max-w-[26rem]'} max-h-[90vh] overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-xl`} onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-3 text-sm font-semibold">{user ? 'Edit User' : 'Create User'}</h3>
        <div className="space-y-2">
          <label className="block text-xs">Name<input className="input mt-1 block w-full" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} /></label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <label className="text-xs">Username<input className="input mt-1 block w-full" value={form.username} disabled={!!user} autoComplete="off" onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))} /></label>
            <label className="text-xs">{user ? 'New password (blank keeps the old one)' : 'Password'}
              <div className="mt-1 flex gap-1">
                <input type={showPassword ? 'text' : 'password'} className="input block w-full min-w-0" value={form.password} autoComplete="new-password" onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
                <button type="button" className="btn-outline shrink-0 px-2 text-[11px]" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide the password' : 'Show the password'}>{showPassword ? 'Hide' : 'Show'}</button>
              </div>
              <button type="button" className="mt-1 text-[11px] font-medium text-[var(--accent-text)] hover:underline" onClick={makePassword}>Make a new password</button>
              {user && <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">Old passwords cannot be shown: they are stored scrambled so nobody can read them. Make a new one, Save, and give it to the person.</span>}
            </label>
            <label className="text-xs">Email<input className="input mt-1 block w-full" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} /></label>
            <label className="text-xs">Mobile<input className="input mt-1 block w-full" value={form.mobile} onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))} /></label>
          </div>
          <label className="block text-xs">Role
            <select className="input mt-1 block w-full" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as Role }))}>{ROLES.map((r) => <option key={r} value={r}>{roleText(r)}</option>)}</select>
          </label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={form.active} onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))} /> Active</label>
          {isCompanyRole && (
            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs">
              <div className="font-medium">Which company's items may this person see?</div>
              <div className="text-[11px] text-[var(--text-4)]">Tick the brand. Everything else stays locked. If a brand has two names in Tally, tick both. Changing this signs the person out.</div>
              {brandsError && <div className="text-red-500">The brands did not load. Close this form and open it again.</div>}
              <div className="flex max-h-56 flex-wrap gap-x-3 gap-y-2 overflow-y-auto">
                {brandTicks.map((b) => <label key={b} className="flex items-center gap-1"><input type="checkbox" checked={form.brandAccess.some((x) => brandKey(x) === brandKey(b))} onChange={() => toggleBrand(b)} /> {b}</label>)}
              </div>
            </div>
          )}
          {isSalesmanRole && (
            <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-3)]">Salesman setup</div>
              <label className="block text-xs">Linked Tally salesman group
                <SalesmanGroupPicker firm={groupFirm.key} companyLabel={groupFirm.name} value={form.linkedLedgerGroup}
                  onChange={(value) => setForm((f) => ({ ...f, linkedLedgerGroup: value }))} id="salesman-group-user-form" />
                <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">Looking in: {groupFirm.name}</span>
                <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">The real Tally group their sales appear under, at any depth. Leave blank to set it later under More › Link a login to its Tally name.</span>
              </label>
              {form.role === 'Salesman' && (
                <label className="block text-xs">Reports to (Senior Salesman)
                  <select className="input mt-1 block w-full" value={form.seniorSalesmanId} onChange={(e) => setForm((f) => ({ ...f, seniorSalesmanId: e.target.value }))}>
                    <option value="">— None —</option>
                    {seniors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
              {form.role === 'Senior Salesman' && (
                <div className="text-xs">
                  <div className="mb-1 flex items-baseline justify-between gap-2">
                    <span className="font-medium">Salesmen under {form.name || 'this senior'}</span>
                    <span className="text-[11px] text-[var(--text-4)]">{teamNow.size} ticked</span>
                  </div>
                  <input className="input mb-1 w-full text-xs" placeholder="Find a salesman" value={teamQuery} onChange={(e) => setTeamQuery(e.target.value)} />
                  <div className="max-h-44 overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                    {salesmenAll.filter((u) => !teamQuery.trim() || u.name.toLowerCase().includes(teamQuery.trim().toLowerCase()) || u.username.toLowerCase().includes(teamQuery.trim().toLowerCase())).map((u) => {
                      const other = u.seniorSalesmanId && Number(u.seniorSalesmanId) !== Number(user?.id) ? (allUsers || []).find((x) => x.id === Number(u.seniorSalesmanId))?.name : null;
                      return (
                        <label key={u.id} className="flex items-center gap-2 border-b border-[var(--border)] px-2 py-1.5 last:border-0 hover:bg-[var(--surface-2)]">
                          <input type="checkbox" checked={teamNow.has(u.id)} onChange={() => toggleTeam(u.id)} />
                          <span className="min-w-0 flex-1 break-words">{u.name} <span className="text-[var(--text-4)]">· {u.username}</span></span>
                          {other && !teamNow.has(u.id) && <span className="shrink-0 text-[10.5px] text-[var(--text-4)]">now under {other}</span>}
                          {other && teamNow.has(u.id) && <span className="shrink-0 text-[10.5px] text-amber-700 dark:text-amber-400">moves from {other}</span>}
                        </label>
                      );
                    })}
                    {salesmenAll.length === 0 && <div className="px-2 py-2 text-[11px] text-[var(--text-4)]">No salesman logins yet.</div>}
                  </div>
                  <span className="mt-0.5 block text-[11px] text-[var(--text-4)]">A ticked salesman reports to this senior; a salesman can have one senior, so ticking one who is under someone else moves him here.</span>
                </div>
              )}
              <RetailerAssignmentPicker
                firm={assignFirm} onFirmChange={setAssignFirm}
                selected={assignSelected} onToggle={toggleAssign} onSelectAllVisible={selectAllVisible}
                currentUserName={user?.name}
              />
            </div>
          )}
          <div className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-2">
            <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-3)]">Phone apps</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs">Replacement app
                <select className="input mt-1 block w-full" value={apps.replacementRole} onChange={(e) => setApps((a) => ({ ...a, replacementRole: e.target.value }))}>
                  <option value="">Not used</option>
                  {Object.entries(REPLACEMENT_ROLE_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}
                </select>
              </label>
              {apps.replacementRole && (
                <fieldset className="text-xs"><legend>Replacements of company</legend>
                  {repOptions.map((o) => (
                    <label key={o.family} className="mt-1.5 flex items-center gap-2 text-[13px]">
                      <input type="checkbox" checked={apps.replacementCompanies.includes(o.family)}
                        onChange={() => setApps((a) => ({ ...a, replacementCompanies: (a.replacementCompanies.includes(o.family) ? a.replacementCompanies.filter((f) => f !== o.family) : [...a.replacementCompanies, o.family]).sort() }))} />
                      {o.name}
                    </label>
                  ))}
                  <p className="mt-1 text-[11px] text-[var(--text-4)]">Tick both to let this person switch between them in the app.</p>
                </fieldset>
              )}
              <label className="block text-xs">Service app
                <select className="input mt-1 block w-full" value={apps.serviceRole} onChange={(e) => setApps((a) => ({ ...a, serviceRole: e.target.value }))}>
                  <option value="">Not used</option>
                  {Object.entries(SERVICE_ROLE_WORDS).map(([k, w]) => <option key={k} value={k}>{w}</option>)}
                </select>
              </label>
              {apps.serviceRole === 'SERVICE_CENTRE' && (
                <label className="block text-xs">Which service centre
                  <select className="input mt-1 block w-full" value={apps.serviceCentreId} onChange={(e) => setApps((a) => ({ ...a, serviceCentreId: e.target.value }))}>
                    <option value="">Choose the centre…</option>
                    {(serviceCentres || []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </label>
              )}
            </div>
            {apps.serviceRole && form.role === 'Dispatcher' && form.firmAccess.length === 0 && <div className="text-[11px] text-[var(--text-4)]">With no company ticked below, this login opens only the Service app (not the website). It shows on People as {SERVICE_ROLE_WORDS[apps.serviceRole]}, not as a Dispatcher.</div>}
          </div>
          <div className="text-xs">
            <div className="mb-1 font-medium">Firm Access</div>
            {opensAll(form.role) ? (
              <>
                <label className="flex items-center gap-1"><input type="checkbox" checked={form.firmAccess.length === 0} onChange={(e) => setForm((f) => ({ ...f, firmAccess: e.target.checked ? [] : companies.map((c) => c.key) }))} /> All firms</label>
                {form.firmAccess.length === 0 && <div className="mt-0.5 text-[11px] text-[var(--text-4)]">This login opens every firm, also ones added later. Tick firms below to limit it.</div>}
              </>
            ) : form.role !== 'Company Salesman' && form.firmAccess.length === 0 && !(form.role === 'Dispatcher' && apps.serviceRole) && (
              <div className="mt-0.5 text-[11px] text-[var(--bad)]">Tick at least one firm. With none ticked, this login opens nothing.</div>
            )}
            <div className="mt-1 flex flex-wrap gap-2">
              {companies.map((c) => (
                <label key={c.key} className="flex items-center gap-1"><input type="checkbox" checked={form.firmAccess.includes(c.key)} onChange={() => toggleFirm(c.key)} /> {c.name}</label>
              ))}
            </div>
          </div>
        </div>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        {user && confirmDelete && (
          <div className="mt-3 rounded-lg border border-red-300 bg-red-50 p-3 text-xs text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
            <p className="font-semibold">Delete {user.name}'s login for good?</p>
            <p className="mt-1">They can no longer sign in anywhere (website, phone apps). Their orders, visits, payments and history stay as they are. This cannot be undone; untick Active instead if they may come back.</p>
            {openTasks.error && <p className="mt-2">Could not check their open tasks: {openTasks.error}</p>}
            {!!openTasks.data?.count && (
              <label className="mt-2 block">
                <span className="font-semibold">{openTasks.data.count} open task{openTasks.data.count === 1 ? '' : 's'} in this name.</span> Give {openTasks.data.count === 1 ? 'it' : 'them'} to
                <select className="input mt-1 block w-full text-xs" value={tasksTo} onChange={(e) => setTasksTo(Number(e.target.value))}>
                  <option value={0}>Nobody yet (give it later)</option>
                  {openTasks.data.people.map((p) => <option key={p.id} value={p.id}>{p.lookAlike && p.hint ? `${p.name} (${p.hint})` : p.name}</option>)}
                </select>
              </label>
            )}
            <div className="mt-2 flex gap-2">
              <button className="btn-outline text-xs" onClick={() => setConfirmDelete(false)}>Keep the login</button>
              <button className="rounded-[var(--r-md)] bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-60" disabled={deleting || openTasks.loading} onClick={removeLogin}>{deleting ? 'Deleting…' : 'Delete for good'}</button>
            </div>
          </div>
        )}
        <div className="mt-3 flex items-center gap-2">
          {user && !confirmDelete && <button className="text-xs font-medium text-red-600 hover:underline dark:text-red-400" onClick={() => setConfirmDelete(true)}>Delete login…</button>}
          <span className="flex-1" />
          <button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
}

const ago = (iso: string | null) => {
  if (!iso) return 'Never signed in';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'Seen today' : days === 1 ? 'Seen yesterday' : days < 60 ? `Seen ${days} days ago` : `Seen ${new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`;
};

function PersonCard({ user, all, nameOfFirm, companyName, onEdit, onClose }: {
  user: AppUser; all: AppUser[]; nameOfFirm: (k: string) => string; companyName: (family: string) => string; onEdit: () => void; onClose: () => void;
}) {
  const opensAll = useOpensAll();
  const { data: profiles } = useAsync(() => iamRepo.salesmanProfiles(), []);
  const profile = (profiles || []).find((p) => p.userId === user.id);
  const senior = user.seniorSalesmanId ? all.find((u) => Number(u.id) === Number(user.seniorSalesmanId)) : null;
  const team = all.filter((u) => Number(u.seniorSalesmanId) === Number(user.id) && u.active);
  const apps = phoneAppWords(user.phoneApps, companyName);
  useCloseOnBack(inPhoneApp(), onClose);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const line = (k: string, v: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-3 border-b border-[var(--border)] py-1.5 text-sm last:border-0">
      <span className="text-[var(--text-4)]">{k}</span><span className="min-w-0 text-right font-medium">{v}</span>
    </div>
  );
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <div role="dialog" aria-label={user.name} className="max-h-[90vh] w-full max-w-[26rem] overflow-y-auto rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="break-words text-base font-semibold">{user.name}</h3>
            <p className="text-xs text-[var(--text-4)]">{user.active ? ago(user.lastLoginAt) : 'Login switched off'}</p>
          </div>
          <span className={`chip shrink-0 text-[11px] ${roleTone(user.role)}`}>{roleText(user.role)}</span>
        </div>
        <div>
          {line('Login', user.username)}
          {line('Phone', user.mobile || '—')}
          {user.email ? line('Email', user.email) : null}
          {line('Companies', user.firmAccess.length ? user.firmAccess.map(nameOfFirm).join(', ') : opensAll(user.role) ? allFirmsWord() : 'No company ticked')}
          {profile?.linkedLedgerGroup ? line('Tally salesman group', profile.linkedLedgerGroup) : null}
          {senior ? line('Reports to', senior.name) : null}
          {team.length ? line('His team', team.map((u) => u.name).join(', ')) : null}
          {apps.length ? line('Phone apps', apps.join(', ')) : null}
        </div>
        <div className="mt-4 flex items-center justify-end gap-2">
          <button className="btn-outline text-xs" onClick={onClose}>Close</button>
          <button className="btn-primary text-xs" onClick={onEdit}>Edit</button>
        </div>
      </div>
    </div>
  );
}

function UsersTab() {
  const { companies } = useApp();
  const opensAll = useOpensAll();
  const { data: users, loading, error, reload } = useAsync(() => iamRepo.users(), []);
  const [editUser, setEditUser] = useState<AppUser | 'new' | null>(null);
  const [viewUser, setViewUser] = useState<AppUser | null>(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState<Role | '' | 'app:replacement' | 'app:service'>('');
  const [showOff, setShowOff] = useState(false);
  const [neverOnly, setNeverOnly] = useState(false);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const all = users || [];
  const nameOfFirm = (k: string) => companies.find((c) => c.key === k)?.name || k;
  const needle = q.trim().toLowerCase();
  const appOnly = (u: AppUser) => !!u.phoneApps?.serviceOnly;
  const roleOk = (u: AppUser) => !role || (role === 'app:replacement' ? !!u.phoneApps?.replacementRole : role === 'app:service' ? !!u.phoneApps?.serviceRole : u.role === role && !appOnly(u));
  const companyName = (family: string) => companies.find((c) => familyOf(c.name || c.key) === family)?.name || family;
  const match = (u: AppUser) => roleOk(u) && (!neverOnly || !u.lastLoginAt) && (!needle || [u.name, u.username, u.mobile].some((x) => String(x || '').toLowerCase().includes(needle)));
  const neverCount = all.filter((u) => u.active && !u.lastLoginAt && roleOk(u)).length;
  const on = all.filter((u) => u.active && match(u)).sort((a, b) => a.name.localeCompare(b.name));
  const off = all.filter((u) => !u.active && match(u));
  const row = (u: AppUser) => (
    <button key={u.id} type="button" onClick={() => setViewUser(u)}
      className="flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-2.5 text-left last:border-0 hover:bg-[var(--surface-2)]">
      <div className="min-w-0 flex-1">
        <div className={`break-words text-sm font-medium ${u.active ? '' : 'text-[var(--text-4)]'}`}>{u.name}</div>
        <div className="truncate text-xs text-[var(--text-4)]">
          {u.username}{u.mobile ? ` · ${u.mobile}` : ''} · {appOnly(u) ? 'Service app only' : u.firmAccess.length ? u.firmAccess.map(nameOfFirm).join(', ') : opensAll(u.role) ? allFirmsWord() : u.role === 'Company Salesman' ? 'His brand only' : 'No company ticked'}
        </div>
        {phoneAppWords(u.phoneApps, companyName).length > 0 && <div className="mt-0.5 flex flex-wrap gap-1">{phoneAppWords(u.phoneApps, companyName).map((w) => <span key={w} className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent-text)]">{w}</span>)}</div>}
      </div>
      <span className={`chip shrink-0 text-[11px] ${appOnly(u) ? 'bg-[var(--accent-soft)] text-[var(--accent-text)]' : roleTone(u.role)}`}>{appOnly(u) ? (SERVICE_ROLE_WORDS[u.phoneApps?.serviceRole || ''] || 'Service app') : roleText(u.role)}</span>
      <span className={`hidden w-36 shrink-0 text-right text-xs sm:block ${u.active && !u.lastLoginAt ? 'font-medium text-amber-700 dark:text-amber-400' : 'text-[var(--text-4)]'}`}>{ago(u.lastLoginAt)}</span>
      <span className="shrink-0 text-xs font-medium text-[var(--accent-text)]">View</span>
    </button>
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-[14rem] flex-1 text-sm" placeholder="Find a person by name, login or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn-primary text-sm" onClick={() => setEditUser('new')}>+ Add a person</button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {(['', ...ROLES] as const).map((r) => {
          const n = all.filter((u) => u.active && (!r || (u.role === r && !appOnly(u)))).length;
          if (r && !n) return null;
          return <button key={r || 'all'} onClick={() => setRole(r)} className={`chip text-xs ${role === r ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>{roleText(r) || 'Everyone'} {n}</button>;
        })}
        {([['app:replacement', 'Replacement app', (u: AppUser) => !!u.phoneApps?.replacementRole], ['app:service', 'Service app', (u: AppUser) => !!u.phoneApps?.serviceRole]] as const).map(([key, label, has]) => (
          <button key={key} onClick={() => setRole(key)} className={`chip text-xs ${role === key ? 'bg-[var(--accent)] text-white' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>{label} {all.filter((u) => u.active && has(u)).length}</button>
        ))}
        {(neverCount > 0 || neverOnly) && (
          <button onClick={() => setNeverOnly((v) => !v)} aria-pressed={neverOnly}
            className={`chip text-xs ${neverOnly ? 'bg-amber-600 text-white' : 'bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'}`}>
            Never signed in {neverCount}
          </button>
        )}
      </div>
      <div className="card overflow-hidden p-0">
        {on.length ? on.map(row) : <div className="px-4 py-6 text-center text-sm text-[var(--text-4)]">{neverOnly ? 'Everyone here has signed in at least once.' : 'Nobody matches. Clear the search or pick Everyone.'}</div>}
      </div>
      {off.length > 0 && (
        <div>
          <button className="btn-ghost text-xs" onClick={() => setShowOff((v) => !v)}>{showOff ? 'Hide' : 'Show'} {off.length} switched-off login{off.length === 1 ? '' : 's'}</button>
          {showOff && <div className="card mt-2 overflow-hidden p-0">{off.map(row)}</div>}
        </div>
      )}
      {viewUser && !editUser && <PersonCard user={viewUser} all={all} nameOfFirm={nameOfFirm} companyName={companyName} onClose={() => setViewUser(null)} onEdit={() => { setEditUser(viewUser); setViewUser(null); }} />}
      {editUser && <UserModal user={editUser === 'new' ? null : editUser} onClose={() => setEditUser(null)} onSaved={reload} />}
    </div>
  );
}

function PermissionsTab() {
  const { data: matrix, loading, error, reload } = useAsync(() => iamRepo.permissionMatrix(), []);
  const [saving, setSaving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const isAdmin = useAuth((s) => s.user?.role === 'Admin');
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  const toggle = async (role: string, key: string, value: boolean) => {
    setSaving(role + key); setProblem(null);
    try { await iamRepo.updateRolePermissions(role as Role, { [key]: value }); reload(); } catch (e: any) { setProblem(e.message || String(e)); } finally { setSaving(null); }
  };
  const caps = matrix && matrix[0] ? Object.keys(matrix[0].permissions) : [];
  return (
    <div className="card overflow-hidden p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">Capability</th>{(matrix || []).map((m) => <th key={m.role} className="px-2 py-2 text-center">{roleText(m.role)}</th>)}
          </tr></thead>
          <tbody>{caps.map((cap) => (
            <tr key={cap} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5 font-mono">{cap}</td>
              {(matrix || []).map((m) => (
                <td key={m.role} className="px-2 py-1.5 text-center">
                  <input type="checkbox" disabled={!isAdmin || m.role === 'Admin' || saving === m.role + cap} checked={!!(m.permissions as any)[cap]} onChange={(e) => toggle(m.role, cap, e.target.checked)} />
                </td>
              ))}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="px-3 py-2 text-xs text-[var(--text-4)]">Admin is always fully permitted and can't be edited here.{!isAdmin && ' Only an Admin can change these switches.'}</p>
      {problem && <p className="px-3 pb-2 text-xs text-[var(--bad)]" role="alert">{problem}</p>}
    </div>
  );
}

function SalesmanMappingTab() {
  const { firm } = useApp();
  const { data: users } = useAsync(() => iamRepo.users(), []);
  const { data: profiles, loading, error, reload } = useAsync(() => iamRepo.salesmanProfiles(), []);
  const salesmen = (users || []).filter((u) => u.role === 'Salesman' || u.role === 'Senior Salesman');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState({ salesmanName: '', linkedLedgerGroup: '' });
  const startEdit = (userId: number) => {
    const p = (profiles || []).find((x) => x.userId === userId);
    setForm({ salesmanName: p?.salesmanName || '', linkedLedgerGroup: p?.linkedLedgerGroup || '' });
    setEditingId(userId);
  };
  const save = async () => { if (editingId == null) return; await iamRepo.saveSalesmanProfile({ userId: editingId, ...form }); setEditingId(null); reload(); };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">Link each Salesman/Senior Salesman user to the real Tally salesman-group name their sales appear under (e.g. "Ravi (Nov)"). This is what makes retailer/order scoping real.</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
            <th className="px-3 py-2">User</th><th className="px-2 py-2">Role</th><th className="px-2 py-2">Linked Tally Group</th><th className="px-2 py-2"></th>
          </tr></thead>
          <tbody>{salesmen.map((u) => {
            const p = (profiles || []).find((x) => x.userId === u.id);
            return (
              <tr key={u.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{u.name}</td><td className="px-2 py-1.5 text-xs">{roleText(u.role)}</td>
                <td className="px-2 py-1.5">
                  {editingId === u.id ? (
                    <div className="w-72"><SalesmanGroupPicker firm={String(firm)} value={form.linkedLedgerGroup}
                      onChange={(value) => setForm({ salesmanName: value, linkedLedgerGroup: value })} id={`salesman-group-map-${u.id}`} /></div>
                  ) : (p?.linkedLedgerGroup || <span className="text-[var(--text-4)]">Not linked</span>)}
                </td>
                <td className="px-2 py-1.5 text-right">
                  {editingId === u.id ? <button className="btn-primary px-1.5 py-0.5 text-xs" onClick={save}>Save</button> : <button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => startEdit(u.id)}>Edit</button>}
                </td>
              </tr>
            );
          })}</tbody>
        </table>
      </div>
    </div>
  );
}

function SeniorMappingTab() {
  const { data: users } = useAsync(() => iamRepo.users(), []);
  const { data: mappings, loading, error, reload } = useAsync(() => iamRepo.seniorMappings(), []);
  const [seniorId, setSeniorId] = useState('');
  const [juniorId, setJuniorId] = useState('');
  const seniors = (users || []).filter((u) => u.role === 'Senior Salesman');
  const juniors = (users || []).filter((u) => u.role === 'Salesman');
  const nameOf = (id: number) => (users || []).find((u) => u.id === id)?.name || `#${id}`;
  const add = async () => { if (!seniorId || !juniorId) return; await iamRepo.setSeniorMapping(Number(seniorId), Number(juniorId)); reload(); };
  const remove = async (s: number, j: number) => { await iamRepo.removeSeniorMapping(s, j); reload(); };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-end gap-2 p-3">
        <label className="text-xs">Senior Salesman<select className="input mt-1 block" value={seniorId} onChange={(e) => setSeniorId(e.target.value)}><option value="">Select…</option>{seniors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <label className="text-xs">Junior Salesman<select className="input mt-1 block" value={juniorId} onChange={(e) => setJuniorId(e.target.value)}><option value="">Select…</option>{juniors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <button className="btn-primary text-xs" onClick={add}>Add mapping</button>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]"><th className="px-3 py-2">Senior</th><th className="px-2 py-2">Junior</th><th className="px-2 py-2"></th></tr></thead>
            <tbody>{(mappings || []).map((m) => (
              <tr key={m.id} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{nameOf(m.senior_user_id)}</td><td className="px-2 py-1.5">{nameOf(m.junior_user_id)}</td>
                <td className="px-2 py-1.5 text-right"><button className="btn-ghost px-1.5 py-0.5 text-xs text-red-600" onClick={() => remove(m.senior_user_id, m.junior_user_id)}>Remove</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AssignModal({ row, onClose, onSaved }: { row: RetailerAssignmentRow; onClose: () => void; onSaved: () => void }) {
  const { data: users } = useAsync(() => iamRepo.users(), []);
  const [userId, setUserId] = useState(row.assignedSalesmanUserId ? String(row.assignedSalesmanUserId) : '');
  const [saving, setSaving] = useState(false);
  const salesmen = (users || []).filter((u) => u.role === 'Salesman' || u.role === 'Senior Salesman');
  const save = async () => { setSaving(true); try { await iamRepo.assignRetailer({ firm: row.firm, retailerLedgerName: row.retailerLedgerName, assignedSalesmanUserId: userId ? Number(userId) : null }); onSaved(); onClose(); } finally { setSaving(false); } };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30" onClick={onClose}>
      <div className="w-80 rounded-xl bg-[var(--surface)] p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="mb-1 text-sm font-semibold">{row.retailerLedgerName}</h3>
        <p className="mb-3 text-xs text-[var(--text-4)]">Tally group: {row.tallyGroup || '(none)'}</p>
        <label className="block text-xs">Assign to<select className="input mt-1 block w-full" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">— Unassign —</option>{salesmen.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
        <div className="mt-3 flex justify-end gap-2"><button className="btn-outline text-xs" onClick={onClose}>Cancel</button><button className="btn-primary text-xs" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button></div>
      </div>
    </div>
  );
}

function RetailerAssignmentTab() {
  const { firm } = useApp();
  const { data: diag, loading: l1, error: e1, reload: r1 } = useAsync(() => iamRepo.retailerAssignmentDiagnostics(firm), [firm]);
  const [filterSource, setFilterSource] = useState('');
  const { data: list, loading: l2, error: e2, reload: r2 } = useAsync(() => iamRepo.retailerAssignments(firm, filterSource || undefined), [firm, filterSource]);
  const [editRow, setEditRow] = useState<RetailerAssignmentRow | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const reloadAll = () => { r1(); r2(); };
  const refresh = async () => { setRefreshing(true); try { await iamRepo.refreshAssignmentsFromTally(firm); reloadAll(); } finally { setRefreshing(false); } };
  if (l1 || l2) return <Loading />;
  if (e1 || e2) return <ErrorState error={e1 || e2 || ''} onRetry={reloadAll} />;
  const s = diag?.summary;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7 text-xs">
        {[['Total', s?.total], ['Assigned', s?.assignedCount], ['Unassigned', s?.unassignedCount], ['By Tally Group', s?.byTallyGroupCount], ['Manual', s?.manualCount], ['Conflicting', s?.conflictingCount], ['Unlinked Group', s?.unknownWithUnlinkedGroupCount]].map(([label, val]) => (
          <div key={label as string} className="rounded-lg border border-[var(--border)] p-2 text-center"><div className="text-[var(--text-4)]">{label}</div><div className="text-base font-semibold">{val ?? 0}</div></div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select className="input text-sm" value={filterSource} onChange={(e) => setFilterSource(e.target.value)}>
          <option value="">All sources</option><option value="manual_override">Manual override</option><option value="tally_ledger_group">Tally ledger group</option><option value="unknown">Unknown</option>
        </select>
        <button className="btn-outline text-xs" disabled={refreshing} onClick={refresh}>{refreshing ? 'Refreshing…' : 'Refresh from Tally'}</button>
      </div>
      <div className="card overflow-hidden p-0">
        <div className="px-3 py-2 text-xs text-[var(--text-4)]">{(list?.rows || []).length.toLocaleString('en-IN')} retailers</div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]">
              <th className="px-3 py-2">Retailer</th><th className="px-2 py-2">Tally Group</th><th className="px-2 py-2">Source</th><th className="px-2 py-2">Conflict?</th><th className="px-2 py-2"></th>
            </tr></thead>
            <tbody>{(list?.rows || []).slice(0, 300).map((r) => (
              <tr key={r.firm + r.retailerLedgerName} className="border-b border-[var(--border)] last:border-0">
                <td className="px-3 py-1.5">{r.retailerLedgerName}</td><td className="px-2 py-1.5 text-xs">{r.tallyGroup || '—'}</td>
                <td className="px-2 py-1.5 text-xs">{r.source}</td><td className="px-2 py-1.5 text-xs">{r.conflicting ? <span className="text-red-600 dark:text-red-400">Yes</span> : '—'}</td>
                <td className="px-2 py-1.5 text-right"><button className="btn-ghost px-1.5 py-0.5 text-xs" onClick={() => setEditRow(r)}>Assign</button></td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      {editRow && <AssignModal row={editRow} onClose={() => setEditRow(null)} onSaved={reloadAll} />}
    </div>
  );
}

function FirmAccessTab() {
  const { companies } = useApp();
  const { data: users, loading, error, reload } = useAsync(() => iamRepo.users(), []);
  const opensAll = useOpensAll();
  const [problem, setProblem] = useState<string | null>(null);
  const toggle = async (u: AppUser, firmKey: string) => {
    const next = u.firmAccess.includes(firmKey) ? u.firmAccess.filter((x) => x !== firmKey) : [...u.firmAccess, firmKey];
    setProblem(null);
    try { const r = await iamRepo.updateUser(u.id, { firmAccess: next }); if (!r.ok) throw new Error(r.error || 'Not saved.'); } catch (e: any) { setProblem(`${u.name}: ${e.message || e}`); }
    reload();
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">Tick the companies each person opens. Someone marked "all" opens every company until you tick one. Everybody else opens only what is ticked.</div>
      {problem && <div className="px-3 pb-2 text-xs text-[var(--bad)]" role="alert">{problem}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]"><th className="px-3 py-2">User</th>{companies.map((c) => <th key={c.key} className="px-2 py-2 text-center">{c.name}</th>)}</tr></thead>
          <tbody>{(users || []).map((u) => (
            <tr key={u.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5">{u.name}{!u.firmAccess.length && <span className="ml-1.5 text-xs text-[var(--text-4)]">{opensAll(u.role) ? 'all' : u.role === 'Company Salesman' ? 'his brand' : 'none'}</span>}</td>
              {companies.map((c) => <td key={c.key} className="px-2 py-1.5 text-center"><input type="checkbox" checked={u.firmAccess.includes(c.key)} onChange={() => toggle(u, c.key)} /></td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function SecurityLogsTab() {
  const { data, loading, error, reload } = useAsync(() => iamRepo.securitySettings(), []);
  const [form, setForm] = useState<Record<string, any> | null>(null);
  const [saving, setSaving] = useState(false);
  React.useEffect(() => { if (data) setForm(data); }, [data]);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const isAdmin = useAuth((s) => s.user?.role === 'Admin');
  const save = async () => {
    if (!form) return;
    setSaving(true); setNote(null);
    try { await iamRepo.saveSecuritySettings(form); setNote({ ok: true, text: 'Saved.' }); reload(); } catch (e: any) { setNote({ ok: false, text: e.message || String(e) }); } finally { setSaving(false); }
  };
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (!form) return null;
  return (
    <div className="card max-w-md space-y-3 p-4">
      <label className="block text-xs">Session Expiry (hours, 1 to 720)<input type="number" min={1} max={720} step={1} className="input mt-1 block w-full" value={form.session_expiry_hours} onChange={(e) => setForm((f) => ({ ...f!, session_expiry_hours: e.target.value === '' ? '' : Number(e.target.value) }))} /></label>
      <label className="block text-xs">Minimum Password Length (8 to 64)<input type="number" min={8} max={64} step={1} className="input mt-1 block w-full" value={form.min_password_length} onChange={(e) => setForm((f) => ({ ...f!, min_password_length: e.target.value === '' ? '' : Number(e.target.value) }))} /></label>
      { }
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" className="mt-0.5" checked={Number(form.salesmen_see_all_shops ?? 1) !== 0} onChange={(e) => setForm((f) => ({ ...f!, salesmen_see_all_shops: e.target.checked ? 1 : 0 }))} />
        <span><b>Salesmen can see all shops</b><br />Salesmen can open, visit and order for every shop of the companies their login opens ("All shops" on the phone). Sales, targets and points stay with the shop's own salesman. Off: each salesman sees only his own shops.</span>
      </label>
      <button className="btn-primary text-sm" disabled={saving || !isAdmin} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
      {!isAdmin && <p className="text-xs text-[var(--text-4)]">Only an Admin can change these rules.</p>}
      {note && <p className={`text-xs ${note.ok ? 'text-[var(--good)]' : 'text-[var(--bad)]'}`} role="status">{note.text}</p>}
    </div>
  );
}

function SessionLogsTab() {
  const { data, loading, error, reload } = useAsync(() => iamRepo.sessionLogs(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState error={error} onRetry={reload} />;
  return (
    <div className="card overflow-hidden p-0">
      <div className="px-3 py-2 text-xs text-[var(--text-4)]">{(data || []).length} recent session events</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left text-[11px] uppercase tracking-wide text-[var(--text-3)]"><th className="px-3 py-2">User</th><th className="px-2 py-2">Action</th><th className="px-2 py-2">Device</th><th className="px-2 py-2">When</th></tr></thead>
          <tbody>{(data || []).map((s) => (
            <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
              <td className="px-3 py-1.5">{s.username}</td>
              <td className="px-2 py-1.5"><span className={`chip text-[11px] ${s.action === 'login' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-[var(--surface-3)] text-[var(--text-2)]'}`}>{s.action}</span></td>
              <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{s.device || '—'}</td>
              <td className="px-2 py-1.5 text-xs text-[var(--text-4)]">{new Date(s.created_at).toLocaleString('en-IN')}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}

function MoreTab() {
  const [open, setOpen] = useState<MoreKey | null>(null);
  const item = MORE.find((m) => m.key === open);
  if (item) return (
    <div className="space-y-3">
      <div>
        <button className="btn-ghost -ml-2 text-xs" onClick={() => setOpen(null)}>← More</button>
        <h2 className="text-base font-semibold">{item.title}</h2>
        <p className="text-xs text-[var(--text-4)]">{item.hint}</p>
      </div>
      {open === 'senior' && <SeniorMappingTab />}
      {open === 'retailers' && <RetailerAssignmentTab />}
      {open === 'tally' && <SalesmanMappingTab />}
      {open === 'firms' && <FirmAccessTab />}
      {open === 'permissions' && <PermissionsTab />}
      {open === 'security' && <SecurityLogsTab />}
      {open === 'history' && <SessionLogsTab />}
    </div>
  );
  return (
    <div className="card overflow-hidden p-0">
      {MORE.map((m) => (
        <button key={m.key} type="button" onClick={() => setOpen(m.key)} className="flex w-full items-center gap-3 border-b border-[var(--border)] px-4 py-3 text-left last:border-0 hover:bg-[var(--surface-2)]">
          <div className="min-w-0 flex-1"><div className="text-sm font-medium">{m.title}</div><div className="text-xs text-[var(--text-4)]">{m.hint}</div></div>
          <span aria-hidden className="text-[var(--text-4)]">›</span>
        </button>
      ))}
    </div>
  );
}

export default function UserManagementPage() {
  const [tab, setTab] = useState<Tab>('People');
  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-semibold">People</h1><p className="text-sm text-[var(--text-4)]">Who can sign in, and what they can open.</p></div>
      <div className="flex flex-wrap gap-1 border-b border-[var(--border)]">
        {TABS.map((t) => <button key={t} onClick={() => setTab(t)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === t ? 'border-[var(--accent)] text-[var(--accent-text)]' : 'border-transparent text-[var(--text-3)] hover:text-[var(--text-2)]'}`}>{t}</button>)}
      </div>
      {tab === 'People' && <UsersTab />}
      {tab === 'Salesmen' && <SalesmanSetupPanel />}
      {tab === 'What they can open' && <PageAccessMatrix />}
      {tab === 'More' && <MoreTab />}
    </div>
  );
}
