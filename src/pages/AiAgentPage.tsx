import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import AgentChat from '../components/AgentChat';
import { agentRepo, type AiProvider } from '../data/repositories/agentRepo';
import { useAuth } from '../app/useAuth';

const ASK = [
  'Who owes us the most, and when did each of them last buy?',
  'Which Avatar items have stock but no sale in 30 days? Suggest who to push them to.',
  'Which retailers stopped buying in the last 2 months?',
  'Make a task for Ravi to push the slowest Avatar item this week, 50 points',
];
const KEY_FIELDS: { id: string; label: string; where: string }[] = [
  { id: 'nvidia', label: 'NVIDIA key (nvapi-…)', where: 'build.nvidia.com → Get API Key' },
  { id: 'groq', label: 'Groq key (gsk_…)', where: 'console.groq.com → API Keys' },
  { id: 'gemini', label: 'Gemini key (AIza…)', where: 'aistudio.google.com → Get API key' },
  { id: 'openrouter', label: 'OpenRouter key (sk-or-…)', where: 'openrouter.ai → Keys' },
  { id: 'cerebras', label: 'Cerebras key (csk-…)', where: 'cloud.cerebras.ai → API Keys' },
  { id: 'sambanova', label: 'SambaNova key', where: 'cloud.sambanova.ai → API Keys' },
  { id: 'mistral', label: 'Mistral key', where: 'console.mistral.ai → API Keys (free Experiment plan)' },
  { id: 'github', label: 'GitHub Models token (github_pat_…)', where: 'github.com → Settings → Developer settings → Fine-grained token with Models: read' },
  { id: 'cfToken', label: 'Cloudflare Workers AI token', where: 'dash.cloudflare.com → AI → Workers AI → Use REST API' },
  { id: 'cfAccount', label: 'Cloudflare account id', where: 'same page, shown next to the token' },
];

function Providers() {
  const [rows, setRows] = useState<AiProvider[]>([]);
  const [error, setError] = useState('');
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const load = () => agentRepo.providers().then((r) => { setRows(r.providers); setError(''); }).catch((e) => setError(e?.message || 'Could not load.'));
  useEffect(() => { void load(); }, []);

  async function save() {
    setBusy('save'); setNote('');
    try {
      await agentRepo.saveKeys({ nvidia: keys.nvidia, groq: keys.groq, gemini: keys.gemini, openrouter: keys.openrouter, cerebras: keys.cerebras, sambanova: keys.sambanova, mistral: keys.mistral, github: keys.github, cloudflare: { token: keys.cfToken, accountId: keys.cfAccount } });
      setKeys({}); setNote('Saved, not tested. Press Test to try it.'); await load();
    } catch (e: any) { setNote(e?.message || 'Could not save.'); }
    finally { setBusy(''); }
  }
  async function test(id: string) {
    setBusy(id); setNote('');
    try {
      const r = await agentRepo.test(id);
      setNote(r.ok ? `${id}: working (${r.model}, ${Math.round((r.ms || 0) / 100) / 10} s)` : `${id}: ${(r.tried || []).join(' · ') || 'no answer'}`);
      await load();
    } catch (e: any) { setNote(e?.message || 'Test failed.'); }
    finally { setBusy(''); }
  }

  async function remove(p: AiProvider) {
    if (!window.confirm(`Remove the saved ${p.label} key? This service stops until you add a key again.`)) return;
    setBusy(p.id); setNote('');
    try { await agentRepo.saveKeys({ remove: p.id }); setNote(`${p.label}: key removed.`); await load(); } catch (e: any) { setNote(e?.message || 'Could not remove.'); } finally { setBusy(''); }
  }

  if (error) return <div className="card p-4 text-sm text-[var(--text-4)]">{error}</div>;
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="mb-1 text-sm font-bold text-[var(--text)]">Free AI services</div>
        <p className="mb-3 text-xs text-[var(--text-4)]">Used top to bottom. When one hits its free limit or fails, the next takes over. Services marked “public data only” never get ledgers, phones or orders.</p>
        <div className="space-y-2">
          {rows.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
              <div className="min-w-0">
                <div className="text-sm font-semibold text-[var(--text)]">{p.label} {!p.private && <span className="text-xs font-normal text-[var(--text-4)]">· public data only</span>}</div>
                <div className="truncate text-xs text-[var(--text-4)]">
                  {!p.hasKey ? 'No key yet' : p.resting ? `Resting ${p.resting}s — ${p.lastError}` : p.lastError ? p.lastError : p.today ? `${p.today} answers today` : p.tested ? 'Working' : 'Saved, not tested'}
                </div>
              </div>
              {p.hasKey && <div className="flex shrink-0 gap-2">
                <button type="button" className="btn-outline text-xs" disabled={!!busy} onClick={() => test(p.id)}>{busy === p.id ? 'Wait…' : 'Test'}</button>
                {p.saved && <button type="button" className="btn-ghost text-xs" disabled={!!busy} onClick={() => remove(p)}>Remove</button>}
              </div>}
            </div>
          ))}
        </div>
        {note && <div className="mt-3 text-xs text-[var(--text-3)]">{note}</div>}
      </div>
      <div className="card p-4">
        <div className="mb-1 text-sm font-bold text-[var(--text)]">Add or replace keys</div>
        <p className="mb-3 text-xs text-[var(--text-4)]">Paste only the ones you have. They are stored on the server and never shown again. Empty boxes keep the current key. To take a key away, press Remove above.</p>
        <div className="space-y-2">
          {KEY_FIELDS.map((f) => (
            <label key={f.id} className="block">
              <span className="text-xs font-semibold text-[var(--text-3)]">{f.label}</span>
              <input type="password" autoComplete="off" className="input mt-0.5 w-full" value={keys[f.id] || ''} onChange={(e) => setKeys((k) => ({ ...k, [f.id]: e.target.value }))} placeholder={f.where} />
            </label>
          ))}
        </div>
        <button type="button" className="btn-primary mt-3 text-sm" disabled={busy === 'save' || !Object.values(keys).some((v) => v.trim())} onClick={save}>{busy === 'save' ? 'Saving…' : 'Save keys'}</button>
      </div>
    </div>
  );
}

export function AiAgentPage() {
  // A question typed in the search box (Ctrl K) is asked here once; F5 does not ask it again.
  const { state } = useLocation();
  const [ask] = useState<string | undefined>(() => (state as { ask?: string } | null)?.ask);
  useEffect(() => { if (window.history.state?.usr?.ask) window.history.replaceState({ ...window.history.state, usr: null }, ""); }, []);
  const { user } = useAuth();
  const admin = user?.role === 'Admin';
  return (
    <div className="mx-auto max-w-6xl space-y-5 p-6">
      <div>
        <h1 className="text-xl font-bold text-[var(--text)]">Avatar AI</h1>
        <p className="text-sm text-[var(--text-4)]">Ask in plain words. It checks the real figures with your own access, thinks it through, and suggests what to do. Tasks and notifications it prepares wait for your Confirm.</p>
      </div>
      <div className={admin ? 'grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]' : ''}>
        <div className="card p-4">
          <AgentChat key={ask || 'chat'} initialQuestion={ask} send={agentRepo.ask} confirm={agentRepo.confirm} storageKey="avatar.agent.pc" suggestions={ASK} placeholder="Ask about dues, sales, stock, retailers, salesmen…" />
        </div>
        {admin && <Providers />}
      </div>
    </div>
  );
}
