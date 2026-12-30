import { getToken } from './iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';


export type FormulaSystem = 'risk' | 'opportunity' | 'credit' | 'prestige';
export const FORMULA_SYSTEMS: FormulaSystem[] = ['risk', 'opportunity', 'credit', 'prestige'];
export const SHARED_WEIGHT_SYSTEMS: FormulaSystem[] = ['risk', 'opportunity', 'credit'];

export interface FormulaVersion { id: number; formulaKey: string; snapshot: any; author: string | null; note: string | null; createdAt: string }
export interface FormulaDraft { id?: number; payload: any; author?: string | null; note?: string | null; created_at?: string; updated_at?: string }

const BASE = '/api/formulas';

type Scoped = { firm: string };
const scoped = (firm: string) => ({ scope: firm, firm });
function headers(json = false): Record<string, string> {
  const out: Record<string, string> = {};
  const token = getToken();
  if (token) out.Authorization = `Bearer ${token}`;
  if (json) out['Content-Type'] = 'application/json';
  return { ...out, ...cloudCsrfHeader() };
}
async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error((body as any).error || `HTTP ${res.status}`), { status: res.status });
  return body as T;
}
const qs = (params: Record<string, any>) => {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  return s ? `?${s}` : '';
};

export const formulaLifecycleRepo = {
  active: (system: FormulaSystem, firm: string) =>
    req<{ ok: boolean; system: string; active: any; defaults?: any; error?: string }>(`/${system}/active${qs(scoped(firm))}`, { headers: headers() }),

  draft: (system: FormulaSystem, firm: string) =>
    req<{ ok: boolean; draft: FormulaDraft | null; error?: string }>(`/${system}/draft${qs(scoped(firm))}`, { headers: headers() }),

  saveDraft: (system: FormulaSystem, payload: any, opts: Scoped & { note?: string }) =>
    req<{ ok: boolean; error?: string }>(`/${system}/draft`, { method: 'POST', headers: headers(true), body: JSON.stringify({ payload, ...scoped(opts.firm), note: opts.note }) }),

  discardDraft: (system: FormulaSystem, firm: string) =>
    req<{ ok: boolean; error?: string }>(`/${system}/draft${qs(scoped(firm))}`, { method: 'DELETE', headers: headers() }),

  preview: (system: FormulaSystem, payload: any, firm: string) =>
    req<any>(`/${system}/preview`, { method: 'POST', headers: headers(true), body: JSON.stringify({ payload, ...scoped(firm) }) }),

  publish: (system: FormulaSystem, opts: Scoped & { payload?: any; note?: string }) =>
    req<{ ok: boolean; error?: string; versionId?: number }>(`/${system}/publish`, { method: 'POST', headers: headers(true), body: JSON.stringify({ payload: opts.payload, note: opts.note, ...scoped(opts.firm) }) }),

  rollback: (system: FormulaSystem, versionId: number, opts: Scoped & { part?: 'tiers' | 'components' }) =>
    req<{ ok: boolean; error?: string }>(`/${system}/rollback`, { method: 'POST', headers: headers(true), body: JSON.stringify({ versionId, part: opts.part, ...scoped(opts.firm) }) }),

  history: (system: FormulaSystem, opts: Scoped & { limit?: number; part?: 'tiers' | 'components' }) =>
    req<{ ok: boolean; rows?: FormulaVersion[]; tiers?: FormulaVersion[]; components?: FormulaVersion[]; error?: string }>(`/${system}/history${qs({ ...scoped(opts.firm), limit: opts.limit, part: opts.part })}`, { headers: headers() }),
};
