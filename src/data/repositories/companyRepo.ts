import { getAdapter } from '../../config/dataSource';
import type { CompaniesResponse } from '../../types';

export const companyRepo = {
  list: () => getAdapter().get<CompaniesResponse>('/companies'),
  settings: () => getAdapter().get<any>('/settings'),
  saveSettings: (patch: Record<string, any>) => getAdapter().post<any>('/settings', patch),
  sample: (on: boolean) => getAdapter().post<{ ok: boolean }>('/setup/sample', { on }),
  refresh: () => getAdapter().get<any>('/refresh'),
  dataQuality: (firm: string) => getAdapter().get<any>('/data-quality', { firm }),
  dataQualitySummary: (firm: string) => getAdapter().get<any>('/data-quality', { firm, summary: '1' }),
};
