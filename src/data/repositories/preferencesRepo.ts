import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';

export function prefsFirm(): string {
  const firm = useApp.getState().firm;
  if (!firm || (firm === '__combined__' && !useAuth.getState().combinedEligible)) return '';
  return firm;
}

export async function getPreferences(): Promise<Record<string, any>> {
  const token = getToken();
  try {
    const firm = prefsFirm();
    const res = await fetch(`/api/me/preferences${firm ? `?firm=${encodeURIComponent(firm)}` : ''}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
    if (!res.ok) return {};
    const d = await res.json().catch(() => ({}));
    return (d && d.preferences) || {};
  } catch { return {}; }
}

export async function patchPreferences(patch: Record<string, any>): Promise<void> {
  const token = getToken();
  try {
    await fetch('/api/me/preferences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() },
      body: JSON.stringify({ ...patch, ...(prefsFirm() ? { firm: prefsFirm() } : {}) }),
    });
  } catch {  }
}
