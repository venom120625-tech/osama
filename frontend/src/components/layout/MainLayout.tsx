import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { Sidebar } from './Sidebar';
import { Navbar } from './Navbar';
import { Toaster } from '../Toaster';
import { AppsProvider } from '../AppsProvider';
import { useStoreReady } from '../../lib/store';

export const MainLayout: React.FC = () => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const ready = useStoreReady(); // the saved workspace (jobs, candidates) is read from IndexedDB first

  return (
    <AppsProvider>
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(43,183,156,0.20),_transparent_28%),linear-gradient(135deg,_#021817_0%,_#041d1d_30%,_#031a18_100%)] text-slate-100 flex font-sans antialiased selection:bg-emerald-500 selection:text-white">
      <Sidebar
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
      />

      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-300 ${
          sidebarCollapsed ? 'ml-20' : 'ml-64'
        }`}
      >
        <Navbar sidebarCollapsed={sidebarCollapsed} />

        <main className="pt-24 px-4 md:px-6 pb-8 flex-1 w-full">
          {ready ? <Outlet /> : <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Loading…</div>}
        </main>
      </div>
      <Toaster />
    </div>
    </AppsProvider>
  );
};
