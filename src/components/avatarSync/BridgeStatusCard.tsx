import React from 'react';
import { useAvatarSyncBridge } from '../../app/useAvatarSyncBridge';

export function BridgeStatusCard({ compact = false }: { compact?: boolean }) {
  const { bridge, loading, refresh } = useAvatarSyncBridge();

  return (
    <div className={`rounded-lg border border-[var(--border)] ${compact ? 'p-3' : 'p-4'} ${bridge ? 'bg-emerald-50/40 dark:bg-emerald-950/10' : 'bg-[var(--surface-2)]'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <span className={`inline-block h-2 w-2 rounded-full ${loading ? 'bg-[var(--text-4)]' : bridge ? 'bg-emerald-500' : 'bg-red-500'}`} />
            <span className="text-sm font-medium">
              {loading ? 'Checking for Avatar Sync…' : bridge ? `Avatar Sync bridge connected on port ${bridge.activePort}` : 'Avatar Sync bridge not running'}
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--text-4)]">
            {bridge
              ? `Version ${bridge.version} · ${bridge.baseUrl}`
              : 'Open Avatar Sync on the PC that has Tally, then press Check again. If you do not have the program, see the top of this page.'}
          </p>
        </div>
        <div className="flex gap-2">
          <button className="btn-outline text-xs" onClick={refresh} disabled={loading}>{loading ? 'Checking…' : 'Check again'}</button>
        </div>
      </div>
    </div>
  );
}
