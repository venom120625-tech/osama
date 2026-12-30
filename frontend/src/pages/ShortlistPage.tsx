import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { CandidateCard } from '../components/CandidateCard';
import { CandidateModal } from '../components/CandidateModal';
import { exportShortlisted } from '../lib/ads';
import { exportCsv } from '../lib/csv';
import { activeJob, pushToast, useStore } from '../lib/store';
import { SHORTLIST_STAGES } from '../lib/types';

export const ShortlistPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  const [open, setOpen] = useState<string | null>(null);

  if (!job) {
    return <div className="glass-card rounded-2xl p-10 text-center"><Link to="/advertisements" className="text-brand-300 underline">Create a job advertisement and its posts first</Link></div>;
  }
  const short = job.candidates.filter((c) => SHORTLIST_STAGES.includes(c.stage));
  const rank = new Map([...job.candidates].sort((a, b) => b.result.total - a.result.total).map((c, i) => [c.id, i + 1]));

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold">Shortlist</h1>
          <p className="text-xs text-slate-400">{job.adTitle ? `${job.adTitle} · ` : ''}{job.title} · {short.length} candidate(s)</p>
        </div>
        <div className="flex gap-2">
          {job.postId && <button disabled={!short.length} onClick={() => exportShortlisted({ post_id: job.postId }).catch((e) => pushToast(e.message, 'err'))} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-40">⬇ Export Excel</button>}
          <button disabled={!short.length} onClick={() => exportCsv(job, short, `${job.title.replace(/\W+/g, '_')}_shortlist.csv`)} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700 disabled:opacity-40">⬇ CSV</button>
        </div>
      </div>
      {!short.length && <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Nobody shortlisted yet. Star candidates in <Link to="/candidates" className="text-brand-300 underline">Candidates</Link>.</div>}
      {SHORTLIST_STAGES.map((s) => {
        const group = short.filter((c) => c.stage === s).sort((a, b) => b.result.total - a.result.total);
        if (!group.length) return null;
        return (
          <section key={s} className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider text-slate-400">{s} ({group.length})</h2>
            {group.map((c) => <CandidateCard key={c.id} jobId={job.id} c={c} rank={rank.get(c.id)} onOpen={() => setOpen(c.id)} />)}
          </section>
        );
      })}
      {open && <CandidateModal jobId={job.id} candId={open} onClose={() => setOpen(null)} />}
    </div>
  );
};
