import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { filterNavByRole, NAV } from '../../app/nav';
import { moduleClusterFor } from '../../app/moduleClusters';
import { useAuth } from '../../app/useAuth';
import { IconGrid } from '../ui/Icons';

export function ModuleViewSwitcher() {
  const { pathname } = useLocation();
  const { user, isCloud } = useAuth();
  const cluster = moduleClusterFor(pathname);
  if (!cluster) return null;

  const allowedPaths = new Set(filterNavByRole(NAV, user?.role, isCloud).flatMap((section) => section.items.map((item) => item.to)));
  const views = cluster.views.filter((view) => allowedPaths.has(view.to));
  if (views.length < 2) return null;

  return (
    <nav className="module-view-switcher" aria-label={`${cluster.label} views`}>
      <span className="module-view-label"><IconGrid width={14} height={14} /><b>{cluster.label}</b></span>
      <span className="module-view-set">
        {views.map((view) => (
          <NavLink key={view.to} to={view.to} className={({ isActive }) => `module-view-link ${isActive ? 'is-active' : ''}`}>
            {view.label}
          </NavLink>
        ))}
      </span>
    </nav>
  );
}
