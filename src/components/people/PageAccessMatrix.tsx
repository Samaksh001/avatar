import React, { useEffect, useMemo, useState } from 'react';
import { iamRepo } from '../../data/repositories/iamRepo';
import { NAV, setPageAccessOverrides, roleCanOpen, type NavItem } from '../../app/nav';
import type { Role } from '../../types/iam';

const EDITABLE_ROLES: Role[] = ['Salesman', 'Senior Salesman', 'Accountant', 'Dispatcher'];

export function PageAccessMatrix({ isCloud = false }: { isCloud?: boolean }) {
  const [rows, setRows] = useState<{ role: Role; paths: Record<string, boolean> }[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workspace, setWorkspace] = useState<string>('all');
  const [search, setSearch] = useState('');

  const load = () => {
    iamRepo.pageAccess()
      .then((res) => {
        const list = (res || []) as any[];
        setRows(list as any);
        setPageAccessOverrides(Object.fromEntries(list.map((row) => [row.role, row.paths || {}])));
      })
      .catch((e) => setError(String(e?.message || e)));
  };
  useEffect(load, []);

  const byRole = useMemo(() => {
    const map: Record<string, Record<string, boolean>> = {};
    for (const row of rows || []) map[row.role] = row.paths || {};
    return map;
  }, [rows]);

  const sections = useMemo(() => NAV
    .map((section) => ({
      title: section.title,
      items: section.items.filter((item) => (isCloud ? !item.cloudHidden : true))
        .filter((item) => !search.trim() || item.label.toLowerCase().includes(search.trim().toLowerCase()) || item.to.includes(search.trim())),
    }))
    .filter((section) => section.items.length > 0)
    .filter((section) => workspace === 'all' || section.title === workspace),
  [isCloud, search, workspace]);

  const set = async (role: Role, item: NavItem, value: boolean | null) => {
    setSaving(role + item.to);
    setError(null);
    try {
      const res = await iamRepo.updateRolePageAccess(role, { [item.to]: value });
      if ((res as any)?.ok === false) setError(String((res as any).error || 'Could not save'));
      load();
    } catch (e: any) { setError(String(e?.message || e)); }
    finally { setSaving(null); }
  };

  if (error && !rows) return <p className="card p-4 text-sm" style={{ color: 'var(--bad)' }}>{error}</p>;
  if (!rows) return <p className="card p-4 text-sm text-[var(--text-4)]">Reading page access…</p>;

  const totalPages = sections.reduce((sum, section) => sum + section.items.length, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input text-sm" value={workspace} onChange={(e) => setWorkspace(e.target.value)}>
          <option value="all">Every workspace</option>
          {NAV.map((section) => <option key={section.title} value={section.title}>{section.title}</option>)}
        </select>
        <input className="input text-sm" placeholder="Search a page…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <span className="text-xs text-[var(--text-4)]">{totalPages} pages · {EDITABLE_ROLES.length} designations</span>
      </div>

      {error && <p className="text-xs" style={{ color: 'var(--bad)' }}>{error}</p>}

      <div className="card overflow-hidden p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-y border-[var(--border)] bg-[var(--surface-2)] text-left uppercase tracking-wide text-[var(--text-3)]">
                <th className="px-3 py-2">Page</th>
                {EDITABLE_ROLES.map((role) => <th key={role} className="px-2 py-2 text-center">{role}</th>)}
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => (
                <React.Fragment key={section.title}>
                  <tr className="bg-[var(--surface-2)]">
                    <td className="px-3 py-1.5 font-semibold text-[var(--text-2)]" colSpan={EDITABLE_ROLES.length + 1}>{section.title}</td>
                  </tr>
                  {section.items.map((item) => (
                    <tr key={item.to} className="border-b border-[var(--border)] last:border-0">
                      <td className="px-3 py-1.5">
                        <span className="font-medium text-[var(--text)]">{item.label}</span>
                        <span className="ml-2 text-[11px] text-[var(--text-4)]">{item.to}</span>
                      </td>
                      {EDITABLE_ROLES.map((role) => {
                        const override = byRole[role]?.[item.to];
                        const effective = roleCanOpen(role, item);
                        const isDefault = typeof override !== 'boolean';
                        return (
                          <td key={role} className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              disabled={saving === role + item.to}
                              title={isDefault ? `Default for a ${role}: ${effective ? 'can open' : 'cannot open'}. Click to set explicitly.` : `Set to ${override ? 'can open' : 'cannot open'}. Click to cycle.`}
                              onClick={() => set(role, item, isDefault ? !effective : (override ? false : null))}
                              className={`rounded px-2 py-0.5 text-[11px] font-medium ${
                                isDefault
                                  ? 'text-[var(--text-4)] hover:bg-[var(--surface-2)]'
                                  : override
                                    ? 'bg-[color-mix(in_srgb,var(--good)_18%,transparent)] text-[var(--good)]'
                                    : 'bg-[color-mix(in_srgb,var(--bad)_18%,transparent)] text-[var(--bad)]'}`}
                            >
                              {isDefault ? (effective ? 'default · yes' : 'default · no') : (override ? 'yes' : 'no')}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-[var(--text-4)]">
        Admin is not listed: an Admin always sees every page, the same rule the capability matrix already follows so nobody can lock themselves out.
        A cell cycles default, then the opposite of the default, then back. This controls the menu and what a designation is told it can open.
        What a page's data allows is still the capability matrix, which is enforced on every request.
      </p>
    </div>
  );
}
