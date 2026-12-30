import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Company, DateRange } from '../types';
import type { RangePreset } from '../utils/dateRanges';
import { presetToRange } from '../utils/dateRanges';
import { clearCache } from '../services/cache';

interface AppState {
  companies: Company[];
  firm: string;            
  godown: string;          
  dataPath: string;
  dataAvailable: boolean;
  useSample: boolean;
  theme: 'light' | 'dark';
  themePicked: boolean;

  preset: RangePreset;
  range: DateRange | null;
  refreshTick: number;

  setCompanies: (c: Company[], dataPath: string, available: boolean) => void;
  setFirm: (f: string) => void;
  setGodown: (g: string) => void;
  setPreset: (p: RangePreset) => void;
  setCustomRange: (r: DateRange) => void;
  setTheme: (t: 'light' | 'dark') => void;
  followDeviceTheme: () => void;
  setUseSample: (v: boolean) => void;
  refresh: () => void;
}

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      companies: [],
      firm: '__combined__',
      godown: '',
      dataPath: '',
      dataAvailable: true,
      useSample: false,
      theme: 'light',
      themePicked: false,
      preset: 'thisFY',
      range: presetToRange('thisFY'),
      refreshTick: 0,

      setCompanies: (companies, dataPath, dataAvailable) => {
        const { firm } = get();
        const valid = firm === '__combined__' || companies.some((c) => c.key === firm);
        set({ companies, dataPath, dataAvailable, firm: valid ? firm : '__combined__' });
      },
      setFirm: (firm) => set({ firm, godown: '' }),
      setGodown: (godown) => set({ godown }),
      setPreset: (preset) => set({ preset, range: presetToRange(preset) }),
      setCustomRange: (range) => set({ preset: 'custom', range }),
      setTheme: (theme) => {
        document.documentElement.classList.toggle('dark', theme === 'dark');
        set({ theme, themePicked: true });
      },
      followDeviceTheme: () => set({ themePicked: false }),
      setUseSample: (useSample) => set({ useSample }),
      refresh: () => { clearCache(); set({ refreshTick: get().refreshTick + 1 }); },
    }),
    {
      name: 'avatar-bi',
      partialize: (s) => ({
        firm: s.firm, godown: s.godown, preset: s.preset, range: s.range, theme: s.theme, themePicked: s.themePicked,
        companies: s.companies, dataPath: s.dataPath, dataAvailable: s.dataAvailable,
      }),
      onRehydrateStorage: () => (state) => {
        if (state && state.preset && state.preset !== 'custom') {
          state.range = presetToRange(state.preset);
        }
      },
    },
  ),
);
