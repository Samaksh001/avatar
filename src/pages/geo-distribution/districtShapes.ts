type Rings = [number, number][][];
const key = (s: string) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');
const NOW_TO_2011: Record<string, string> = {
  lakhimpurkheri: 'kheri', prayagraj: 'allahabad', ayodhya: 'faizabad', bhadohi: 'santravidasnagarbhadohi', santravidasnagar: 'santravidasnagarbhadohi',
  kasganj: 'kanshiramnagar', amroha: 'jyotibaphulenagar', hathras: 'mahamayanagar', shamli: 'muzaffarnagar', hapur: 'ghaziabad', sambhal: 'moradabad',
  paurigarhwal: 'garhwal', pauri: 'garhwal', haridwar: 'hardwar', gurugram: 'gurgaon', nuh: 'mewat', usnagar: 'udhamsinghnagar', udhamsinghnagar: 'udhamsinghnagar',
  newdelhi: 'newdelhi', gautambuddhanagar: 'gautambuddhanagar', noida: 'gautambuddhanagar', rudraprayag: 'rudraprayag', bageshwar: 'bageshwar',
};
let loading: Promise<{ byState: Map<string, Rings>; byName: Map<string, Rings> }> | null = null;
export function loadDistrictShapes() {
  if (!loading) {
    loading = fetch('/geo/districts.json').then((r) => r.json()).then((j: { districts: { d: string; s: string; r: Rings }[] }) => {
      const byState = new Map<string, Rings>(); const byName = new Map<string, Rings>(); const count = new Map<string, number>();
      for (const x of j.districts) {
        const k = key(x.d);
        byState.set(`${key(x.s)}|${k}`, [...(byState.get(`${key(x.s)}|${k}`) || []), ...x.r]);
        byName.set(k, [...(byName.get(k) || []), ...x.r]); count.set(k, (count.get(k) || 0) + 1);
      }
      for (const [k, n] of count) if (n > 1) byName.delete(k); 
      return { byState, byName };
    }).catch((e) => { loading = null; throw e; });
  }
  return loading;
}
export function districtRings(shapes: { byState: Map<string, Rings>; byName: Map<string, Rings> }, district: string, state?: string): Rings {
  const k0 = key(district); const k = NOW_TO_2011[k0] || k0;
  const st = key(state || '').replace(/^nctof/, '');
  return shapes.byState.get(`${st}|${k}`) || shapes.byState.get(`nctof${st}|${k}`) || shapes.byName.get(k) || [];
}
