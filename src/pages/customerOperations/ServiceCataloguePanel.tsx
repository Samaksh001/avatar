
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { serviceApi as api, useServiceRights } from './serviceBits';
import SearchPicker, { PickerOption } from './SearchPicker';
import { TableSkeleton } from '../../components/common/States';

type Row = Record<string, any>;
export default function ServiceCataloguePanel({ firm, onChanged }: { firm: string; onChanged?: () => void }) {
  const { manage } = useServiceRights();
  const [saving, setSaving] = useState(false);
  const [products, setProducts] = useState<Row[]>([]); const [spares, setSpares] = useState<Row[]>([]); const [candidates, setCandidates] = useState<Row[]>([]);
  const [notice, setNotice] = useState(''); const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [product, setProduct] = useState({ itemCode: '', warrantyMonths: '12', model: '', warrantyExclusions: '' });
  const [spare, setSpare] = useState({ itemName: '', itemCode: '', category: '', minLevel: '0', unitValue: '0', productId: '' });
  const [editing, setEditing] = useState('');
  const [link, setLink] = useState({ productId: '', spareId: '' });
  const query = `?firm=${encodeURIComponent(firm)}`;
  const run = async (work: () => Promise<void>, done: string) => {
    if (saving) return;
    setSaving(true); setError(''); setNotice('');
    try { await work(); setNotice(done); await load(); onChanged?.(); } catch (e: any) { setError(e.message); } finally { setSaving(false); }
  };
  const search = async (q = '') => { try { setCandidates((await api('/avatar-product-candidates' + query + `&q=${encodeURIComponent(q)}`)).rows || []); } catch { /* keep the list we have */ } };
  const load = async () => { setLoading(true); try { const [p, s, c] = await Promise.all([api('/service-products' + query), api('/spares' + query), api('/avatar-product-candidates' + query)]); setProducts(p.rows || []); setSpares(s.rows || []); setCandidates(c.rows || []); setError(''); } catch (e: any) { setError(e.message); } finally { setLoading(false); } };
  useEffect(() => { void load(); }, [firm]);
  const productOptions: PickerOption[] = useMemo(() => candidates.map((row) => ({ value: row.sourceKey || row.key, label: row.name, detail: [row.group, row.unit].filter(Boolean).join(' · ') })), [candidates]);
  const productRows: PickerOption[] = useMemo(() => products.map((row) => ({ value: String(row.id), label: row.item_name, detail: `${row.warranty_months || 0} months warranty` })), [products]);
  const spareRows: PickerOption[] = useMemo(() => spares.map((row) => ({ value: String(row.id), label: row.item_name, detail: row.category || row.item_code || '' })), [spares]);
  const selectedCandidate = candidates.find((row) => (row.sourceKey || row.key) === product.itemCode);
  const saveProduct = (event: FormEvent) => { event.preventDefault(); void run(async () => { await api('/service-products', { method: 'POST', body: JSON.stringify({ firm, itemCode: product.itemCode, warrantyMonths: Number(product.warrantyMonths), model: product.model, warrantyExclusions: product.warrantyExclusions }) }); setProduct({ itemCode: '', warrantyMonths: '12', model: '', warrantyExclusions: '' }); }, 'Product and warranty saved.'); };
  const blankSpare = { itemName: '', itemCode: '', category: '', minLevel: '0', unitValue: '0', productId: '' };
  const saveSpare = (event: FormEvent) => { event.preventDefault(); void run(async () => {
    if (!editing && spares.some((s) => String(s.item_name).trim().toLowerCase() === spare.itemName.trim().toLowerCase())) throw new Error('This spare is already in the list. Press Change beside it.');
    const result = await api('/spares', { method: 'POST', body: JSON.stringify({ firm, itemName: spare.itemName, itemCode: spare.itemCode, category: spare.category, minLevel: Number(spare.minLevel), unitValue: Number(spare.unitValue) }) });
    if (spare.productId) await api(`/service-products/${spare.productId}/spares`, { method: 'POST', body: JSON.stringify({ firm, spareId: result.id }) });
    setSpare(blankSpare); setEditing('');
  }, 'Spare saved.'); };
  const change = (s: Row) => { setEditing(s.item_name); setSpare({ itemName: s.item_name, itemCode: s.item_code || '', category: s.category || '', minLevel: String(s.min_level || 0), unitValue: String(s.unit_value || 0), productId: '' }); document.getElementById('spare-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const changeProduct = (p: Row) => { void search(p.item_name); setProduct({ itemCode: p.tally_item_code, warrantyMonths: String(p.warranty_months || 0), model: p.model || '', warrantyExclusions: p.warranty_exclusions || '' }); document.getElementById('product-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
  const linkSpare = (event: FormEvent) => { event.preventDefault(); void run(async () => { await api(`/service-products/${link.productId}/spares`, { method: 'POST', body: JSON.stringify({ firm, spareId: Number(link.spareId) }) }); setLink({ productId: '', spareId: '' }); }, 'Spare linked to the product.'); };
  return <div className="space-y-5">
    {(error || notice) && <div className={`charged rounded-lg border px-3 py-2 text-sm`} style={{ borderColor: error ? 'var(--bad-line)' : 'var(--ok-line)', background: error ? 'var(--bad-bg)' : 'var(--ok-bg)', color: error ? 'var(--bad)' : 'var(--ok)' }}>{error || notice}</div>}
    {manage && <><div className="grid gap-5 xl:grid-cols-2">
      <form id="product-form" className="card grid gap-3 p-5 sm:grid-cols-2" onSubmit={saveProduct}>
        <div className="sm:col-span-2"><h2 className="font-semibold">1. Service products & warranty</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Choose the product from Tally and set its warranty once.</p></div>
        <div className="sm:col-span-2"><SearchPicker label="Product" onQueryChange={search} required value={product.itemCode} options={productOptions} onChange={(itemCode) => setProduct({ ...product, itemCode })} placeholder="Type product, model or group…" emptyText="No product matched." /></div>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Warranty months<input min="0" type="number" className="input mt-1 w-full" value={product.warrantyMonths} onChange={(e) => setProduct({ ...product, warrantyMonths:e.target.value })}/></label>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Model / family<input className="input mt-1 w-full" value={product.model} onChange={(e) => setProduct({ ...product, model:e.target.value })}/></label>
        <label className="text-xs font-medium sm:col-span-2" style={{ color: 'var(--text-2)' }}>Warranty exclusions<textarea className="input mt-1 min-h-20 w-full" value={product.warrantyExclusions} onChange={(e) => setProduct({ ...product, warrantyExclusions:e.target.value })}/></label>
        {selectedCandidate && <div className="sm:col-span-2 rounded-md px-3 py-2 text-xs" style={{ background: 'var(--accent-soft)', color: 'var(--accent-text)' }}>Selected Tally product: {selectedCandidate.name}</div>}
        <button disabled={saving} className="btn-primary justify-center sm:col-span-2">Save product warranty</button>
      </form>
      <form id="spare-form" className="card grid gap-3 p-5 sm:grid-cols-2" onSubmit={saveSpare}>
        <div className="sm:col-span-2"><h2 className="font-semibold">2. {editing ? `Change ${editing}` : 'Add a spare part'}</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Add the spare once and link it to its product. Then type its stock in the list above.</p></div>
        <div className="sm:col-span-2"><SearchPicker label="Compatible service product" value={spare.productId} options={productRows} onChange={(productId) => setSpare({ ...spare, productId })} placeholder="Optional: choose product family…" /></div>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Spare name *<input required maxLength={200} readOnly={!!editing} className="input mt-1 w-full" value={spare.itemName} onChange={(e) => setSpare({ ...spare,itemName:e.target.value })}/></label>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Spare code<input className="input mt-1 w-full" value={spare.itemCode} onChange={(e) => setSpare({ ...spare,itemCode:e.target.value })}/></label>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Spare group<input className="input mt-1 w-full" placeholder="e.g. heating / body / cable" value={spare.category} onChange={(e) => setSpare({ ...spare,category:e.target.value })}/></label>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Minimum stock<input min="0" step="1" type="number" className="input mt-1 w-full" value={spare.minLevel} onChange={(e) => setSpare({ ...spare,minLevel:e.target.value })}/></label>
        <label className="text-xs font-medium" style={{ color: 'var(--text-2)' }}>Price for one (₹)<input min="0" step="0.01" type="number" className="input mt-1 w-full" value={spare.unitValue} onChange={(e) => setSpare({ ...spare,unitValue:e.target.value })}/></label>
        <div className="flex gap-2 sm:col-span-2"><button disabled={saving} className="btn-primary flex-1 justify-center">Save spare</button>{editing && <button type="button" className="btn-outline" onClick={() => { setEditing(''); setSpare(blankSpare); }}>Stop changing</button>}</div>
      </form>
    </div>
    <form className="card grid gap-3 p-5 md:grid-cols-[1fr_1fr_auto]" onSubmit={linkSpare}><div className="md:col-span-3"><h2 className="font-semibold">Add an existing spare to a product</h2><p className="mt-1 text-xs" style={{ color: 'var(--text-3)' }}>Use this when the same spare fits multiple service products.</p></div><SearchPicker label="Service product" required value={link.productId} options={productRows} onChange={(productId) => setLink({ ...link,productId })}/><SearchPicker label="Spare" required value={link.spareId} options={spareRows} onChange={(spareId) => setLink({ ...link,spareId })}/><button disabled={saving} className="btn-outline mt-6 justify-center">Link spare</button></form></>}
    {loading ? <TableSkeleton rows={4} cols={4} /> : <div className="card overflow-hidden">
      <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Service product catalogue</h2></div>
      <div className="overflow-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><tr><th className="p-3">Product</th><th className="p-3">Warranty</th><th className="p-3">Compatible spares</th><th className="p-3">Linked centres</th><th className="p-3"></th></tr></thead><tbody>{products.length ? products.map((row, i)=><tr className="enter row-live border-t" style={{ borderColor: 'var(--border)', ['--enter-i' as any]: Math.min(i, 12) }} key={row.id}><td className="p-3 font-medium">{row.item_name}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{row.model || row.category || '—'}</div></td><td className="p-3">{row.warranty_months || 0} months</td><td className="p-3">{row.spare_count || 0}</td><td className="p-3">{row.centre_count || 0}</td><td className="p-3 text-right">{manage && <button type="button" className="btn-outline text-xs" onClick={() => changeProduct(row)}>Change</button>}</td></tr>) : <tr><td className="p-8 text-center" style={{ color: 'var(--text-4)' }} colSpan={5}>No service products configured yet.</td></tr>}</tbody></table></div>
    </div>}
    {!loading && <div className="card overflow-hidden">
      <div className="border-b p-4" style={{ borderColor: 'var(--border)' }}><h2 className="font-semibold">Spare parts</h2></div>
      <div className="overflow-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase tracking-wide" style={{ background: 'var(--surface-2)', color: 'var(--text-3)' }}><tr><th className="p-3">Spare</th><th className="p-3">Fits</th><th className="p-3">Price</th><th className="p-3">Minimum</th><th className="p-3"></th></tr></thead><tbody>{spares.length ? spares.map((s) => <tr className="border-t" style={{ borderColor: 'var(--border)' }} key={s.id}><td className="p-3 font-medium">{s.item_name}<div className="text-xs" style={{ color: 'var(--text-4)' }}>{[s.item_code, s.category].filter(Boolean).join(' · ')}</div></td><td className="p-3">{s.product_names || '—'}</td><td className="p-3 tabular-nums">{Number(s.unit_value) ? `₹${Number(s.unit_value).toLocaleString('en-IN')}` : '—'}</td><td className="p-3 tabular-nums">{Number(s.min_level) || '—'}</td><td className="p-3 text-right">{manage && <button type="button" className="btn-outline text-xs" onClick={() => change(s)}>Change</button>}</td></tr>) : <tr><td className="p-8 text-center" style={{ color: 'var(--text-4)' }} colSpan={5}>No spare parts yet. Add the first one above.</td></tr>}</tbody></table></div>
    </div>}
  </div>;
}
