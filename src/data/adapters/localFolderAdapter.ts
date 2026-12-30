import type { DataSourceAdapter } from './types';
import { getToken } from '../repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';


function authHeaders(extra?: Record<string, string>): Record<string, string> {
  const token = getToken();
  return { ...(extra || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}
function buildQuery(params?: Record<string, any>): string {
  if (!params) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}

export class LocalFolderAdapter implements DataSourceAdapter {
  readonly id = 'local-folder';
  readonly label = 'Local Synced Folder (SQLite)';
  constructor(private base = '/api') {}

  async get<T>(path: string, params?: Record<string, any>): Promise<T> {
    const res = await fetch(`${this.base}${path}${buildQuery(params)}`, { headers: authHeaders() });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const err = new Error(body.error || `Request failed: ${res.status}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async post<T>(path: string, body: any): Promise<T> {
    const res = await fetch(`${this.base}${path}`, {
      method: 'POST', headers: { ...authHeaders({ 'Content-Type': 'application/json' }), ...cloudCsrfHeader() }, body: JSON.stringify(body),
    });
    if (!res.ok) {
      const b = await res.json().catch(() => ({}));
      const err = new Error(b.error || `Request failed: ${res.status}`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return res.json();
  }
}
