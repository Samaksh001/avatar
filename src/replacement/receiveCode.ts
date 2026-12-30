
export const codeKey = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

export function cleanTyped(typed: string, textMode: boolean): string {
  return textMode ? String(typed || '').slice(0, 40) : String(typed || '').replace(/\D/g, '').slice(0, 4);
}

export const readyToVerify = (typed: string, textMode: boolean) => (textMode ? codeKey(typed).length > 0 : /^\d{4}$/.test(typed));

export function parcelsWithCode<T extends { code?: string | null }>(rows: T[], typed: string): T[] {
  const want = codeKey(typed);
  return want ? rows.filter((p) => codeKey(p.code) === want) : [];
}
