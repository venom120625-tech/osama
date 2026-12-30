import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CandidateModal } from '../components/CandidateModal';
import { ringColor } from '../components/CandidateCard';
import { activeJob, useStore } from '../lib/store';

const Panel: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <section className="glass-card rounded-2xl p-5 space-y-3"><h3 className="font-bold text-sm">{title}</h3>{children}</section>
);

export const ResumeAnalysisPage: React.FC = () => {
  const store = useStore();
  const { id } = useParams();
  const navigate = useNavigate();
  const [modal, setModal] = useState(false);
  const job = (id && store.jobs.find((j) => j.candidates.some((c) => c.id === id))) || activeJob(store);

  if (!job || !job.candidates.length) {
    return <div className="glass-card rounded-2xl p-10 text-center text-slate-400">No CVs to analyse yet. <Link to="/cv-upload" className="text-brand-300 underline">Upload CVs</Link></div>;
  }
  const ranked = [...job.candidates].sort((a, b) => b.result.total - a.result.total);
  const c = job.candidates.find((x) => x.id === id) || ranked[0];
  const r = c.result;
  const p = c.parsed;

  const detail: Record<string, string> = {
    required: `${r.matchedRequired.length} exact + ${r.relatedRequired.length} adjacent of ${job.required.length} required skills`,
    experience: r.parts.experience.excluded ? `Not scored for Assistant Manager posts (${r.experienceYears} yrs on the CV)` : `${r.experienceYears} yrs vs ${r.minExperience} required; ${Math.round(r.expRelevance * 100)}% of work history relevant`,
    nice: `${r.matchedNice.length} of ${job.nice.length} nice-to-have skills`,
    education: r.educationLabel,
    credentials: `${r.relevantCerts.length} relevant cert(s), ${r.relevantProjects.length} relevant project(s)`,
    keywords: `${r.matchedKeywords.length} of ${r.totalKeywords} keywords found`,
  };
  const questions = [
    ...r.missingRequired.slice(0, 3).map((s) => `Your CV doesn't mention ${s}. Have you used it, and how quickly could you pick it up?`),
    ...r.relatedRequired.slice(0, 2).map((s) => `You have ${s.via} experience — how would you apply it to ${s.skill}?`),
    ...p.jobs.slice(0, 1).map((j) => `Walk us through your most significant achievement as ${j.title}.`),
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Resume Analysis</h1>
          <p className="text-sm text-slate-400">{job.title}</p>
        </div>
        <div className="flex gap-2 text-sm">
          <select value={c.id} onChange={(e) => navigate(`/analysis/${e.target.value}`)} className="rounded-xl bg-slate-900/80 border border-slate-700 px-3 py-2">
            {ranked.map((x, i) => <option key={x.id} value={x.id}>#{i + 1} {x.parsed.name} — {x.result.total}</option>)}
          </select>
          <button onClick={() => setModal(true)} className="btn-primary px-4 py-2 rounded-xl font-semibold">Open full profile</button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="glass-card rounded-2xl p-6 text-center space-y-2">
          <div className="mx-auto w-36 h-36 rounded-full grid place-items-center" style={{ background: `conic-gradient(${ringColor(r.total)} ${r.total * 3.6}deg, rgba(148,163,184,.2) 0)` }}>
            <div className="w-28 h-28 rounded-full bg-[var(--card)] grid place-items-center"><div><div className="text-4xl font-extrabold" style={{ color: ringColor(r.total) }}>{r.total}</div><div className="text-xs text-slate-400">/100</div></div></div>
          </div>
          <div className="font-bold text-lg">{p.name}</div>
          <div className="text-xs text-slate-400">{r.grade} match · #{ranked.indexOf(c) + 1} of {ranked.length}</div>
          <div className="text-xs text-slate-400">{[p.email, p.phone].filter(Boolean).join(' · ')}</div>
          <div className="text-xs text-slate-500">{c.fileName} · {c.cvText.split(/\s+/).length} words</div>
        </section>
        <div className="lg:col-span-2"><Panel title="Score breakdown">
          {Object.entries(r.parts).map(([k, v]) => (
            <div key={k} className="space-y-1">
              <div className="flex justify-between text-xs"><span className="font-semibold">{v.label} <span className="text-slate-500">({v.weight}%)</span></span><b>{v.pct}%</b></div>
              <div className="h-2 rounded-full bg-slate-800"><div className="h-full rounded-full" style={{ width: v.pct + '%', background: ringColor(v.pct) }} /></div>
              <div className="text-[11px] text-slate-400">{detail[k]}</div>
            </div>
          ))}
        </Panel></div>
      </div>

      <Panel title="AI summary"><p className="text-sm leading-relaxed">{c.summary}</p></Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Strengths"><ul className="space-y-1 text-sm text-emerald-300">{r.strengths.map((s) => <li key={s}>✓ {s}</li>)}{!r.strengths.length && <li className="text-slate-500">None detected</li>}</ul></Panel>
        <Panel title="Watch-outs"><ul className="space-y-1 text-sm text-amber-300">{r.weaknesses.map((s) => <li key={s}>⚠ {s}</li>)}{!r.weaknesses.length && <li className="text-slate-500">None</li>}</ul></Panel>
      </div>

      <Panel title="Skill match against job requirements">
        <div className="flex flex-wrap gap-1.5">
          {r.matchedRequired.map((s) => <span key={s} className="text-xs px-2.5 py-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">✓ {s}</span>)}
          {r.relatedRequired.map((s) => <span key={s.skill} className="text-xs px-2.5 py-1 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300">≈ {s.skill} (via {s.via})</span>)}
          {r.missingRequired.map((s) => <span key={s} className="text-xs px-2.5 py-1 rounded-full border border-rose-500/40 bg-rose-500/10 text-rose-300">✗ {s}</span>)}
        </div>
        <div className="text-xs text-slate-400">All skills found in CV: {p.skills.join(', ') || '—'}</div>
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Work history">
          {p.jobs.length ? p.jobs.map((j, i) => <div key={i} className="text-sm"><b>{j.title}</b>{j.company && ` · ${j.company}`}<div className="text-xs text-slate-400">{(j.months / 12).toFixed(1)} yrs{j.current ? ' · current' : ''}</div></div>) : <p className="text-sm text-slate-500">No structured work history detected.</p>}
        </Panel>
        <Panel title="Education, certifications & projects">
          <div className="text-sm">{r.educationLabel}{p.education.institution && ` · ${p.education.institution}`}{p.education.year && ` · ${p.education.year}`}</div>
          {p.certifications.map((x) => <div key={x} className="text-xs text-slate-300">🏅 {x}</div>)}
          {p.projects.slice(0, 5).map((x) => <div key={x} className="text-xs text-slate-300">🛠 {x}</div>)}
        </Panel>
      </div>

      {questions.length > 0 && <Panel title="Suggested interview questions"><ol className="list-decimal pl-5 space-y-1 text-sm">{questions.map((q) => <li key={q}>{q}</li>)}</ol></Panel>}

      {modal && <CandidateModal jobId={job.id} candId={c.id} onClose={() => setModal(false)} />}
    </div>
  );
};
