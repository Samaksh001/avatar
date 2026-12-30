import React from 'react';


const TONES = ['1', '2', '3', '4', '5', '6'] as const;

export function toneFor(key: string): string {
  const text = String(key || '');
  if (!text) return 'n';
  let hash = 0;
  for (let i = 0; i < text.length; i += 1) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return TONES[Math.abs(hash) % TONES.length];
}

export function IconTile({ icon: Icon, tileKey, size = 36, iconSize, className = '', tone }: {
  icon: React.ElementType;
  tileKey: string;
  size?: number;
  iconSize?: number;
  className?: string;
  tone?: '1' | '2' | '3' | '4' | '5' | '6' | 'n';
}) {
  return (
    <span className={`itile ${className}`} data-tone={tone || toneFor(tileKey)} style={{ width: size, height: size }} aria-hidden="true">
      <Icon width={iconSize || Math.round(size * 0.47)} height={iconSize || Math.round(size * 0.47)} />
    </span>
  );
}
