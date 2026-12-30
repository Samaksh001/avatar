import { create } from 'zustand';

export interface CompareSheet {
  id: string;
  label: string;
  /** Report, company and dates, for the top of the sheet. */
  title?: string;
  columns: { key: string; header: string }[];
  rows: any[];
  addedAt: number;
}

interface CompareState {
  sheets: CompareSheet[];
  addSheet: (sheet: Omit<CompareSheet, 'id' | 'addedAt'>) => void;
  removeSheet: (id: string) => void;
  renameSheet: (id: string, label: string) => void;
  clearAll: () => void;
}

export const useCompareStore = create<CompareState>((set) => ({
  sheets: [],
  // The same rows added twice (a double click) are one sheet.
  addSheet: (sheet) => set((s) => (s.sheets.some((x) => x.title === sheet.title && JSON.stringify(x.rows) === JSON.stringify(sheet.rows)) ? s : {
    sheets: [...s.sheets, { ...sheet, id: `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, addedAt: Date.now() }],
  })),
  removeSheet: (id) => set((s) => ({ sheets: s.sheets.filter((x) => x.id !== id) })),
  renameSheet: (id, label) => set((s) => ({ sheets: s.sheets.map((x) => (x.id === id ? { ...x, label } : x)) })),
  clearAll: () => set({ sheets: [] }),
}));
