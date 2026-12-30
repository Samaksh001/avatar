export interface ReadCheck { kind: 'rate' | 'qty' | 'product' | 'return'; text: string; rate?: number }
export interface ReadPart { raw: string; plain: string; text: string; checks: ReadCheck[]; isReturn: boolean; when?: unknown }
export interface ReadItem { raw: string; itemText: string; qty: number | null; unit: string | null; focQty: number; focNote: string | null; checks: ReadCheck[]; isReturn: boolean }
export interface ReadOpts { isBookCode?: ((token: string) => boolean) | null; sizeOf?: (nouns: string[], n: number) => boolean; isBookUnit?: (word: string) => boolean; isBookSize?: (n: string, word: string) => boolean }
export function withoutListNumbers(lines: string[], opts?: ReadOpts): { body: string; listed: boolean; checks: ReadCheck[] }[];
export function readParts(body: string, opts?: { dashIsMinus?: boolean; split?: boolean }): ReadPart[];
export function readItems(parts: ReadPart[], opts?: ReadOpts): ReadItem[];
