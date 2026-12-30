import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { activeJob, deleteJob, pushToast, setActiveJob, useStore } from '../lib/store';
import { SHORTLIST_STAGES, type Job } from '../lib/types';

/** Posts of all job advertisements (mirrored from the server), grouped by advertisement, for screening. */
export const JobsPage: React.FC = () => {
  const store = useStore();
  const isEd = useAuth().user?.role === 'ed'; // posts are created and edited by HR
  const navigate = useNavigate();
  const active = activeJob(store);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const groups = useMemo(() => {
    const m = new Map<string, Job[]>();
    for (const j of store.jobs) {
      const k = j.adTitle || 'Local jobs (this device only)';
      m.set(k, [...(m.get(k) || []), j]);
    }
    return [...m.entries()];
  }, [store.jobs]);

  const toggleJob = (id: string) => setSelectedIds((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  const selectAll = () => setSelectedIds(store.jobs.map((j) => j.id));
  const clearSelection = () => setSelectedIds([]);

  if (!store.jobs.length) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center">
        <p className="text-4xl mb-3">🗂</p>
        <h2 className="text-xl font-bold mb-2">No posts yet</h2>
        <p className="text-slate-400 mb-5">Create a job advertisement and add its posts. They appear here for CV screening.</p>
        <Link to="/advertisements" className="btn-primary inline-block px-5 py-2.5 rounded-xl text-sm font-semibold">Go to Advertisements</Link>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-extrabold">Posts <span className="text-slate-400 text-base font-medium">({store.jobs.length})</span></h1>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={selectAll} className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70 text-xs font-semibold">Select all</button>
          <button type="button" onClick={clearSelection} className="px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70 text-xs font-semibold">Clear</button>
          {!isEd && <Link to="/advertisements" className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold">Manage advertisements</Link>}
        </div>
      </div>
      {selectedIds.length > 0 && (
        <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 text-brand-200 px-3 py-2 text-xs font-medium">
          {selectedIds.length} post{selectedIds.length > 1 ? 's' : ''} selected
        </div>
      )}
      {groups.map(([adTitle, jobs]) => (
        <section key={adTitle} className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">{adTitle}</h2>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {jobs.map((j) => {
              const scores = j.candidates.map((c) => c.result.total);
              const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 0;
              const top = scores.length ? Math.max(...scores) : 0;
              const sl = j.candidates.filter((c) => SHORTLIST_STAGES.includes(c.stage)).length;
              const isActive = active?.id === j.id;
              return (
                <div key={j.id} className={`glass-card rounded-2xl p-5 flex flex-col gap-3 ${isActive ? 'ring-2 ring-brand-500' : ''}`}>
                  <div className="flex items-start justify-between gap-2">
                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input type="checkbox" checked={selectedIds.includes(j.id)} onChange={() => toggleJob(j.id)} className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-brand-500" />
                      <span className="sr-only">Select {j.title}</span>
                    </label>
                    <h3 className="font-bold leading-snug flex-1">{j.title}</h3>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      {isActive && <span className="text-[10px] px-2 py-0.5 rounded-full bg-brand-500/20 text-brand-300 font-semibold">ACTIVE</span>}
                      {j.postId && j.isActive === false && <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-700/60 text-slate-300 font-semibold">INACTIVE</span>}
                    </div>
                  </div>
                  {(j.packageEquivalent || j.vacancies) && (
                    <div className="text-xs text-slate-400">{[j.packageEquivalent, j.vacancies && `${j.vacancies} vacanc${j.vacancies === 1 ? 'y' : 'ies'}`].filter(Boolean).join(' · ')}</div>
                  )}
                  <div className="flex flex-wrap gap-1.5">
                    {j.required.slice(0, 5).map((s) => <span key={s} className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800/70 border border-slate-700">{s}</span>)}
                    {j.required.length > 5 && <span className="text-[11px] px-2 py-0.5 text-slate-400">+{j.required.length - 5}</span>}
                  </div>
                  <div className="grid grid-cols-4 gap-2 text-center text-xs">
                    {[['CVs', j.candidates.length], ['Shortlist+', sl], ['Avg', avg], ['Top', top]].map(([l, v]) => (
                      <div key={l as string} className="rounded-lg bg-slate-900/60 py-2"><div className="text-base font-bold">{v}</div><div className="text-slate-400">{l}</div></div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 mt-auto text-xs">
                    {!isActive && <button onClick={() => { setActiveJob(j.id); pushToast(`Active post: ${j.title}`); }} className="px-3 py-1.5 rounded-lg bg-brand-600 text-white font-semibold">Set Active</button>}
                    <button onClick={() => { setActiveJob(j.id); navigate('/candidates'); }} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">👥 Candidates</button>
                    {j.postId ? (
                      !isEd && <Link to="/advertisements" className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">✏️ Edit post</Link>
                    ) : (
                      <button onClick={() => { if (confirm(`Remove "${j.title}" and its ${j.candidates.length} candidates from this device?`)) deleteJob(j.id); }} className="px-3 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300">🗑 Remove</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};
