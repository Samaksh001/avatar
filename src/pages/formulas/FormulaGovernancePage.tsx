import React from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../../components/filters/Filters';
import { IconArrow } from '../../components/ui/Icons';

export default function FormulaGovernancePage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Formulas" subtitle="The credit-limit formula and the other score formulas now live on one page." />
      <section className="rounded-[var(--r-lg)] border p-[var(--card-p)]" style={{ borderColor: 'var(--border)', background: 'var(--surface)', boxShadow: 'var(--sh-1)' }}>
        <h3 className="text-[length:var(--t-md)] font-bold" style={{ fontFamily: 'var(--f-display)', color: 'var(--text)' }}>Credit Limit Formula</h3>
        <p className="mt-1 text-[length:var(--t-sm)]" style={{ color: 'var(--text-3)' }}>
          Change the rule with number boxes, see the old and new limit of every shop before you save, and fix single shops by hand.
          The raw formula editor (risk, opportunity, credit, prestige, with version history and rollback) is on the same page under <b>Advanced</b>.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link to="/bulk-formula-editor" className="btn-primary inline-flex items-center gap-1.5 text-xs">Open Credit Limit Formula <IconArrow width={14} height={14} /></Link>
          <Link to="/bulk-formula-editor#advanced" className="btn-outline text-xs">Raw formulas (Advanced)</Link>
        </div>
      </section>
    </div>
  );
}
