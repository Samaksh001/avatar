import React, { useMemo, useState } from 'react';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { Loading, ErrorState } from '../../components/common/States';
import { PageHeader } from '../../components/filters/Filters';
import { IconAlert, IconArrow, IconClock, IconShield } from '../../components/ui/Icons';
import {
  formulaLifecycleRepo, FORMULA_SYSTEMS, SHARED_WEIGHT_SYSTEMS,
  type FormulaSystem, type FormulaVersion, type FormulaDraft,
} from '../../data/repositories/formulaLifecycleRepo';


const SYSTEM_COPY: Record<FormulaSystem, string> = {
  risk: 'How risky an account looks — drives the risk score on Retailer 360.',
  opportunity: 'How much headroom an account has — drives the opportunity score.',
  credit: 'How the credit limit is derived for an account.',
  prestige: 'Tier definitions and the score components behind retailer tiering.',
};

function Card({ title, sub, right, children }: { title: string; sub?: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
      <div className="flex flex-wrap items-center gap-2 border-b px-[var(--card-p)] py-3" style={{ borderColor: 'var(--border-soft)' }}>
        <h3 className="text-[length:var(--t-md)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>{title}</h3>
        {sub && <span className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>{sub}</span>}
        {right && <span className="ml-auto">{right}</span>}
      </div>
      <div className="p-[var(--card-p)]">{children}</div>
    </section>
  );
}

function isFlatNumeric(value: any) {
  return value && typeof value === 'object' && !Array.isArray(value)
    && Object.values(value).every((v) => typeof v === 'number' || v === null);
}

export function FormulaRawEditor({ embedded = false, firm: firmProp }: { embedded?: boolean; firm?: string }) {
  const { firm: appFirm } = useApp();
  const firm = firmProp || appFirm;
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin';
  const [system, setSystem] = useState<FormulaSystem>('credit');
  const [draftText, setDraftText] = useState('');
  const [weights, setWeights] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'bad'; text: string } | null>(null);
  const [previewResult, setPreviewResult] = useState<any>(null);

  const combined = firm === '__combined__';

  const { data: active, loading: la, error: ea, reload: reloadActive } = useAsync(
    () => (combined ? Promise.resolve(null) : formulaLifecycleRepo.active(system, firm)),
    [system, firm, combined],
  );
  const { data: draft, reload: reloadDraft } = useAsync(
    () => (combined
      ? Promise.resolve({ ok: false, draft: null as FormulaDraft | null })
      : formulaLifecycleRepo.draft(system, firm).catch(() => ({ ok: false, draft: null as FormulaDraft | null }))),
    [system, firm, combined],
  );
  const emptyHistory = { ok: false, rows: [] as FormulaVersion[], tiers: [] as FormulaVersion[], components: [] as FormulaVersion[] };
  const { data: history, reload: reloadHistory } = useAsync(
    () => (combined ? Promise.resolve(emptyHistory) : formulaLifecycleRepo.history(system, { firm, limit: 20 }).catch(() => emptyHistory)),
    [system, firm, combined],
  );

  const activeValue = active?.active;
  const flat = isFlatNumeric(activeValue);

  React.useEffect(() => {
    const seed = draft?.draft?.payload ?? activeValue;
    if (seed == null) return;
    if (isFlatNumeric(seed)) {
      setWeights(Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, String(v ?? '')])));
      setDraftText('');
    } else {
      setDraftText(JSON.stringify(seed, null, 2));
      setWeights({});
    }
    setPreviewResult(null);
  }, [draft?.draft, activeValue, system]);

  const payload = useMemo(() => {
    if (flat) {
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(weights)) { const n = Number(v); if (v !== '' && Number.isFinite(n)) out[k] = n; }
      return out;
    }
    try { return JSON.parse(draftText); } catch { return null; }
  }, [flat, weights, draftText]);
  const payloadValid = payload != null && typeof payload === 'object';

  const run = async (label: string, fn: () => Promise<any>) => {
    setBusy(true); setMsg(null);
    try {
      const result = await fn();
      if (result && result.ok === false) setMsg({ tone: 'bad', text: result.error || `${label} failed.` });
      else { setMsg({ tone: 'ok', text: `${label} succeeded.` }); reloadActive(); reloadDraft(); reloadHistory(); }
      return result;
    } catch (e: any) { setMsg({ tone: 'bad', text: e?.message || `${label} failed.` }); return null; }
    finally { setBusy(false); }
  };

  const versions: FormulaVersion[] = (history?.rows || history?.tiers || history?.components || []) as FormulaVersion[];

  return (
    <div className="space-y-4">
      {!embedded && <PageHeader
        title="Formula Governance"
        subtitle="Draft, preview, publish and roll back the formulas behind risk, opportunity, credit limits and retailer tiers."
      />}

      <div className="flex flex-wrap gap-1 rounded-[var(--r-pill)] p-1" style={{ background: 'var(--surface-3)' }}>
        {FORMULA_SYSTEMS.map((s) => (
          <button key={s} onClick={() => { setSystem(s); setMsg(null); }}
            className="whitespace-nowrap rounded-[var(--r-pill)] px-3.5 py-1.5 text-[length:var(--t-sm)] font-semibold capitalize transition-colors"
            style={system === s ? { background: 'var(--surface)', color: 'var(--accent-text)', boxShadow: 'var(--sh-1)' } : { color: 'var(--text-3)' }}>
            {s}
          </button>
        ))}
      </div>
      <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{SYSTEM_COPY[system]}</p>

      { }
      {SHARED_WEIGHT_SYSTEMS.includes(system) && (
        <div className="flex items-start gap-2.5 rounded-[var(--r-lg)] border px-3.5 py-2.5 text-[length:var(--t-sm)]"
          style={{ borderColor: 'var(--info-line)', background: 'var(--info-bg)', color: 'var(--text-2)' }}>
          <IconAlert width={16} height={16} className="mt-0.5 shrink-0" />
          <span>Risk, Opportunity and Credit are three views of <b>one shared set of weights</b>, not three separate configs. There is a single draft across all three, and publishing from any of them publishes the same change.</span>
        </div>
      )}

      {msg && (
        <div className="rounded-[var(--r-lg)] border px-3.5 py-2.5 text-[length:var(--t-sm)]"
          style={msg.tone === 'ok'
            ? { borderColor: 'var(--ok-line)', background: 'var(--ok-bg)', color: 'var(--ok)' }
            : { borderColor: 'var(--bad-line)', background: 'var(--bad-bg)', color: 'var(--bad)' }}>
          {msg.text}
        </div>
      )}

      {combined && (
        <div className="flex items-start gap-2.5 rounded-[var(--r-lg)] border px-3.5 py-2.5 text-[length:var(--t-sm)]"
          style={{ borderColor: 'var(--warn-line)', background: 'var(--warn-bg)', color: 'var(--text-2)' }}>
          <IconAlert width={16} height={16} className="mt-0.5 shrink-0" />
          <span>Pick a single firm above. A formula belongs to one company's store, so there is nothing to show &mdash; and nothing safe to publish &mdash; while every firm is combined.</span>
        </div>
      )}

      {!combined && la && <Loading />}
      {!combined && ea && <ErrorState error={ea} onRetry={reloadActive} />}

      {!combined && !la && !ea && (
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Card title="Live now" sub={system === 'prestige' ? firm : 'global'}>
            {activeValue == null
              ? <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>Nothing published yet.</p>
              : flat
                ? <div className="space-y-1.5">
                  {Object.entries(activeValue as Record<string, number>).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3 border-b py-1.5 last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                      <span className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{k}</span>
                      <span className="text-[length:var(--t-sm)] font-semibold tabular-nums" style={{ color: 'var(--text)' }}>{String(v)}</span>
                    </div>
                  ))}
                </div>
                : <pre className="max-h-[320px] overflow-auto rounded-[var(--r-md)] p-3 text-[length:var(--t-tiny)]" style={{ background: 'var(--surface-inset)', color: 'var(--text-2)' }}>{JSON.stringify(activeValue, null, 2)}</pre>}
          </Card>

          <Card title="Draft" sub={draft?.draft ? 'unpublished changes exist' : 'no open draft'}
            right={draft?.draft
              ? <button className="btn-outline text-xs" disabled={busy} onClick={() => run('Discard draft', () => formulaLifecycleRepo.discardDraft(system, firm))}>Discard</button>
              : undefined}>
            {flat
              ? <div className="space-y-1.5">
                {Object.keys(weights).length === 0 && <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>Nothing to edit.</p>}
                {Object.entries(weights).map(([k, v]) => (
                  <label key={k} className="flex items-center justify-between gap-3 border-b py-1.5 last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                    <span className="min-w-0 flex-1 truncate text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>{k}</span>
                    <input type="number" step="any" value={v} onChange={(e) => setWeights((w) => ({ ...w, [k]: e.target.value }))}
                      className="w-28 rounded-[var(--r-md)] border px-2 py-1 text-right text-[length:var(--t-sm)] tabular-nums outline-none"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }} />
                  </label>
                ))}
              </div>
              : <>
                <textarea value={draftText} onChange={(e) => setDraftText(e.target.value)} spellCheck={false} rows={14}
                  className="w-full rounded-[var(--r-md)] border p-3 font-mono text-[length:var(--t-tiny)] outline-none"
                  style={{ borderColor: payloadValid ? 'var(--border)' : 'var(--bad-line)', background: 'var(--surface-inset)', color: 'var(--text)' }} />
                {!payloadValid && <p className="mt-1 text-[length:var(--t-tiny)]" style={{ color: 'var(--bad)' }}>Not valid JSON — fix it before saving or publishing.</p>}
              </>}

            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this change? (recorded in history)"
              className="mt-3 w-full rounded-[var(--r-md)] border px-2.5 py-1.5 text-[length:var(--t-sm)] outline-none"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }} />

            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-outline text-xs" disabled={busy || !payloadValid}
                onClick={() => run('Save draft', () => formulaLifecycleRepo.saveDraft(system, payload, { firm, note: note || undefined }))}>Save draft</button>
              <button className="btn-outline text-xs" disabled={busy || !payloadValid}
                onClick={async () => { const r = await run('Preview', () => formulaLifecycleRepo.preview(system, payload, firm)); if (r) setPreviewResult(r); }}>Preview impact</button>
              { }
              {isAdmin ? (
                <button className="btn-primary text-xs" disabled={busy || !payloadValid}
                  onClick={() => { if (window.confirm(`Publish the ${system} formula? This changes live scores and limits for every retailer in scope.`)) run('Publish', () => formulaLifecycleRepo.publish(system, { payload, firm, note: note || undefined })); }}>
                  Publish
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>
                  <IconShield width={13} height={13} /> Publishing is Admin-only
                </span>
              )}
            </div>
          </Card>
        </div>
      )}

      {previewResult && (
        <Card title="Preview" sub="computed against live data — nothing was saved">
          <pre className="max-h-[360px] overflow-auto rounded-[var(--r-md)] p-3 text-[length:var(--t-tiny)]" style={{ background: 'var(--surface-inset)', color: 'var(--text-2)' }}>{JSON.stringify(previewResult, null, 2)}</pre>
        </Card>
      )}

      {!combined && <Card title="Version history" sub={`${versions.length} published version${versions.length === 1 ? '' : 's'}`}>
        {versions.length === 0
          ? <p className="text-[length:var(--t-sm)]" style={{ color: 'var(--text-4)' }}>No published versions yet.</p>
          : <div>
            {versions.map((v) => (
              <div key={v.id} className="flex flex-wrap items-center gap-3 border-b py-2.5 last:border-0" style={{ borderColor: 'var(--border-soft)' }}>
                <IconClock width={14} height={14} style={{ color: 'var(--text-4)' }} />
                <span className="min-w-0 flex-1">
                  <b className="block text-[length:var(--t-sm)] font-semibold" style={{ color: 'var(--text)' }}>#{v.id} · {v.author || 'unknown'}</b>
                  <small className="block truncate text-[length:var(--t-tiny)]" style={{ color: 'var(--text-4)' }}>{v.note || 'No note'} · {v.createdAt}</small>
                </span>
                {isAdmin && (
                  <button className="btn-outline shrink-0 text-xs" disabled={busy}
                    onClick={() => { if (window.confirm(`Roll back to version #${v.id}? This immediately replaces the live ${system} formula.`)) run('Rollback', () => formulaLifecycleRepo.rollback(system, v.id, { firm, part: system === 'prestige' ? (history?.components?.some((c: FormulaVersion) => c.id === v.id) ? 'components' : 'tiers') : undefined })); }}>
                    Roll back<IconArrow width={13} height={13} />
                  </button>
                )}
              </div>
            ))}
          </div>}
      </Card>}
    </div>
  );
}
