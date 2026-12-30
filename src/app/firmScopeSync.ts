import { useApp } from './store';
import { useAuth } from './useAuth';
import { firmOptions, resolveFirmSelection } from './firmScopeRules';


function reconcile(): void {
  const { firm, companies, setFirm } = useApp.getState();
  const { user, combinedEligible } = useAuth.getState();
  if (!user || companies.length === 0) return;
  const options = firmOptions(companies, user, combinedEligible);
  const resolved = resolveFirmSelection(firm, options);
  if (resolved !== firm) { setFirm(resolved); return; }
  const chosen = companies.find((c) => c.key === firm);
  if (chosen?.oldBooks && chosen.successor && options.some((o) => o.key === chosen.successor)) {
    const mark = `avatar.movedToNewBooks.${firm}`;
    let moved = false;
    try { moved = localStorage.getItem(mark) === chosen.successor; } catch { moved = false; }
    if (!moved) {
      try { localStorage.setItem(mark, chosen.successor); } catch {  }
      setFirm(chosen.successor);
    }
  }
}

let installed = false;

export function installFirmScopeSync(): () => void {
  if (installed) return () => {};
  installed = true;
  const stopAuth = useAuth.subscribe(reconcile);
  const stopApp = useApp.subscribe(reconcile);
  reconcile();
  return () => { stopAuth(); stopApp(); installed = false; };
}
