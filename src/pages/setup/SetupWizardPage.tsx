import React, { useEffect, useState } from 'react';
import { AppMark, AppName } from '../../components/brand/AppMark';
import { companyRepo } from '../../data/repositories/companyRepo';
import { systemRepo } from '../../data/repositories/systemRepo';
import { syncControlRepo } from '../../data/repositories/syncControlRepo';
import DownloadSyncCard from '../avatarSync/DownloadSyncCard';
import { IconDB, IconRefresh, IconAlert } from '../../components/ui/Icons';

function IconCheckMark({ width = 12, height = 12 }: { width?: number; height?: number }) {
  return (
    <svg width={width} height={height} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  );
}


type StepId = 'welcome' | 'tally' | 'data' | 'bi' | 'public' | 'finish';
const STEPS: { id: StepId; label: string }[] = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'tally', label: 'Tally' },
  { id: 'data', label: 'Data folder' },
  { id: 'bi', label: 'Sync program' },
  { id: 'public', label: 'Web address' },
  { id: 'finish', label: 'Bring in your data' },
];

/** The step, what was typed and what was checked, kept in this tab so a refresh does not lose them. */
const KEEP_KEY = 'avatar.setup';
type Check = 'ok' | 'bad' | 'pending' | 'unknown';
const kept: Record<string, any> = (() => { try { return JSON.parse(sessionStorage.getItem(KEEP_KEY) || '{}') || {}; } catch { return {}; } })();
function useKept<T>(name: string, first: T) {
  const [value, setValue] = useState<T>(name in kept ? kept[name] : first);
  useEffect(() => { kept[name] = value === 'pending' ? 'unknown' : value; try { sessionStorage.setItem(KEEP_KEY, JSON.stringify(kept)); } catch { /* private window */ } }, [name, value]);
  return [value, setValue] as const;
}

function StatusPill({ state, okLabel, badLabel, pendingLabel }: { state: 'ok' | 'bad' | 'pending' | 'unknown'; okLabel: string; badLabel: string; pendingLabel?: string }) {
  if (state === 'pending') return <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-3)] px-2 py-0.5 text-xs text-[var(--text-3)]">{pendingLabel || 'Checking…'}</span>;
  if (state === 'ok') return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"><IconCheckMark width={12} height={12} /> {okLabel}</span>;
  if (state === 'bad') return <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300"><IconAlert width={12} height={12} /> {badLabel}</span>;
  return <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-3)] px-2 py-0.5 text-xs text-[var(--text-4)]">Not checked yet</span>;
}

export function SetupWizardPage({ onDone }: { onDone: () => void }) {
  const [stepIdx, setStepIdx] = useKept('step', 0);
  const step = STEPS[stepIdx];

  const [tallyIp, setTallyIp] = useKept('tallyIp', 'localhost');
  const [tallyPort, setTallyPort] = useKept('tallyPort', '9000');
  const [tallyState, setTallyState] = useKept<Check>('tally', 'unknown');
  const [tallyMsg, setTallyMsg] = useState<string | null>(null);
  const testTally = async () => {
    if (!/^\d{1,5}$/.test(tallyPort.trim()) || +tallyPort < 1 || +tallyPort > 65535) { setTallyState('bad'); setTallyMsg('The Tally port is a number, normally 9000.'); return; }
    setTallyState('pending'); setTallyMsg(null);
    try {
      const { status, body } = await syncControlRepo.testTally(tallyIp, Number(tallyPort), '');
      if (status < 300 && body.ok !== false) { setTallyState('ok'); setTallyMsg(body.message || 'Tally answers.'); }
      else if (body.bridgeStopped && /^\s*(localhost|127\.0\.0\.1|\[?::1\]?)?\s*$/i.test(tallyIp)) { setTallyState('bad'); setTallyMsg('Avatar Sync is not running on this PC. Do step 4 first, then test again.'); }
      else { setTallyState('bad'); setTallyMsg(body.error || 'Tally did not answer. Open TallyPrime with your company, and check that port 9000 is on.'); }
    } catch (e: any) { setTallyState('bad'); setTallyMsg(String(e?.message || e)); }
  };

  const [dataPath, setDataPath] = useState('');
  // Start with the folder in use now, so pressing Save never swaps a right folder for another one.
  useEffect(() => { companyRepo.settings().then((s: any) => { setDataPath((now) => now || s?.dataPath || ''); setPublicUrl((now) => now || s?.publicAppUrl || ''); }).catch(() => {}); }, []); // eslint-disable-line
  const [dataState, setDataState] = useKept<Check>('data', 'unknown');
  const [dataMsg, setDataMsg] = useState<string | null>(null);
  const [freeSpaceGb, setFreeSpaceGb] = useState<number | null>(null);
  const checkData = async () => {
    setDataState('pending'); setDataMsg(null);
    try {
      const r = await systemRepo.checkDataPath(dataPath);
      setFreeSpaceGb(r.freeSpaceGb);
      if (r.ok && r.writable) {
        if (r.hasBooks === false && !window.confirm('There are no company books in this folder yet. Use it anyway?')) { setDataState('bad'); setDataMsg('Not saved. Pick the folder that has your company books.'); return; }
        await companyRepo.saveSettings({ dataPath, confirmDataPath: true });
        setDataState('ok'); setDataMsg(r.hasBooks === false ? 'Saved. Your books come here after the first sync.' : 'Saved. Your company books are here.');
      }
      else { setDataState('bad'); setDataMsg(r.error || 'The app cannot write in this folder.'); }
    } catch (e: any) { setDataState('bad'); setDataMsg(String(e?.message || e)); }
  };

  const [bridgeState, setBridgeState] = useState<'ok' | 'bad' | 'pending' | 'unknown'>('unknown');
  const [bridgeMsg, setBridgeMsg] = useState<string | null>(null);
  const [canStart, setCanStart] = useState(false);
  const refreshBridge = async () => {
    setBridgeState('pending');
    try {
      const status = await systemRepo.status();
      setCanStart(!!status.bridge?.launcherConfigured && !status.bridge?.running);
      if (status.bridge?.running) { setBridgeState('ok'); setBridgeMsg(`Running (v${status.bridge.version || '?'}).`); }
      else { setBridgeState('bad'); setBridgeMsg(status.bridge?.launcherConfigured ? 'It is on this PC but not running yet. Press Start.' : 'The app does not know where this program is on this PC. Open it yourself and press Refresh, or set its folder later in System & Startup.'); }
    } catch (e: any) { setBridgeState('bad'); setBridgeMsg(String(e?.message || e)); }
  };
  const launchBridge = async () => {
    setBridgeState('pending');
    setBridgeMsg('Starting…');
    try {
      const r = await systemRepo.startBridge();
      if (!r.started && !r.alreadyRunning) { setBridgeState('bad'); setBridgeMsg(r.reason || 'It could not be started. Open it yourself, then press Refresh.'); return; }
      setTimeout(refreshBridge, 3000);
    } catch (e: any) { setBridgeState('bad'); setBridgeMsg(String(e?.message || e)); }
  };
  useEffect(() => { if (step.id === 'bi') refreshBridge(); }, [step.id]); // eslint-disable-line

  const [publicUrl, setPublicUrl] = useState('');
  const [publicState, setPublicState] = useKept<Check>('public', 'unknown');
  const [publicMsg, setPublicMsg] = useState<string | null>(null);
  const [publicWarning, setPublicWarning] = useState<string | null>(null);
  const checkPublicUrl = async () => {
    if (!publicUrl.trim()) { setPublicState('unknown'); setPublicMsg('Skipped. Links to shops cannot be sent until you add it in Settings.'); return; }
    setPublicState('pending'); setPublicMsg(null); setPublicWarning(null);
    try {
      const r = await systemRepo.checkPublicUrl(publicUrl.trim());
      if (r.ok) {
        await companyRepo.saveSettings({ publicAppUrl: publicUrl.trim() });
        setPublicState('ok'); setPublicMsg(r.reachable === false ? 'Saved, but nothing answered at this address yet. Check it again when it is set up.' : 'Saved. The address answers.');
        setPublicWarning(r.warning || null);
      } else { setPublicState('bad'); setPublicMsg(r.error || 'This address does not look right.'); }
    } catch (e: any) { setPublicState('bad'); setPublicMsg(String(e?.message || e)); }
  };

  const [finishing, setFinishing] = useState(false);
  const finish = async () => {
    setFinishing(true);
    try { await systemRepo.setupComplete(); sessionStorage.removeItem(KEEP_KEY); onDone(); }
    finally { setFinishing(false); }
  };

  const next = () => setStepIdx((i) => Math.min(STEPS.length - 1, i + 1));
  const back = () => setStepIdx((i) => Math.max(0, i - 1));

  return (
    <div className="grid min-h-screen place-items-center bg-[var(--bg)] p-6">
      <div className="card w-full max-w-2xl p-8">
        <div className="mb-5 flex items-center gap-3">
          <AppMark className="h-11 w-11 rounded-xl text-lg" />
          <div>
            <h1 className="text-lg font-bold text-[var(--text)]">Set up <AppName /></h1>
            <p className="text-sm text-[var(--text-4)]">Step {stepIdx + 1} of {STEPS.length}: {step.label}</p>
          </div>
        </div>

        <div className="mb-6 flex gap-1">
          {STEPS.map((s, i) => (
            <div key={s.id} className={`h-1.5 flex-1 rounded-full ${i <= stepIdx ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]'}`} />
          ))}
        </div>

        {step.id === 'welcome' && (
          <div>
            <p className="text-sm text-[var(--text-2)]">
              This takes about five minutes. We check Tally, the folder for your books, the small sync program
              that brings Tally data in, and the web address shops will use. You can skip a step and do it later in Settings.
            </p>
            <p className="mt-3 text-sm text-[var(--text-2)]">
              You have set your own password already. Everybody needs their own login: after this, add your staff on the People page.
            </p>
          </div>
        )}

        {step.id === 'tally' && (
          <div>
            <label className="label">PC that has Tally (localhost means this PC)</label>
            <input className="input mt-1 w-full" value={tallyIp} onChange={(e) => setTallyIp(e.target.value)} />
            <label className="label mt-3">Tally port</label>
            <input className="input mt-1 w-full" value={tallyPort} onChange={(e) => setTallyPort(e.target.value)} />
            <div className="mt-3 flex items-center gap-2">
              <button className="btn-primary text-sm" onClick={testTally} disabled={tallyState === 'pending'}>{tallyState === 'pending' ? 'Testing…' : 'Test connection'}</button>
              <StatusPill state={tallyState} okLabel="Tally answers" badLabel="No answer" />
            </div>
            {tallyMsg && <p className="mt-2 text-sm text-[var(--text-3)]">{tallyMsg}</p>}
            <p className="mt-3 text-xs text-[var(--text-4)]">Open TallyPrime with your company first. In Tally press F1, Settings, Connectivity, and let it act as Both on port 9000. The test needs Avatar Sync running (step 4).</p>
          </div>
        )}

        {step.id === 'data' && (
          <div>
            <label className="label">Folder for your company books</label>
            <div className="mt-1 flex items-center gap-2">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-3)] text-[var(--text-3)]"><IconDB width={16} height={16} /></span>
              <input className="input flex-1 font-mono text-xs" value={dataPath} onChange={(e) => setDataPath(e.target.value)} />
            </div>
            <div className="mt-3 flex items-center gap-2">
              <button className="btn-primary text-sm" onClick={checkData} disabled={dataState === 'pending' || !dataPath.trim()}>{dataState === 'pending' ? 'Checking…' : 'Check and save'}</button>
              <StatusPill state={dataState} okLabel="Saved" badLabel="Not saved" />
              {freeSpaceGb != null && <span className="text-xs text-[var(--text-4)]">{freeSpaceGb} GB free</span>}
            </div>
            {dataMsg && <p className="mt-2 text-sm text-[var(--text-3)]">{dataMsg}</p>}
          </div>
        )}

        {step.id === 'bi' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border border-[var(--border)] p-3">
              <div>
                <div className="text-sm font-semibold text-[var(--text)]"><AppName /></div>
                <div className="text-xs text-[var(--text-4)]">You are using it now.</div>
              </div>
              <StatusPill state="ok" okLabel="Running" badLabel="" />
            </div>
            <div className="rounded-lg border border-[var(--border)] p-3">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-[var(--text)]">Avatar Sync</div>
                  <div className="text-xs text-[var(--text-4)]">The small program that copies your Tally books into this app.</div>
                </div>
                <StatusPill state={bridgeState} okLabel="Running" badLabel="Not running" />
              </div>
              {bridgeMsg && <p className="mt-2 text-sm text-[var(--text-3)]">{bridgeMsg}</p>}
              {bridgeState === 'bad' && <div className="mt-2"><DownloadSyncCard /></div>}
              <div className="mt-2 flex gap-2">
                {canStart && <button className="btn-outline text-sm" onClick={launchBridge} disabled={bridgeState === 'pending'}>{bridgeState === 'pending' ? 'Starting…' : 'Start'}</button>}
                <button className="btn-ghost text-sm" onClick={refreshBridge}><IconRefresh width={14} height={14} /> Refresh</button>
              </div>
            </div>
          </div>
        )}

        {step.id === 'public' && (
          <div>
            <label className="label">Web address of this app (you can skip this)</label>
            <input className="input mt-1 w-full font-mono text-xs" placeholder="https://your-domain.example" value={publicUrl} onChange={(e) => setPublicUrl(e.target.value)} />
            <div className="mt-3 flex items-center gap-2">
              <button className="btn-primary text-sm" onClick={checkPublicUrl} disabled={publicState === 'pending'}>{publicState === 'pending' ? 'Checking…' : 'Check and save'}</button>
              <StatusPill state={publicUrl.trim() ? publicState : 'unknown'} okLabel="Saved" badLabel="Not saved" />
            </div>
            {publicMsg && <p className="mt-2 text-sm text-[var(--text-3)]">{publicMsg}</p>}
            {publicWarning && <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">{publicWarning}</p>}
            <p className="mt-3 text-xs text-[var(--text-4)]">Shops open your links with this address, and WhatsApp sends messages to it. Leave it empty if you do not have one yet. The WhatsApp keys are entered later in WhatsApp Connect, Settings.</p>
          </div>
        )}

        {step.id === 'finish' && (
          <div>
            <p className="mb-3 text-sm text-[var(--text-2)]">Now bring in your Tally data: open Tally with your company, open Avatar Sync, and run one full sync. Your figures appear here when it ends.</p>
            <ul className="space-y-2 text-sm">
              <li className="flex items-center justify-between"><span>Sync program</span><StatusPill state={bridgeState} okLabel="Running" badLabel="Not running yet" /></li>
              <li className="flex items-center justify-between"><span>Tally connection</span><StatusPill state={tallyState} okLabel="Tally answers" badLabel="No answer yet" /></li>
              <li className="flex items-center justify-between"><span>Data folder</span><StatusPill state={dataState} okLabel="Saved" badLabel="Check it in Settings" /></li>
              <li className="flex items-center justify-between"><span>Web address</span><StatusPill state={publicUrl.trim() ? publicState : 'unknown'} okLabel="Saved" badLabel="Not saved" /></li>
            </ul>
            <p className="mt-4 text-xs text-[var(--text-4)]">You can finish now and do the rest later in Settings and in System & Startup.</p>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between">
          <button className="btn-ghost text-sm" onClick={back} disabled={stepIdx === 0}>Back</button>
          {step.id === 'finish'
            ? <button className="btn-primary" onClick={finish} disabled={finishing}>{finishing ? 'Finishing…' : 'Finish setup'}</button>
            : <button className="btn-primary" onClick={next}>Next</button>}
        </div>
      </div>
    </div>
  );
}
