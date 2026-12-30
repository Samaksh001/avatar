export function searchWords(query: string): string[];
export function matchKind(query: string, text: string): '' | 'word' | 'loose';
export function orderResults<T>(pages: T[], records: T[], loose: T[], settled?: boolean): T[];
