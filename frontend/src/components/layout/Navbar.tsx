import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Server } from 'lucide-react';
import { ROLE_LABEL, useAuth } from '../../lib/auth';

interface NavbarProps {
  sidebarCollapsed: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({ sidebarCollapsed }) => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');

  return (
    <header
      className={`fixed top-0 right-0 z-30 h-20 transition-all duration-300 border-b border-emerald-400/15 bg-[linear-gradient(90deg,_rgba(2,24,23,0.92),_rgba(2,38,36,0.82))] backdrop-blur-xl px-6 flex items-center justify-between ${
        sidebarCollapsed ? 'left-20' : 'left-64'
      }`}
    >
      <form onSubmit={(e) => { e.preventDefault(); navigate(`/candidates?q=${encodeURIComponent(searchQuery.trim())}`); }} className="relative w-72 md:w-[420px] xl:w-[540px]">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-200/70" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search candidates by name, domain, or skills..."
          className="w-full rounded-xl border border-emerald-400/20 bg-[#0d2d2b]/80 py-2.5 pl-10 pr-4 text-xs text-slate-100 placeholder:text-emerald-100/45 outline-none transition focus:border-emerald-300/60"
        />
      </form>

      <div className="flex items-center gap-4">
        <div className="hidden sm:flex items-center gap-2 rounded-full border border-emerald-400/20 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-medium text-emerald-100">
          <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.9)]" />
          <Server className="h-3.5 w-3.5" />
          <span>{user?.full_name} · {user ? ROLE_LABEL[user.role] : ''}</span>
        </div>
      </div>
    </header>
  );
};
