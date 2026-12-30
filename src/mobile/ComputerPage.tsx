import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../app/useAuth';
import { findNavCrumb } from '../app/nav';
import { pcPathOpen } from '../app/routeAccess';
import { setPcMode } from '../app/pcMode';

/** A link to a computer page, opened on a phone. It offers the full page instead of dropping the link. */
export function ComputerPage() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { user, permissions } = useAuth();
  const page = pathname === '/' || pathname.startsWith('/m/') ? '' : findNavCrumb(pathname).label;
  if (!page || !pcPathOpen(user?.role, pathname, permissions)) return <Navigate to="/m" replace />;
  return (
    <div className="card m-4 space-y-3 p-4">
      <p className="text-sm text-[var(--text)]">This link opens a page made for the computer. You can still open it here; turn the phone sideways to see more.</p>
      <button type="button" className="btn-primary min-h-[44px] w-full justify-center" onClick={() => setPcMode(true)}>Open the full page</button>
      <button type="button" className="btn-outline min-h-[44px] w-full justify-center" onClick={() => nav('/m')}>Go to phone home</button>
    </div>
  );
}
