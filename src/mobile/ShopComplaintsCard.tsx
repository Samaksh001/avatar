import React from 'react';
import { useAsync } from '../app/useAsync';
import { getToken } from '../data/repositories/iamRepo';
import { indiaDateLabel } from '../utils/indiaDate';
import { ListRow, MCard, Pill, SectionTitle } from './ui';

type Item = { id: number; reference: string; product: string; problem?: string; warranty?: boolean; status: string; stage?: string; open: boolean; centre?: string; quantity?: number; complaint?: string; date: string };
type Data = { ok: boolean; complaints: Item[]; replacements: Item[]; open: number; outsideList?: boolean; error?: string };

async function load(id: string): Promise<Data> {
  const token = getToken();
  const res = await fetch(`/api/retailers/${encodeURIComponent(id)}/complaints`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || 'Could not load the complaints.');
  return body as Data;
}
const day = (at: string) => indiaDateLabel(at, '');

export default function ShopComplaintsCard({ id }: { id: string }) {
  const { data, loading, error } = useAsync(() => load(id), [id]);
  if (loading || error || !data || data.outsideList) return null;
  const rows = [
    ...data.complaints.map((c) => ({ key: `c${c.id}`, title: `${c.warranty ? 'Warranty claim' : 'Complaint'} · ${c.product || 'product not given'}`, sub: `${c.reference} · ${day(c.date)}${c.centre ? ` · ${c.centre}` : ''}${c.problem ? ` · ${c.problem}` : ''}`, right: c.stage || c.status, open: c.open })),
    ...data.replacements.map((r) => ({ key: `r${r.id}`, title: `Replacement · ${r.quantity || 1} × ${r.product || 'product not given'}`, sub: `${r.reference} · ${day(r.date)}${r.complaint ? ` · for ${r.complaint}` : ''}`, right: r.status, open: r.open })),
  ];
  if (!rows.length) return null;
  return (
    <div>
      <SectionTitle>Complaints and replacements{data.open ? ` · ${data.open} open` : ''}</SectionTitle>
      <MCard>{rows.slice(0, 8).map((x) => (
        <ListRow key={x.key} title={x.title} subtitle={x.sub} right={<Pill tone={x.open ? 'amber' : 'green'}>{x.right}</Pill>} />
      ))}</MCard>
    </div>
  );
}
