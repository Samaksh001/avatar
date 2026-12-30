import React from 'react';
import type { Company } from '../../types';

export default function CompanySelect({ companies, value, onChange, label, unknown, className = '' }: { companies: Company[]; value: string; onChange: (key: string) => void; label: string; unknown: string; className?: string }) {
  return <label className={`text-xs font-medium text-[var(--text-2)] ${className}`}>{label}
    <select className="input mt-1 w-full" value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{unknown}</option>
      {companies.filter((c) => c.key && c.key !== '__combined__' && (!c.oldBooks || c.key === value)).map((c) => <option key={c.key} value={c.key}>{c.name || c.key}</option>)}
    </select>
  </label>;
}
