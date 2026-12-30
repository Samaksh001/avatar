import React from 'react';

export const grid: React.CSSProperties = { display: 'grid', gap: 14, gridTemplateColumns: 'repeat(auto-fit, minmax(min(240px, 100%), 1fr))' };

/** A label, its box and one line of help. */
export function Field({ label, help, children, wide }: { label: string; help?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <label style={{ display: 'grid', gap: 4, alignContent: 'start', gridColumn: wide ? '1 / -1' : undefined }}>
      <span style={{ fontSize: 'var(--t-sm)', fontWeight: 600 }}>{label}</span>
      {children}
      {help && <span style={{ fontSize: 'var(--t-tiny)', color: 'var(--text-3)' }}>{help}</span>}
    </label>
  );
}
export function TextField({ label, help, value, onChange, wide, list, ...rest }: {
  label: string; help?: React.ReactNode; value: string; onChange: (v: string) => void; wide?: boolean; list?: string[];
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list'>) {
  const id = React.useId();
  return (
    <Field label={label} help={help} wide={wide}>
      <input className="pb-input" value={value} onChange={(e) => onChange(e.target.value)} list={list?.length ? id : undefined} {...rest} />
      {!!list?.length && <datalist id={id}>{list.map((o) => <option key={o} value={o} />)}</datalist>}
    </Field>
  );
}
export function Tick({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 'var(--t-sm)', padding: '4px 0', cursor: 'pointer' }}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
      <span>{children}</span>
    </label>
  );
}

/** Makes a picked picture into a small square PNG in the browser, so nothing big is saved. */
export async function smallLogo(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|svg\+xml|gif)$/.test(file.type)) throw new Error('Pick a picture file: PNG, JPG, WebP or SVG.');
  if (file.size > 20_000_000) throw new Error('That picture is over 20 MB. Pick a smaller one.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('This picture could not be opened. Try another file.'); });
    const w = img.naturalWidth || 512, h = img.naturalHeight || 512;
    for (const size of [512, 256, 128]) {
      const c = document.createElement('canvas');
      c.width = size; c.height = size;
      const k = Math.min(size / w, size / h);
      c.getContext('2d')!.drawImage(img, (size - w * k) / 2, (size - h * k) / 2, w * k, h * k);
      const out = c.toDataURL('image/png');
      if (out.length < 390_000) return out;
    }
    throw new Error('This picture is too detailed for a logo. Try a simpler one.');
  } finally { URL.revokeObjectURL(url); }
}
