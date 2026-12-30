import React from 'react';
import { setStage, toggleStage, updateCandidate, deleteCandidates } from '../lib/store';
import { ratingAverage } from '../lib/ratings';
import type { Candidate, Stage } from '../lib/types';

export const ringColor = (n: number) => (n >= 80 ? '#10b981' : n >= 60 ? '#6366f1' : n >= 40 ? '#f59e0b' : '#ef4444');

export const stageStyle: Record<Stage, string> = {
  new: 'bg-slate-700/50 text-slate-300',
  shortlisted: 'bg-emerald-500/15 text-emerald-300',
  interview: 'bg-sky-500/15 text-sky-300',
  offer: 'bg-purple-500/15 text-purple-300',
  hired: 'bg-emerald-500/25 text-emerald-200',
  hold: 'bg-amber-500/15 text-amber-300',
  rejected: 'bg-rose-500/15 text-rose-300',
};

const AI_BADGE: Record<NonNullable<Candidate['aiEval']>['verdict'], [string, string]> = {
  strong_yes: ['AI: strong', 'bg-emerald-500/15 text-emerald-300'],
  yes: ['AI: advance', 'bg-sky-500/15 text-sky-300'],
  maybe: ['AI: borderline', 'bg-amber-500/15 text-amber-300'],
  no: ['AI: not a fit', 'bg-rose-500/15 text-rose-300'],
};

export const avgRating = (c: Candidate) => ratingAverage(c);

interface Props {
  jobId: string;
  c: Candidate;
  rank?: number;
  selected?: boolean;
  onSelect?: (v: boolean) => void;
  onOpen: () => void;
  onPer?: () => void;
  hideReferrer?: boolean;
}

export const CandidateCard: React.FC<Props> = ({ jobId, c, rank, selected, onSelect, onOpen, onPer, hideReferrer }) => {
  const r = c.result;
  const p = c.parsed;
  const act = (s: Stage, label: string, title: string) => (
    <button title={title} onClick={(e) => { e.stopPropagation(); toggleStage(jobId, c.id, s); }} className={`w-10 h-10 rounded-xl text-sm border transition ${c.stage === s ? 'bg-brand-600 border-brand-500 text-white' : 'bg-slate-800/70 border-slate-700 hover:border-slate-500'}`}>
      {label}
    </button>
  );
  const rating = avgRating(c);
  return (
    <div onClick={onOpen} className="glass-card rounded-2xl p-4 flex items-center gap-4 cursor-pointer">
      {onSelect && <input type="checkbox" checked={!!selected} onClick={(e) => e.stopPropagation()} onChange={(e) => onSelect(e.target.checked)} className="h-4 w-4 shrink-0" />}
      <div className="shrink-0 text-center">
        <div className="relative w-16 h-16 rounded-full grid place-items-center" style={{ background: `conic-gradient(${ringColor(r.total)} ${r.total * 3.6}deg, rgba(148,163,184,.2) 0)` }}>
          <div className="w-[52px] h-[52px] rounded-full bg-[var(--card)] grid place-items-center leading-none"><div><div className="font-extrabold text-base" style={{ color: ringColor(r.total) }}>{r.total}</div><div className="text-[8px] text-slate-400">/100</div></div></div>
        </div>
        {rank && <div className="text-[10px] text-slate-400 mt-1">#{rank}</div>}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-bold">{p.name}</h3>
          <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-bold uppercase border border-current/20 ${stageStyle[c.stage]}`}>{c.stage}</span>
          {c.referredBy && !hideReferrer && (
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300">👤 {c.referredBy}
              <button className="ml-1" onClick={(e) => { e.stopPropagation(); updateCandidate(jobId, c.id, { referredBy: '' }); }}>×</button>
            </span>
          )}
          {rating > 0 && <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300">★ {rating.toFixed(1)}</span>}
          {c.notes.length > 0 && <span className="text-[10px] text-slate-400">📝 {c.notes.length}</span>}
          {c.aiEval && <span title={`AI evaluation · ${c.aiEval.confidence}% confidence`} className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${AI_BADGE[c.aiEval.verdict][1]}`}>✨ {AI_BADGE[c.aiEval.verdict][0]}</span>}
        </div>
        <div className="text-xs text-slate-400 flex flex-wrap gap-x-2">
          {p.email && <span>✉ {p.email}</span>}
          {p.phone && <span>· 📞 {p.phone}</span>}
          <span>· 💼 ~{p.experienceYears} yrs</span>
          {p.education.label && <span>· 🎓 {p.education.label}&apos;s{p.education.field ? ` · ${p.education.field}` : ''}</span>}
          {p.certifications.length > 0 && <span>· 🏅 {p.certifications.length} cert(s)</span>}
          {p.linkedin && <span>· in</span>}
          {p.github && <span>· gh</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {r.matchedRequired.map((s) => <span key={s} className="text-[11px] px-2.5 py-0.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 text-emerald-300">✓ {s}</span>)}
          {r.relatedRequired.map((s) => <span key={s.skill} title={`via ${s.via}`} className="text-[11px] px-2.5 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-300">≈ {s.skill}</span>)}
          {r.missingRequired.map((s) => <span key={s} className="text-[11px] px-2.5 py-0.5 rounded-full border border-rose-500/40 bg-rose-500/10 text-rose-300">✗ {s}</span>)}
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        {act('shortlisted', '⭐', 'Shortlist')}
        {act('hired', '💼', 'Hire')}
        {onPer && <button title="Performance Evaluation Report" onClick={(e) => { e.stopPropagation(); onPer(); }} className="h-10 px-3 rounded-xl text-xs font-semibold border border-sky-500/50 bg-sky-500/10 text-sky-300">📊 PER</button>}
        {act('hold', '⏸', 'Hold')}
        {act('rejected', '✗', 'Reject')}
        <button title="Delete" onClick={(e) => { e.stopPropagation(); if (confirm(`Delete ${p.name}?`)) deleteCandidates(jobId, [c.id]); }} className="w-10 h-10 rounded-xl text-sm border bg-slate-800/70 border-slate-700 hover:border-rose-500">🗑</button>
      </div>
    </div>
  );
};

export { setStage };
