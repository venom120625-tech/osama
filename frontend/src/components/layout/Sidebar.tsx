import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ScanSearch,
  Settings,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Briefcase,
  Megaphone,
  Users,
  Star
} from 'lucide-react';
import { Bot, CalendarClock, Inbox, LogOut, UserCog } from 'lucide-react';
import { Brand } from '../Brand';
import { SCREENING_TABS } from './ScreeningLayout';
import { useApplications } from '../AppsProvider';
import { ROLE_LABEL, useAuth } from '../../lib/auth';
import { activeJob, resetAll, useStore, pushToast } from '../../lib/store';
import { SHORTLIST_STAGES } from '../../lib/types';
import { useWings } from '../../lib/wings';

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ collapsed, onToggleCollapse }) => {
  const store = useStore();
  const { user, logout } = useAuth();
  const { newCount, rows } = useApplications();
  const { wingName } = useWings();
  const isEd = user?.role === 'ed';
  const { pathname } = useLocation();
  const job = activeJob(store);
  const outApps = new Set(rows.filter((r) => r.eligibility === 'not_eligible').map((r) => r.id)); // failed the degree check: not listed
  const totalCands = job?.candidates.filter((c) => !(c.appId && outApps.has(c.appId))).length ?? 0;
  const shortCount = job?.candidates.filter((c) => SHORTLIST_STAGES.includes(c.stage)).length ?? 0;
  const navItems: { label: string; path: string; icon: React.ElementType; badge?: number; green?: boolean; also?: string[] }[] = [
    { label: 'Dashboard', path: '/hiring', icon: LayoutDashboard },
    ...(isEd ? [] : [{ label: 'Advertisements', path: '/advertisements', icon: Megaphone }]),
    { label: 'Posts', path: '/jobs', icon: Briefcase, badge: store.jobs.length },
    { label: 'Applications', path: '/applications', icon: Inbox, badge: newCount || undefined, green: true },
    { label: 'Interviews & Messages', path: '/communication', icon: CalendarClock },

    // CV upload and ranking are tabs of one screen
    { label: 'CV Screening', path: SCREENING_TABS[0].path, icon: ScanSearch, also: SCREENING_TABS.map((t) => t.path) },
    { label: 'Candidates', path: '/candidates', icon: Users, badge: totalCands },
    { label: 'Shortlist', path: '/shortlist', icon: Star, badge: shortCount, green: true },
    { label: 'AI Assistant', path: '/assistant', icon: Bot },
    { label: 'Settings', path: '/settings', icon: Settings },
    ...(user?.role === 'admin' ? [{ label: 'User Management', path: '/users', icon: UserCog }] : []),
  ];

  return (
    <aside
      className={`fixed top-0 left-0 z-40 h-screen transition-all duration-300 border-r border-emerald-400/15 bg-[linear-gradient(180deg,_rgba(2,24,23,0.96),_rgba(2,17,16,0.96))] backdrop-blur-xl flex flex-col justify-between ${
        collapsed ? 'w-20' : 'w-64'
      }`}
    >
      <div className="flex-1 min-h-0 flex flex-col">
        <div className="h-20 shrink-0 px-4 flex items-center justify-between border-b border-emerald-400/15">
          <div className="flex items-center overflow-hidden">
            <Brand size={collapsed ? 36 : 42} showName={!collapsed} nameClass="text-[13px] text-white" />
          </div>
          <button
            onClick={onToggleCollapse}
            className="p-1.5 rounded-lg text-emerald-100/70 hover:text-white hover:bg-white/5 transition-colors"
          >
            {collapsed ? <ChevronRight className="w-5 h-5" /> : <ChevronLeft className="w-5 h-5" />}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar">
        {!collapsed && (
          <div className="px-3 pt-3 space-y-2">
            <NavLink to="/jobs" className="block rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <div className="text-[10px] font-bold tracking-[0.16em] text-emerald-200">ACTIVE JOB</div>
              <div className="mt-1 text-xs font-semibold truncate text-slate-100">{job ? job.title : 'None — create a job'}</div>
            </NavLink>
          </div>
        )}
        <nav className="p-3 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                title={collapsed ? item.label : undefined}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl font-medium text-sm transition-all duration-200 group relative ${
                    isActive || item.also?.some((p) => pathname === p || pathname.startsWith(p + '/'))
                      ? 'bg-gradient-to-r from-emerald-500/20 to-cyan-500/10 text-emerald-200 border border-emerald-400/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {!collapsed && item.badge !== undefined && <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${item.green ? 'bg-emerald-500/20 text-emerald-200' : 'bg-slate-700/80 text-slate-200'}`}>{item.badge}</span>}
              </NavLink>
            );
          })}
        </nav>
        </div>
      </div>

      <div className="shrink-0 p-3 border-t border-emerald-400/15 space-y-3">
        {!collapsed && (
          <button onClick={() => { if (confirm('Reset ALL screening data on this device? Applications from the candidate portal will be re-imported automatically.')) { resetAll(); pushToast('All data reset'); } }} className="w-full text-xs py-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-200 hover:bg-rose-500/15 transition-colors">Reset All Data</button>
        )}
        {!collapsed && (
          <div className="p-3 rounded-xl bg-[#0d2d2b]/80 border border-emerald-400/15 flex items-center gap-3">
            <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="text-xs min-w-0 flex-1">
              <NavLink to="/account" className="block font-semibold text-slate-100 truncate hover:text-emerald-200">{user?.full_name}</NavLink>
              <p className="text-emerald-100/60 text-[11px]">{user ? ROLE_LABEL[user.role] : ''}</p>
              {isEd && <p className="text-amber-200/80 text-[11px] truncate" title={wingName(user?.wing_id)}>{wingName(user?.wing_id) || 'No wing assigned'}</p>}
            </div>
            <button onClick={logout} title="Sign out" className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/5"><LogOut className="w-4 h-4" /></button>
          </div>
        )}
      </div>
    </aside>
  );
};
