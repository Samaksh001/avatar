import React, { useEffect, useState } from 'react';
import { nativeAuthRepo, type NativeDevice } from '../data/repositories/nativeAuthRepo';
import { useCloudAuth } from '../app/useCloudAuth';
import { isCloudNativeCached } from '../app/cloudCapability';

function timeLeft(expiresAtSeconds: number): string {
  const s = Math.max(0, expiresAtSeconds - Math.floor(Date.now() / 1000));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, '0')}`;
}

function DeviceRow({ device, csrfToken, onChanged }: { device: NativeDevice; csrfToken: string | null; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const revoke = async () => {
    if (!csrfToken) return;
    if (!confirm(`Revoke "${device.name}"? Local Action jobs (WhatsApp sends, Tally sync) will stop routing to it.`)) return;
    setBusy(true);
    try { await nativeAuthRepo.revokeDevice(device.id, csrfToken); onChanged(); }
    finally { setBusy(false); }
  };
  const tone = device.status === 'active' ? 'text-emerald-600 dark:text-emerald-400' : 'text-[var(--text-4)]';
  return (
    <tr className="border-b border-[var(--border)] last:border-0">
      <td className="px-3 py-2 text-sm font-medium">{device.name}</td>
      <td className="px-3 py-2 text-xs text-[var(--text-3)]">{device.id}</td>
      <td className={`px-3 py-2 text-xs font-medium ${tone}`}>{device.status}</td>
      <td className="px-3 py-2 text-xs text-[var(--text-4)]">{device.lastHeartbeatAt ? new Date(device.lastHeartbeatAt).toLocaleString('en-IN') : 'never'}</td>
      <td className="px-3 py-2 text-right">
        {device.status === 'active' && (
          <button className="btn-outline px-2 py-1 text-xs text-red-600" disabled={busy} onClick={revoke}>
            {busy ? '…' : 'Revoke'}
          </button>
        )}
      </td>
    </tr>
  );
}

export function DeviceManagementPage() {
  if (!isCloudNativeCached()) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <h1 className="mb-1 text-xl font-bold text-[var(--text)]">Device Management</h1>
        <div className="card mt-4 p-5 text-sm text-[var(--text-3)]">
          Nothing to enroll. This server runs WhatsApp sends, Tally push and Avatar Sync itself, so no companion
          device is needed. The office PC's Tally data reaches it through the Avatar Feed.
        </div>
      </div>
    );
  }
  return <CloudDeviceManagement />;
}

function CloudDeviceManagement() {
  const csrfToken = useCloudAuth((s) => s.csrfToken);
  const activeCompanyId = useCloudAuth((s) => s.activeCompanyId);
  const [devices, setDevices] = useState<NativeDevice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<{ code: string; deviceName: string; expiresAt: number } | null>(null);
  const [, forceTick] = useState(0);

  const load = () => {
    nativeAuthRepo.listDevices().then((r) => { if (r.ok) setDevices(r.devices); else setError(r.error); });
  };
  useEffect(load, [activeCompanyId]);
  useEffect(() => {
    if (!enrollment) return;
    const t = setInterval(() => {
      if (enrollment.expiresAt - Math.floor(Date.now() / 1000) <= 0) setEnrollment(null);
      else forceTick((n) => n + 1);
    }, 1000);
    return () => clearInterval(t);
  }, [enrollment]);

  const generate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!csrfToken || !deviceName.trim()) return;
    setBusy(true); setError(null);
    const res = await nativeAuthRepo.createDeviceEnrollment(deviceName.trim(), csrfToken);
    setBusy(false);
    if (!res.ok) { setError(res.error); return; }
    setEnrollment({ code: res.enrollment.code, deviceName: res.enrollment.deviceName, expiresAt: res.enrollment.expiresAt });
    setDeviceName('');
  };

  return (
    <div className="mx-auto max-w-3xl p-6">
      <h1 className="mb-1 text-xl font-bold text-[var(--text)]">Device Management — {activeCompanyId}</h1>
      <p className="mb-6 text-sm text-[var(--text-4)]">
        A "companion device" is your local Avatar BI install (the machine running Tally sync). WhatsApp Meta-API sends,
        Tally push, and Avatar Sync jobs from the cloud route to it — they can't run inside the cloud app itself. Without
        an active device enrolled here, those actions fail with "No active companion device is enrolled".
      </p>

      <div className="card mb-6 p-5">
        <h2 className="mb-3 text-sm font-semibold text-[var(--text-2)]">Enroll this machine</h2>
        {!enrollment ? (
          <form onSubmit={generate} className="flex items-end gap-2">
            <div className="flex-1">
              <label className="label">Device name</label>
              <input className="input mt-1 w-full" placeholder="e.g. Office PC — alphademo2" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
            </div>
            <button className="btn-primary text-sm" type="submit" disabled={busy || !deviceName.trim()}>
              {busy ? 'Generating…' : 'Generate enrollment code'}
            </button>
          </form>
        ) : (
          <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4">
            <p className="text-xs text-[var(--text-3)]">
              One-time code for <b>{enrollment.deviceName}</b> — expires in <b>{timeLeft(enrollment.expiresAt)}</b>.
              Hand this to whoever is configuring the local Avatar BI install (see "Companion setup" below); it's used
              once and then stops working.
            </p>
            <div className="mt-2 select-all break-all rounded bg-white px-3 py-2 font-mono text-sm">{enrollment.code}</div>
            <button className="btn-ghost mt-2 px-2 py-1 text-xs" onClick={() => setEnrollment(null)}>Done</button>
          </div>
        )}
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
      </div>

      <div className="card overflow-hidden p-0">
        <h2 className="border-b border-[var(--border)] px-4 py-3 text-sm font-semibold text-[var(--text-2)]">Enrolled devices</h2>
        <table className="w-full">
          <thead>
            <tr className="border-b border-[var(--border)] text-left text-xs uppercase tracking-wide text-[var(--text-4)]">
              <th className="px-3 py-2 font-medium">Name</th>
              <th className="px-3 py-2 font-medium">Device ID</th>
              <th className="px-3 py-2 font-medium">Status</th>
              <th className="px-3 py-2 font-medium">Last seen</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {devices?.map((d) => <DeviceRow key={d.id} device={d} csrfToken={csrfToken} onChanged={load} />)}
          </tbody>
        </table>
        {devices?.length === 0 && <div className="p-4 text-sm text-[var(--text-4)]">No devices enrolled yet for this company.</div>}
        {devices === null && !error && <div className="p-4 text-sm text-[var(--text-4)]">Loading…</div>}
      </div>

      <div className="card mt-6 p-5">
        <h2 className="mb-2 text-sm font-semibold text-[var(--text-2)]">Companion setup (one-time, on the local machine)</h2>
        <p className="text-xs text-[var(--text-4)]">
          On the machine running the local Avatar BI install, run the enrollment script with this cloud app's URL and
          the code above:
        </p>
        <pre className="mt-2 overflow-x-auto rounded bg-[var(--surface-invert)] px-3 py-2 text-xs text-[var(--text-invert)]">
{`node scripts/cloud-native/enroll-companion-device.mjs --code=<code> --cloud-url=${typeof window !== 'undefined' ? window.location.origin : ''}`}
        </pre>
        <p className="mt-2 text-xs text-[var(--text-4)]">
          This stores the resulting device credential in the local install's own settings and starts routing WhatsApp/
          Tally sync jobs to it — no restart needed, it's picked up automatically.
        </p>
      </div>
    </div>
  );
}
