import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { FilePlus2, Trophy } from 'lucide-react';

/** The CV screening tools, one sidebar entry: each tab keeps its own page and URL, so existing links still land on the right tab. */
export const SCREENING_TABS = [
  { label: 'Upload CVs (Job)', path: '/cv-upload', icon: FilePlus2 },
  { label: 'Candidate Ranking', path: '/ranking', icon: Trophy },
];

export const ScreeningLayout: React.FC = () => (
  <div className="space-y-5">
    <nav aria-label="CV screening" className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl border border-emerald-400/15 bg-[#0d2d2b]/60 w-fit max-w-full">
      {SCREENING_TABS.map(({ label, path, icon: Icon }) => (
        <NavLink
          key={path}
          to={path}
          className={({ isActive }) =>
            `flex items-center gap-2 px-3.5 py-2 rounded-xl text-sm font-medium border transition-colors ${
              isActive
                ? 'bg-gradient-to-r from-emerald-500/20 to-cyan-500/10 text-emerald-200 border-emerald-400/20'
                : 'border-transparent text-slate-300 hover:text-white hover:bg-white/5'
            }`
          }
        >
          <Icon className="w-4 h-4 shrink-0" />
          {label}
        </NavLink>
      ))}
    </nav>
    <Outlet />
  </div>
);
