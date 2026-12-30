export function retailerIdFor(firm: string, ledgerName: string): string {
  const bytes = new TextEncoder().encode(`${firm}::${ledgerName}`);
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
