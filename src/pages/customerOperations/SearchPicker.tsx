
import { useMemo, useState } from 'react';

export type PickerOption = { value: string; label: string; detail?: string };

export default function SearchPicker({
  label, value, options, onChange, onQueryChange, placeholder = 'Search and select…', emptyText = 'No matching records.', required = false,
}: {
  label?: string; value: string; options: PickerOption[]; onChange: (value: string) => void; onQueryChange?: (query: string) => void;
  placeholder?: string; emptyText?: string; required?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return needle ? options.filter((option) => `${option.label} ${option.detail || ''}`.toLowerCase().includes(needle)) : options;
  }, [options, query]);

  const updateQuery = (next: string) => {
    setQuery(next); setOpen(true); onQueryChange?.(next);
  };
  return <label className="block text-xs font-medium" style={{ color: 'var(--text-2)' }}>
    {label}{required ? ' *' : ''}
    <div className="relative mt-1">
      <input required={required} className="input w-full pr-8" value={open ? query : (selected?.label || query)}
        placeholder={placeholder}
        onFocus={() => { setOpen(true); setQuery(''); onQueryChange?.(''); }}
        onChange={(event) => updateQuery(event.target.value)}
        aria-autocomplete="list" />
      {value && <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-4)' }} onClick={() => { onChange(''); setQuery(''); setOpen(true); }}>×</button>}
      {open && <div className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border p-1 shadow-xl" style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        {filtered.length ? filtered.map((option) => <button type="button" key={option.value} className="block w-full rounded-md px-3 py-2 text-left text-sm hover:bg-[var(--accent-soft)]" onMouseDown={(event) => event.preventDefault()} onClick={() => { onChange(option.value); setQuery(''); setOpen(false); }}>
          <span className="font-medium" style={{ color: 'var(--text)' }}>{option.label}</span>{option.detail && <span className="block text-xs" style={{ color: 'var(--text-3)' }}>{option.detail}</span>}
        </button>) : <div className="px-3 py-3 text-sm" style={{ color: 'var(--text-3)' }}>{emptyText}</div>}
      </div>}
    </div>
  </label>;
}
