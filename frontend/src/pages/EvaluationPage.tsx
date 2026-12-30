import React from 'react';
import { Link } from 'react-router-dom';
import { ringColor } from '../components/CandidateCard';
import { activeJob, useStore } from '../lib/store';
import { STAGES } from '../lib/types';

const Bar: React.FC<{ label: string; value: number; max?: number; color?: string; suffix?: string }> = ({ label, value, max = 100, color = 'var(--primary)', suffix = '%' }) => (
  <div className="flex items-center gap-3 text-xs">
    <span className="w-40 shrink-0 truncate">{label}</span>
    <div className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full rounded-full" style={{ width: (max ? Math.min(100, (value / max) * 100) : 0) + '%', background: color }} /></div>
    <span className="w-12 text-right font-semibold">{value}{suffix}</span>
  </div>
);
const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="glass-card rounded-2xl p-5 space-y-3"><h3 className="font-bold text-sm">{title}</h3>{children}</section>
);

export const EvaluationPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  if (!job || !job.candidates.length) {
    return <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Nothing to evaluate yet. <Link to="/cv-upload" className="text-brand-300 underline">Upload CVs</Link> against a job first.</div>;
  }
  const cs = job.candidates;
  const n = cs.length;
  const pct = (x: number) => Math.round((x / n) * 100);
  const avg = (f: (c: (typeof cs)[number]) => number) => Math.round((cs.reduce((a, c) => a + f(c), 0) / n) * 10) / 10;
  const scores = cs.map((c) => c.result.total);
  const sorted = [...scores].sort((a, b) => a - b);
  const median = sorted[Math.floor(n / 2)];
  // criteria the post doesn't score (experience for Assistant Manager) have no averages to show
  const parts = (Object.keys(cs[0].result.parts) as (keyof (typeof cs)[0]['result']['parts'])[]).filter((k) => !cs[0].result.parts[k].excluded);
  const grades = ['Excellent', 'Good', 'Partial', 'Weak'] as const;
  const gradeColor = { Excellent: '#10b981', Good: '#6366f1', Partial: '#f59e0b', Weak: '#ef4444' };

  const coverage = job.required.map((s) => {
    const name = s.toLowerCase();
    const exact = cs.filter((c) => c.result.matchedRequired.some((m) => m.toLowerCase() === name)).length;
    const related = cs.filter((c) => c.result.relatedRequired.some((m) => m.skill.toLowerCase() === name)).length;
    return { s, exact, related };
  });

  const quality: [string, number][] = [
    ['Email extracted', cs.filter((c) => c.parsed.email).length],
    ['Phone extracted', cs.filter((c) => c.parsed.phone).length],
    ['Work history parsed', cs.filter((c) => c.parsed.jobs.length).length],
    ['Education detected', cs.filter((c) => c.parsed.education.level).length],
    ['Skills detected', cs.filter((c) => c.parsed.skills.length).length],
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-extrabold">Evaluation</h1>
        <p className="text-sm text-slate-400">How the {n} uploaded CV(s) performed against <span className="text-brand-300">{job.title}</span>, and how well they parsed.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[['CVs evaluated', n], ['Average score', avg((c) => c.result.total)], ['Median', median], ['Highest', Math.max(...scores)], ['Lowest', Math.min(...scores)]].map(([l, v]) => (
          <div key={l as string} className="glass-card rounded-2xl p-4"><div className="text-3xl font-extrabold">{v}</div><div className="text-xs text-slate-400 mt-1">{l}</div></div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Average score per factor">
          {parts.map((k) => <Bar key={k} label={`${cs[0].result.parts[k].label} (${cs[0].result.parts[k].weight}%)`} value={avg((c) => c.result.parts[k].pct)} color={ringColor(avg((c) => c.result.parts[k].pct))} />)}
        </Panel>
        <Panel title="Grade distribution">
          {grades.map((g) => <Bar key={g} label={g} value={cs.filter((c) => c.result.grade === g).length} max={n} color={gradeColor[g]} suffix="" />)}
        </Panel>
        <Panel title="Required-skill coverage across the pool">
          {coverage.map(({ s, exact, related }) => <Bar key={s} label={s} value={pct(exact + related * 0.5)} color={ringColor(pct(exact + related * 0.5))} />)}
          <p className="text-[11px] text-slate-500">Adjacent skills count as half. Low bars show skills that are scarce in the pool.</p>
        </Panel>
        <Panel title="Pipeline stages">
          {STAGES.map((s) => <Bar key={s} label={s} value={cs.filter((c) => c.stage === s).length} max={n} suffix="" />)}
        </Panel>
        <Panel title="Parsing quality">
          {quality.map(([l, v]) => <Bar key={l} label={l} value={pct(v)} color={ringColor(pct(v))} />)}
          <p className="text-[11px] text-slate-500">Low values usually mean scanned/image CVs or unusual layouts — check those files manually.</p>
        </Panel>
        <Panel title="Most common missing skills">
          {(() => {
            const m = new Map<string, number>();
            cs.forEach((c) => c.result.missingRequired.forEach((s) => m.set(s, (m.get(s) || 0) + 1)));
            const top = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
            return top.length ? top.map(([s, v]) => <Bar key={s} label={s} value={pct(v)} color="#ef4444" />) : <p className="text-xs text-slate-500">No required skills are missing across the pool.</p>;
          })()}
        </Panel>
      </div>
    </div>
  );
};
