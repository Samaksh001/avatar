import React from 'react';
import { useCompany } from '../../app/company';

/** The company logo, or the first letter of the app name on the company colour. */
export function AppMark({ className = '', style }: { className?: string; style?: React.CSSProperties }) {
  const { name, logo } = useCompany((s) => s.profile.app);
  if (logo) return <img src={logo} alt="" className={`shrink-0 object-contain ${className}`} />;
  return <span aria-hidden className={`grid shrink-0 place-items-center bg-[var(--accent)] font-bold text-[var(--on-accent)] ${className}`} style={style}>{(name.match(/[\p{L}\p{N}]/u)?.[0] || 'A').toUpperCase()}</span>;
}
export const useAppName = () => useCompany((s) => s.profile.app.name);
/** The app name inside a sentence. It never changes because of the brand name. */
export const AppName = () => <span translate="no">{useAppName()}</span>;
