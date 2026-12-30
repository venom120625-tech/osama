import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { stageStyle, ringColor } from '../components/CandidateCard';
import { CompareModal } from '../components/CandidateModal';
import { exportCsv } from '../lib/csv';
import { activeJob, setActiveJob, useStore } from '../lib/store';

export const CandidateRankingPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  const navigate = useNavigate();
  const [sel, setSel] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);

  if (!job) {
    return <div className="glass-card rounded-2xl p-10 text-center"><Link to="/advertisements" className="text-brand-300 underline">Create a job advertisement with its posts to see the ranking</Link></div>;
  }
  const ranked = [...job.candidates].sort((a, b) => b.result.total - a.result.total);
  const bestExp = ranked.length ? Math.max(...ranked.map((c) => c.parsed.experienceYears)) : 0;
  const bestSkills = ranked.length ? Math.max(...ranked.map((c) => c.result.matchedRequired.length)) : 0;
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length < 3 ? [...s, id] : s));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Candidate Ranking</h1>
          <p className="text-sm text-slate-400">Leaderboard of uploaded CVs scored against the selected job.</p>
        </div>
        <div className="flex gap-2 text-sm">
          <select value={job.id} onChange={(e) => { setActiveJob(e.target.value); setSel([]); }} className="rounded-xl bg-slate-900/80 border border-slate-700 px-3 py-2">
            {store.jobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.candidates.length})</option>)}
          </select>
          <button disabled={sel.length < 2} onClick={() => setCompare(true)} className="px-4 py-2 rounded-xl bg-slate-800 border border-slate-700 disabled:opacity-40">Compare ({sel.length}/3)</button>
          <button disabled={!ranked.length} onClick={() => exportCsv(job, ranked)} className="btn-primary px-4 py-2 rounded-xl font-semibold disabled:opacity-40">⬇ Export CSV</button>
        </div>
      </div>

      {!ranked.length ? (
        <div className="glass-card rounded-2xl p-10 text-center text-slate-400">No CVs uploaded for this job yet. <Link to="/cv-upload" className="text-brand-300 underline">Upload CVs</Link></div>
      ) : (
        <div className="glass-card rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 text-left"><tr>
              {['', 'Rank', 'Candidate', 'Score', 'Required skills', 'Experience', 'Education', 'Stage', ''].map((h, i) => <th key={i} className="px-4 py-3 font-semibold">{h}</th>)}
            </tr></thead>
            <tbody>
              {ranked.map((c, i) => (
                <tr key={c.id} className="border-t border-slate-800 hover:bg-slate-800/40">
                  <td className="px-4"><input type="checkbox" checked={sel.includes(c.id)} onChange={() => toggle(c.id)} /></td>
                  <td className="px-4 font-bold">{i === 0 ? '🏆' : `#${i + 1}`}</td>
                  <td className="px-4 py-3">
                    <div className="font-semibold">{c.parsed.name}</div>
                    <div className="flex gap-1 mt-0.5">
                      {i === 0 && <span className="text-[10px] px-1.5 rounded bg-amber-500/20 text-amber-300">Best Candidate</span>}
                      {c.parsed.experienceYears === bestExp && bestExp > 0 && <span className="text-[10px] px-1.5 rounded bg-sky-500/20 text-sky-300">Most Experience</span>}
                      {c.result.matchedRequired.length === bestSkills && bestSkills > 0 && <span className="text-[10px] px-1.5 rounded bg-emerald-500/20 text-emerald-300">Best Skill Match</span>}
                    </div>
                  </td>
                  <td className="px-4">
                    <div className="flex items-center gap-2"><b style={{ color: ringColor(c.result.total) }}>{c.result.total}</b>
                      <div className="w-24 h-1.5 rounded-full bg-slate-800"><div className="h-full rounded-full" style={{ width: c.result.total + '%', background: ringColor(c.result.total) }} /></div>
                      <span className="text-xs text-slate-400">{c.result.grade}</span></div>
                  </td>
                  <td className="px-4">{c.result.matchedRequired.length + c.result.relatedRequired.length}/{job.required.length}</td>
                  <td className="px-4">{c.parsed.experienceYears} yrs</td>
                  <td className="px-4 text-xs">{c.parsed.education.label || '—'}{c.parsed.education.field && ` · ${c.parsed.education.field}`}</td>
                  <td className="px-4"><span className={`text-[10px] px-2 py-0.5 rounded-full uppercase font-semibold ${stageStyle[c.stage]}`}>{c.stage}</span></td>
                  <td className="px-4"><button onClick={() => navigate(`/analysis/${c.id}`)} className="text-xs text-brand-300 underline">Analysis →</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {compare && <CompareModal jobId={job.id} ids={sel} onClose={() => setCompare(false)} />}
    </div>
  );
};
