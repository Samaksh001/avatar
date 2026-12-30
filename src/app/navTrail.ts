import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { create } from 'zustand';
import { findNavCrumb, workspacePath } from './nav';

interface NavTrailState {
  depth: number;
  previous: string;
  record: (pathname: string) => void;
}

export const useNavTrail = create<NavTrailState>((set, get) => ({
  depth: 0,
  previous: '',
  record: (pathname) => {
    const { depth, previous } = get();
    if (pathname === previous && depth > 0) return;
    set({ depth: depth + 1, previous: pathname });
  },
}));

export function useRecordNavTrail(): void {
  const location = useLocation();
  const record = useNavTrail((s) => s.record);
  useEffect(() => { record(location.pathname); }, [location.pathname, record]);
}

export interface BackTarget {
  kind: 'history' | 'up';
  label: string;
  to: string;
  go: () => void;
}

export function useBackTarget(): BackTarget | null {
  const navigate = useNavigate();
  const location = useLocation();
  const depth = useNavTrail((s) => s.depth);
  const crumb = findNavCrumb(location.pathname);

  if (location.pathname === '/' || location.pathname === '') return null;

  if (depth > 1) {
    return { kind: 'history', label: 'Back', to: '', go: () => navigate(-1) };
  }
  const up = crumb.workspace ? workspacePath(crumb.workspace) : '/';
  const label = crumb.workspace || 'Dashboard';
  return { kind: 'up', label, to: up, go: () => navigate(up) };
}
