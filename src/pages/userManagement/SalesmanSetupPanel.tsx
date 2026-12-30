import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { SuccessTick } from '../../components/common/SuccessTick';
import { iamRepo } from '../../data/repositories/iamRepo';
import { salesService } from '../../services';
import { AnimatedNumber } from '../../components/common/AnimatedNumber';
import type { AppUser, SalesmanProfile } from '../../types/iam';


const inr = (n: number) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

const norm = (s: string) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function usernameFor(tallyName: string, taken: Set<string>) {
  const base = norm(tallyName).replace(/[^a-z0-9]+/g, '.').replace(/^\.|\.$/g, '').slice(0, 24) || 'salesman';
  if (!taken.has(base)) return base;
  for (let i = 2; i < 200; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
  return `${base}.${Date.now().toString().slice(-4)}`;
}

export default function SalesmanSetupPanel() {
  const { firm, range, companies } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [nonce, setNonce] = useState(0);

  const { data: report, loading, error, reload } = useAsync(
    () => salesService.report(firm, range, 'salesmen', 'net', ''),
    [firm, range],
  );
  const { data: users, reload: reloadUsers } = useAsync(() => iamRepo.users().catch(() => [] as AppUser[]), [nonce]);
  const { data: profiles, reload: reloadProfiles } = useAsync(() => iamRepo.salesmanProfiles().catch(() => [] as SalesmanProfile[]), [nonce]);

  const seniors = (users || []).filter((u) => u.role === 'Senior Salesman' && u.active);

  const linkedBy = useMemo(() => {
    const map = new Map<string, SalesmanProfile>();
    for (const p of profiles || []) {
      for (const key of [p.salesmanName, p.linkedTallyName, p.linkedLedgerGroup, p.linkedRoute]) {
        if (key) map.set(norm(key), p);
      }
    }
    return map;
  }, [profiles]);

  const userById = useMemo(() => new Map((users || []).map((u) => [u.id, u])), [users]);

  const rows = useMemo(() => {
    const raw = (report?.rows || []) as { name: string; amount: number }[];
    return raw
      .filter((r) => r.name && norm(r.name) !== '(unassigned)' && norm(r.name) !== '(none)')
      .map((r) => {
        const profile = linkedBy.get(norm(r.name)) || null;
        return { tallyName: r.name, amount: Number(r.amount) || 0, profile, user: profile ? userById.get(profile.userId) || null : null };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [report, linkedBy, userById]);

  const unlinked = rows.filter((r) => !r.profile).length;
  const refresh = () => { setNonce((n) => n + 1); reloadUsers(); reloadProfiles(); };

  const createAndLink = async (tallyName: string) => {
    setBusy(tallyName); setMsg(null);
    try {
      const taken = new Set((users || []).map((u) => String(u.username || '').toLowerCase()));
      const username = usernameFor(tallyName, taken);
      const firmAccess = firm === '__combined__' ? companies.filter((c) => c.key !== '__combined__').map((c) => c.key) : [firm];
      const created = await iamRepo.createUser({
        name: tallyName, username, password: `Avatar@${Math.floor(1000 + Math.random() * 9000)}`,
        role: 'Salesman', active: true, firmAccess, email: '', mobile: '',
      });
      if (!created?.ok || !created.id) throw new Error(created?.error || 'Could not create the account');
      await iamRepo.saveSalesmanProfile({
        userId: created.id, salesmanName: tallyName, linkedTallyName: tallyName,
        firmAccess, active: true,
      });
      setMsg({ tone: 'ok', text: `Created ${tallyName} — username "${username}". Set their password from the People tab before handing it over.` });
      refresh();
    } catch (e: any) {
      setMsg({ tone: 'bad', text: e?.message || `Could not set up ${tallyName}` });
    } finally { setBusy(null); }
  };

  const setSenior = async (profile: SalesmanProfile, seniorId: string) => {
    setBusy(`senior-${profile.userId}`); setMsg(null);
    try {
      await iamRepo.saveSalesmanProfile({ ...profile, seniorSalesmanId: seniorId ? Number(seniorId) : null });
      if (seniorId) await iamRepo.setSeniorMapping(Number(seniorId), profile.userId);
      else for (const s of seniors) await iamRepo.removeSeniorMapping(s.id, profile.userId).catch(() => undefined);
      setMsg({ tone: 'ok', text: seniorId ? 'Group updated.' : 'Removed from their group.' });
      refresh();
    } catch (e: any) {
      setMsg({ tone: 'bad', text: e?.message || 'Could not change the group' });
    } finally { setBusy(null); }
  };

  if (loading) return <Loading label="Reading salesman names from your sales…" />;
  if (error) return <ErrorState error={error} onRetry={reload} />;

  return (
    <div className="space-y-4">
      <div className="rounded-[var(--r-lg)] border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <h3 className="text-[length:var(--t-md)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>Salesmen in your sales data</h3>
        <p className="mt-1 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
          These are the salesman names Tally has against real sales for the selected firm and period. A name here is not yet a login —
          create one and it links automatically, so their sales, targets, retailers and tasks all resolve to the same person.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
            <b className="text-[length:var(--t-lg)]" style={{ color: 'var(--text)' }}><AnimatedNumber value={rows.length} /></b> with sales
          </span>
          <span className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
            <b className="text-[length:var(--t-lg)]" style={{ color: unlinked ? 'var(--warn)' : 'var(--ok)' }}><AnimatedNumber value={unlinked} /></b> without a login
          </span>
          <span className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
            <b className="text-[length:var(--t-lg)]" style={{ color: 'var(--text)' }}><AnimatedNumber value={seniors.length} /></b> senior salesmen to group under
          </span>
        </div>
      </div>

      {msg && (
        <div className="flex items-start gap-2 rounded-[var(--r-lg)] border px-3.5 py-2.5 text-[length:var(--t-sm)]"
          style={msg.tone === 'ok'
            ? { borderColor: 'var(--ok-line)', background: 'var(--ok-bg)', color: 'var(--text-2)' }
            : { borderColor: 'var(--bad-line)', background: 'var(--bad-bg)', color: 'var(--text-2)' }}>
          {msg.tone === 'ok' ? <SuccessTick size={18} /> : null}
          <span>{msg.text}</span>
        </div>
      )}

      {rows.length === 0 && (
        <div className="rounded-[var(--r-lg)] border p-8 text-center" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <p className="font-semibold" style={{ color: 'var(--text-2)' }}>No salesman names in this period’s sales</p>
          <p className="mt-1 text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>
            Pick longer dates at the top of the Sales Report and come back here, or check that your Tally ledgers carry a salesman against them.
          </p>
        </div>
      )}

      {rows.length > 0 && (
        <div className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
          <table className="w-full text-[length:var(--t-sm)]">
            <thead>
              <tr className="border-b text-left" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)', color: 'var(--text-4)' }}>
                <th className="px-3 py-2 font-semibold">Salesman (as Tally spells it)</th>
                <th className="px-3 py-2 text-right font-semibold">Sales</th>
                <th className="px-3 py-2 font-semibold">Login</th>
                <th className="px-3 py-2 font-semibold">Group (senior salesman)</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.tallyName} className="enter row-live border-b last:border-0"
                  style={{ borderColor: 'var(--border-soft)', ['--enter-i' as any]: Math.min(i, 12) }}>
                  <td className="px-3 py-2.5 font-medium" style={{ color: 'var(--text)' }}>{r.tallyName}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums" style={{ color: 'var(--text-2)' }}>{inr(r.amount)}</td>
                  <td className="px-3 py-2.5">
                    {r.user ? (
                      <span className="inline-flex items-center gap-1.5" style={{ color: 'var(--ok)' }}>
                        <SuccessTick size={15} /> {r.user.username || r.user.name}
                      </span>
                    ) : (
                      <button className="btn-primary text-xs" disabled={busy === r.tallyName}
                        onClick={() => createAndLink(r.tallyName)}>
                        {busy === r.tallyName ? 'Creating…' : 'Create login & link'}
                      </button>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    {r.profile ? (
                      <select className="input text-xs" disabled={busy === `senior-${r.profile.userId}`}
                        value={r.profile.seniorSalesmanId ? String(r.profile.seniorSalesmanId) : ''}
                        onChange={(e) => setSenior(r.profile!, e.target.value)}>
                        <option value="">— no group —</option>
                        {seniors.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    ) : (
                      <span className="text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>create a login first</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {seniors.length === 0 && rows.length > 0 && (
        <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>
          To group salesmen under someone, first create a user with the role <b>Senior Salesman</b> on the People tab — they will then
          appear in every dropdown above.
        </p>
      )}
    </div>
  );
}
