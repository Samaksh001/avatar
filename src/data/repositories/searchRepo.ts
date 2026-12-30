import { getToken } from './iamRepo';

export interface GlobalSearchResults {
  retailers: { id: string; title: string; subtitle: string; firm: string }[];
  products: { title: string; subtitle: string; firm?: string }[];
  salesmen: { title: string }[];
  orders: { title: string; subtitle: string; retailer?: string; id?: number; firm?: string; status?: string; number?: string }[];
}

export const searchRepo = {
  global: async (firm: string, q: string, signal?: AbortSignal): Promise<GlobalSearchResults> => {
    const token = getToken();
    const res = await fetch(`/api/search/global?firm=${encodeURIComponent(firm)}&q=${encodeURIComponent(q)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal,
    });
    if (!res.ok) throw Object.assign(new Error(String(res.status)), { status: res.status });
    return res.json();
  },
};
