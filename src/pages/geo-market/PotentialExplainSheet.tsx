import React, { useEffect } from 'react';
import { BarSeries, Donut, Ring } from '../../components/charts/Charts';
import { IconClose } from '../../components/ui/Icons';
import { ownBrand } from '../../app/company';
import { inrFull } from '../../utils/format';
import type { GeoOpportunityRow } from '../../types/geoMarket';


export function PotentialExplainSheet({ row, onClose }: { row: GeoOpportunityRow | null; onClose: () => void }) {
  useEffect(() => {
    if (!row) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [row, onClose]);

  if (!row) return null;
  const basis = row.potentialBasis;
  const buying = Number(basis?.retailersBuying ?? 0);
  const missing = Number(basis?.missingRetailers ?? row.missingRetailers ?? 0);
  const total = Number(basis?.totalRetailers ?? (buying + missing));

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-xl flex-col bg-[var(--surface)] shadow-pop">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] px-5 py-3">
          <div className="min-w-0">
            <p className="label">Estimated potential</p>
            <h3 className="break-words font-semibold text-[var(--text)]">{row.market}</h3>
            <p className="break-words text-xs text-[var(--text-4)]">{row.opportunityType} · {row.productOrCategory}</p>
          </div>
          <button className="btn-outline flex shrink-0 items-center gap-1.5 text-sm" onClick={onClose} title="Close (Esc)">
            <IconClose width={14} height={14} /> Close
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <div className="rounded-[var(--r-lg)] border p-4" style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
            <p className="label">The estimate</p>
            <p className="text-2xl font-bold tabular-nums" style={{ color: 'var(--accent-text)' }}>{inrFull(row.estimatedPotential)}</p>
            <p className="mt-1.5 text-sm text-[var(--text-3)]">{basis?.note || 'No working was recorded for this estimate.'}</p>
          </div>

          {basis?.method === 'average-per-buying-shop' && (
            <>
              <Working steps={[
                { label: basis.product ? `${basis.product} sold here` : 'Avatar sold here', value: inrFull(basis.baseSales || 0) },
                { label: 'Shops already buying', value: String(buying) },
                { label: 'So, average per buying shop', value: inrFull(basis.avgPerBuyingRetailer || 0), emphasis: true },
                { label: 'Shops here not buying yet', value: String(missing) },
                { label: 'Average × shops not buying', value: inrFull(row.estimatedPotential), total: true },
              ]} />

              <Panel title="Who buys, and who does not">
                <div className="flex items-center gap-4">
                  <Donut
                    data={[{ name: 'Buying', value: buying }, { name: 'Not buying', value: missing }]}
                    showLegend
                    centerLabel={total ? `${Math.round((buying / total) * 100)}%` : '—'}
                    centerSub="covered"
                  />
                </div>
                <p className="mt-2 text-xs text-[var(--text-4)]">
                  {total
                    ? `${buying} of ${total} active shops in this market buy it. The estimate is what the other ${missing} would add if each behaved like the ones that do.`
                    : 'No shop count was recorded for this market.'}
                </p>
              </Panel>

              <Panel title="What that would mean for this market">
                <div style={{ height: 200 }}>
                  <BarSeries data={[
                    { name: 'Sold now', value: Number(basis.baseSales || 0) },
                    { name: 'The estimate', value: Number(row.estimatedPotential || 0) },
                    { name: 'Wholesale here', value: Number(row.currentWholesaleSales || 0) },
                  ]} />
                </div>
                <p className="mt-2 text-xs text-[var(--text-4)]">
                  Wholesale is shown because it is the ceiling that already exists in this market: the shops are buying that much
                  of something. An estimate far above it is a reach; one well below it is conservative.
                </p>
              </Panel>
            </>
          )}

          {basis?.method === 'share-of-wholesale' && (
            <>
              <Working steps={[
                { label: 'Wholesale value moving here', value: inrFull(basis.wholesaleSales || 0) },
                { label: 'Share assumed winnable', value: `${basis.sharePercent ?? 15}%`, emphasis: true },
                { label: 'Wholesale × that share', value: inrFull(row.estimatedPotential), total: true },
              ]} />
              <Panel title="Avatar against wholesale in this market">
                <div style={{ height: 200 }}>
                  <BarSeries data={[
                    { name: ownBrand(), value: Number(row.currentAvatarSales || 0) },
                    { name: 'Wholesale', value: Number(basis.wholesaleSales || row.currentWholesaleSales || 0) },
                    { name: 'The estimate', value: Number(row.estimatedPotential || 0) },
                  ]} />
                </div>
                <p className="mt-2 text-xs text-[var(--text-4)]">
                  The {basis.sharePercent ?? 15}% is a fixed planning assumption, not a measured conversion rate. Treat it as
                  the size of the prize, not a forecast.
                </p>
              </Panel>
            </>
          )}

          {basis?.method === 'none' && (
            <Panel title="There is no estimate here, on purpose">
              <p className="text-sm text-[var(--text-3)]">
                The case for this row is not a number. {total ? `This market has ${total} active shops and ${buying} of them buy Avatar.` : ''} It is
                ranked by its opportunity score, which is built from the market's size, demand and growth rather than from a
                projected rupee figure.
              </p>
            </Panel>
          )}

          <Panel title="Why it ranks where it does">
            <div className="flex items-start gap-4">
              <Ring value={row.opportunityScore} max={100} label={<span className="text-sm font-bold">{row.opportunityScore}</span>} />
              <div className="min-w-0 flex-1">
                <p className="mb-1.5 text-xs text-[var(--text-4)]">
                  The score, not the estimate, decides the order of this table. These are the parts it is made of.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(row.opportunityFactors || {}).map(([name, value]) => (
                    <span key={name} className="chip bg-[var(--surface-3)] text-[11px] text-[var(--text-2)]">
                      {name.replace(/([A-Z])/g, ' $1').toLowerCase()}: {typeof value === 'number' ? Math.round(value * 100) / 100 : String(value)}
                    </span>
                  ))}
                  {!Object.keys(row.opportunityFactors || {}).length && <span className="text-xs text-[var(--text-4)]">No factor breakdown was recorded.</span>}
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="What to do about it">
            <p className="text-sm text-[var(--text-2)]">{row.suggestedAction}</p>
            <p className="mt-2 text-xs text-[var(--text-4)]">
              Push status: <b>{row.pushAllowed}</b>
              {row.productStatus?.length ? ` · product marked ${row.productStatus.join(', ')}` : ''}
            </p>
          </Panel>

          <p className="text-xs text-[var(--text-4)]">
            An estimate is an estimate. Sales, shop counts and wholesale value here are real Tally figures for the selected
            period; the projection onto shops that have never bought is an assumption about how they would behave.
          </p>
        </div>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-[var(--r-lg)] border" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
      <div className="border-b px-4 py-2.5" style={{ borderColor: 'var(--border-soft)' }}>
        <h4 className="text-sm font-semibold text-[var(--text)]">{title}</h4>
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Working({ steps }: { steps: { label: string; value: string; emphasis?: boolean; total?: boolean }[] }) {
  return (
    <Panel title="How it was worked out">
      <dl className="space-y-0">
        {steps.map((step) => (
          <div key={step.label}
            className={`flex items-baseline justify-between gap-4 border-b py-2 last:border-0 ${step.total ? 'mt-1 border-t-2 pt-2.5' : ''}`}
            style={{ borderColor: step.total ? 'var(--accent-line)' : 'var(--border-soft)' }}>
            <dt className={`text-sm ${step.total ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-3)]'}`}>{step.label}</dt>
            <dd className={`shrink-0 tabular-nums ${step.total ? 'text-lg font-bold' : step.emphasis ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-2)]'}`}
              style={step.total ? { color: 'var(--accent-text)' } : undefined}>{step.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

