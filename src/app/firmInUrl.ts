import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from './store';

export function useFirmInUrl(): void {
  const firm = useApp((s) => s.firm);
  const companies = useApp((s) => s.companies);
  const setFirm = useApp((s) => s.setFirm);
  const location = useLocation();
  const navigate = useNavigate();
  const lastFirm = useRef<string | null>(null);
  const drawnAt = window.location.href;

  useEffect(() => {
    if (!firm) return;
    const params = new URLSearchParams(location.search);
    const linked = params.get('firm');
    const firmJustChanged = lastFirm.current !== null && lastFirm.current !== firm;
    lastFirm.current = firm;
    if (linked && linked !== firm && !firmJustChanged) {
      if (companies.length === 0) return; 
      if (linked === '__combined__' || companies.some((c) => c.key === linked)) {
        setFirm(linked);
        // Not taken when this login may not open it, or when "all firms" is asked in a firm with one company.
        if (useApp.getState().firm !== firm) return;
      }
    }
    if (linked === firm) return;
    // A redirect (like /users to /team) has just moved on: do not pull it back.
    if (window.location.href !== drawnAt) return;
    params.set('firm', firm);
    navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace: true, state: location.state });
  }, [firm, companies, location.pathname, location.search, location.hash, location.state, navigate, setFirm]);
}
