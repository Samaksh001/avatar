import React, { useEffect, useState } from 'react';
import { aiSettingsRepo, AiSettings, AiGatewayStatus, ModelLabResult, type AiUsageReport } from '../../data/repositories/aiSettingsRepo';

function AiUsage() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState<AiUsageReport | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { aiSettingsRepo.usage(days).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(e.message || 'Could not load.')); }, [days]);
  const n = (v: number) => Math.round(v || 0).toLocaleString('en-IN');
  const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div><div className="text-sm font-semibold">Avatar AI answers</div><p className="text-[11px] text-[var(--text-4)]">Every question to the AI, with what it cost in tokens. Kept from 25 Oct 2026 onwards.</p></div>
        <select className="input w-36 text-xs" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[1, 7, 30].map((d) => <option key={d} value={d}>{d === 1 ? 'Today' : `Last ${d} days`}</option>)}</select>
      </div>
      {err && <p className="text-xs text-red-600">{err}</p>}
      {data && (
        <>
          <div className="flex flex-wrap gap-2 text-xs">
            {data.byDay.map((d) => <span key={d.day + d.role} className="rounded-full bg-[var(--surface-3)] px-3 py-1">{d.day} · {d.role}: <b>{d.answers}</b> answers · <b>{n(d.tokens)}</b> tokens</span>)}
            {!data.byDay.length && <span className="text-[var(--text-4)]">No AI questions in this period yet.</span>}
          </div>
          {data.rows.length > 0 && (
            <div className="max-h-[420px] overflow-auto rounded-lg border border-[var(--border)]">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[var(--surface-2)] text-left text-[10.5px] uppercase tracking-wide text-[var(--text-4)]"><tr>
                  <th className="px-2 py-2">When</th><th className="px-2 py-2">Who</th><th className="px-2 py-2">Question</th><th className="px-2 py-2">Looked up</th><th className="px-2 py-2">Answered by</th>
                  <th className="px-2 py-2 text-right">Tokens in</th><th className="px-2 py-2 text-right">Out</th><th className="px-2 py-2 text-right">Total</th><th className="px-2 py-2 text-right">Time</th>
                </tr></thead>
                <tbody>{data.rows.map((r) => (
                  <tr key={r.id} className="border-t border-[var(--border)] align-top">
                    <td className="whitespace-nowrap px-2 py-1.5">{when(r.at)}</td><td className="px-2 py-1.5">{r.who}</td><td className="max-w-[260px] px-2 py-1.5">{r.question}</td>
                    <td className="px-2 py-1.5 text-[var(--text-3)]">{r.tools || '—'}</td><td className="px-2 py-1.5">{r.ok ? `${r.provider} · ${r.model}` : <span className="text-red-600">failed</span>}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{n(r.prompt_tokens)}</td><td className="px-2 py-1.5 text-right tabular-nums">{n(r.completion_tokens)}</td>
                    <td className="px-2 py-1.5 text-right font-semibold tabular-nums">{n(r.total_tokens)}</td><td className="whitespace-nowrap px-2 py-1.5 text-right tabular-nums">{(r.ms / 1000).toFixed(1)} s</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}
import { useAuth } from '../../app/useAuth';


function StatusPill({ ok, label, warn }: { ok: boolean; label: string; warn?: boolean }) {
  const tone = ok
    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
    : warn
      ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
      : 'bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300';
  return <span className={`chip text-[11px] ${tone}`}>{ok ? '●' : '○'} {label}</span>;
}

export default function AiSettingsPage() {
  const { isCloud } = useAuth();
  const [form, setForm] = useState<AiSettings | null>(null);
  const [status, setStatus] = useState<AiGatewayStatus | null>(null);
  const [installed, setInstalled] = useState<boolean | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [starting, setStarting] = useState(false);

  const load = () => {
    if (isCloud) return;
    aiSettingsRepo.get()
      .then((r) => { setForm(r.settings); setStatus(r.status); setInstalled(r.installed); setLoadErr(null); })
      .catch((e) => setLoadErr(e.message === '403' ? 'Admin access required.' : (e.message || 'Failed to load AI settings')));
  };
  useEffect(load, [isCloud]); // eslint-disable-line

  if (isCloud) {
    return (
      <div className="card p-6 text-center">
        <h1 className="text-xl font-semibold">AI Settings &amp; Model Lab</h1>
        <p className="mt-2 text-sm text-[var(--text-3)]">This page configures a local Ollama install's own URL/model/timeout on this machine — it isn't available from the cloud app. The AI Command Centre still works fully with its built-in deterministic language engine either way.</p>
      </div>
    );
  }

  const patch = (p: Partial<AiSettings>) => setForm((f) => (f ? { ...f, ...p } : f));
  const save = async () => {
    if (!form) return;
    setSaving(true); setSaveMsg('');
    try {
      const r = await aiSettingsRepo.save(form);
      setForm(r.settings); setStatus(r.status); setInstalled(r.installed);
      setSaveMsg('Saved. Applies to all AI immediately — no restart needed.');
    } catch (e: any) { setSaveMsg(e.message || 'Save failed'); }
    finally { setSaving(false); }
  };
  const startAi = async () => {
    setStarting(true); setSaveMsg('');
    try {
      const r = await aiSettingsRepo.startAi();
      setSaveMsg(r.started ? 'Started local AI — refreshing status…' : (r.reason || 'Could not start local AI'));
      setTimeout(load, 2500);
    } catch (e: any) { setSaveMsg(e.message || 'Could not start local AI'); }
    finally { setStarting(false); }
  };

  if (loadErr) return <div className="card p-6 text-sm text-red-600">{loadErr}</div>;
  if (!form || !status) return <div className="p-6 text-sm text-[var(--text-4)]">Loading AI settings…</div>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">AI Settings &amp; Model Lab</h1>
        <p className="text-sm text-[var(--text-4)]">One place to configure the free local model (Ollama) that powers the Command Centre and Order Writer. It only understands phrasing and fixes typos — every number still comes from your real Tally/app data.</p>
      </div>

      <AiUsage />

      { }
      <div className="card space-y-2 p-4">
        <div className="text-sm font-semibold">Local model status</div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill ok={installed === true} warn={installed === null} label={installed ? 'Ollama installed' : 'Ollama not found'} />
          <StatusPill ok={status.reachable} label={status.reachable ? 'Server reachable' : 'Server not reachable'} />
          <StatusPill ok={status.active} warn={!status.active && status.reachable} label={status.active ? 'Active (in use)' : status.enabled ? 'Enabled but off-line' : 'Turned off'} />
          {status.reachable && <StatusPill ok={status.modelPulled === true} warn={status.modelPulled === null} label={status.modelPulled ? `Model "${status.model}" pulled` : `Model "${status.model}" not pulled`} />}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button className="btn-outline text-xs" onClick={load}>Refresh status</button>
          {!status.reachable && <button className="btn-outline text-xs" disabled={starting} onClick={startAi}>{starting ? 'Starting…' : 'Try to start local AI'}</button>}
          {status.reachable && status.models.length > 0 && <span className="text-[11px] text-[var(--text-4)]">Pulled models: {status.models.join(', ')}</span>}
        </div>
        {!status.reachable && (
          <p className="text-[11px] text-[var(--text-4)]">Not reachable is fine — the app still works fully using its built-in deterministic language engine. Install Ollama (ollama.com) and pull a model to boost free-form understanding. Nothing is sent to the cloud.</p>
        )}
      </div>

      { }
      <div className="card space-y-3 p-4">
        <div className="text-sm font-semibold">Configuration</div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="accent-[var(--accent)]" checked={form.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
          <span>Use the local model (master switch). When off, all AI falls back to the built-in engine.</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <p className="label mb-1">Model</p>
            {status.models.length > 0 ? (
              <select className="input w-full" value={form.model} onChange={(e) => patch({ model: e.target.value })}>
                {(status.models.includes(form.model) ? status.models : [form.model, ...status.models]).map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            ) : (
              <input className="input w-full" value={form.model} onChange={(e) => patch({ model: e.target.value })} placeholder="qwen2.5:7b-instruct" />
            )}
            <p className="mt-1 text-[11px] text-[var(--text-4)]">qwen2.5:7b-instruct recommended; llama3.2 is a lighter fallback.</p>
          </div>
          <div>
            <p className="label mb-1">Ollama server URL</p>
            <input className="input w-full" value={form.url} onChange={(e) => patch({ url: e.target.value })} placeholder="http://127.0.0.1:11434" />
            <p className="mt-1 text-[11px] text-[var(--text-4)]">Local by default. Point at another machine/EC2 running Ollama if desired.</p>
          </div>
          <div>
            <p className="label mb-1">Timeout (ms)</p>
            <input type="number" className="input w-full" value={form.timeoutMs} min={2000} max={120000} step={1000} onChange={(e) => patch({ timeoutMs: Number(e.target.value) })} />
            <p className="mt-1 text-[11px] text-[var(--text-4)]">First call after idle is a ~12s cold-start on a CPU box. 20000+ recommended.</p>
          </div>
          <div>
            <p className="label mb-1">Temperature ({form.temperature.toFixed(2)})</p>
            <input type="range" className="w-full accent-[var(--accent)]" min={0} max={1} step={0.05} value={form.temperature} onChange={(e) => patch({ temperature: Number(e.target.value) })} />
            <p className="mt-1 text-[11px] text-[var(--text-4)]">Keep near 0 for consistent classification/typo-fixing.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button className="btn-primary text-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save settings'}</button>
          {saveMsg && <span className="text-[11px] text-[var(--text-3)]">{saveMsg}</span>}
        </div>
      </div>

      <ModelLab defaultModel={form.model} />
    </div>
  );
}

function ModelLab({ defaultModel }: { defaultModel: string }) {
  const [prompt, setPrompt] = useState('Reply with a one-sentence confirmation that you are working.');
  const [model, setModel] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ModelLabResult | null>(null);

  const run = async () => {
    setRunning(true); setResult(null);
    try { setResult(await aiSettingsRepo.test({ prompt, model: model.trim() || undefined })); }
    catch (e: any) { setResult({ ok: false, model: model || defaultModel, error: e.message || 'Failed' }); }
    finally { setRunning(false); }
  };

  return (
    <div className="card space-y-3 p-4">
      <div>
        <div className="text-sm font-semibold">Model Lab</div>
        <p className="text-[11px] text-[var(--text-4)]">Test any prompt against the model to confirm it responds and gauge latency. This is a raw test — it does not touch your business data.</p>
      </div>
      <textarea className="input min-h-[90px] w-full font-mono text-xs" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Type a prompt to send to the model…" />
      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-56 text-xs" value={model} onChange={(e) => setModel(e.target.value)} placeholder={`Model (default: ${defaultModel})`} />
        <button className="btn-primary text-sm" disabled={running || !prompt.trim()} onClick={run}>{running ? 'Running…' : 'Run prompt'}</button>
      </div>
      {result && (
        <div className={`rounded-lg border p-3 text-xs ${result.ok ? 'border-[var(--border)]' : 'border-red-300 bg-red-50/40 dark:border-red-900/50 dark:bg-red-950/10'}`}>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-3)]">
            <span>Model: <span className="font-medium">{result.model}</span></span>
            {result.ms != null && <span>· {result.ms} ms</span>}
            {result.evalCount != null && <span>· {result.evalCount} tokens</span>}
            <span>· {result.ok ? 'OK' : 'Error'}</span>
          </div>
          {result.ok
            ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap font-mono text-xs text-[var(--text-2)]">{result.response || '(empty response)'}</pre>
            : <p className="text-red-600">{result.error}</p>}
        </div>
      )}
    </div>
  );
}
