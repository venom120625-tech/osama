import React, { useMemo, useState } from 'react';
import { AlertTriangle, BadgeCheck, Copy, Crosshair, HelpCircle, Loader2, NotebookPen, ShieldCheck, Sparkles } from 'lucide-react';
import { ApiError } from '../lib/http';
import { detectRedFlags, jobSig, runAiEvaluation, type FlagSeverity } from '../lib/redflags';
import { pushToast, updateCandidate } from '../lib/store';
import type { AiEvaluation, Candidate, EvidenceCheck, Job, Verdict } from '../lib/types';

const VERDICT: Record<Verdict, { label: string; cls: string }> = {
  strong_yes: { label: 'Strong hire signal', cls: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' },
  yes: { label: 'Advance', cls: 'border-sky-500/50 bg-sky-500/15 text-sky-300' },
  maybe: { label: 'Borderline', cls: 'border-amber-500/50 bg-amber-500/15 text-amber-300' },
  no: { label: 'Not a fit', cls: 'border-rose-500/50 bg-rose-500/15 text-rose-300' },
};

const SEVERITY: Record<FlagSeverity, string> = {
  high: 'border-l-rose-500 text-rose-200',
  medium: 'border-l-amber-500 text-amber-200',
  low: 'border-l-slate-500 text-slate-300',
};

const STATUS = { met: { icon: '✓', cls: 'text-emerald-300' }, partial: { icon: '≈', cls: 'text-amber-300' }, not_met: { icon: '✗', cls: 'text-rose-300' } } as const;

const CHECK: Record<EvidenceCheck, { label: string; cls: string; title: string } | null> = {
  verified: { label: 'verified', cls: 'bg-emerald-500/15 text-emerald-300', title: 'Quote found word-for-word in the CV' },
  paraphrased: { label: 'paraphrased', cls: 'bg-amber-500/15 text-amber-300', title: 'Most words appear in the CV, but not as an exact quote' },
  unverified: { label: 'not in CV', cls: 'bg-rose-500/15 text-rose-300', title: 'The AI cited text that does not appear in the CV — ignore this evidence' },
  none: null,
};

const H: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = 'text-slate-400' }) => (
  <h5 className={`text-[11px] font-bold uppercase tracking-wider ${className}`}>{children}</h5>
);

/** onShowQuotes: highlight these passages of the CV (the quotes the AI based a requirement on). */
export const AiEvaluationPanel: React.FC<{ job: Job; cand: Candidate; onShowQuotes?: (quotes: string[]) => void }> = ({ job, cand, onShowQuotes }) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const flags = useMemo(() => detectRedFlags(cand.parsed, cand.cvText), [cand.parsed, cand.cvText]);
  const ev = cand.aiEval;
  const stale = !!ev && ev.jobSig !== jobSig(job);

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const result = await runAiEvaluation(job, cand);
      updateCandidate(job.id, cand.id, { aiEval: result });
      pushToast(`AI evaluation ready for ${cand.parsed.name}`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Evaluation failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const questionsText = (e: AiEvaluation) => e.questions.map((q, i) => `${i + 1}. ${q.question}\n   Probes: ${q.purpose}\n   Listen for: ${q.listen_for}`).join('\n');
  const copyQuestions = async (e: AiEvaluation) => {
    try { await navigator.clipboard.writeText(questionsText(e)); pushToast('Interview questions copied'); } catch { pushToast('Could not copy to clipboard', 'warn'); }
  };
  const saveToNotes = (e: AiEvaluation) => {
    updateCandidate(job.id, cand.id, { notes: [...cand.notes, { id: String(Date.now()), text: `Interview plan:\n${questionsText(e)}`, at: Date.now() }] });
    pushToast('Interview questions added to recruiter notes');
  };

  return (
    <div className="space-y-4 rounded-xl border border-violet-500/30 bg-violet-500/5 p-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h4 className="text-xs font-bold uppercase tracking-wider text-violet-300 flex items-center gap-2"><Sparkles className="w-4 h-4" /> AI deep evaluation</h4>
        <button onClick={run} disabled={busy} className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-60 text-white flex items-center gap-1.5">
          {busy ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Evaluating…</> : ev ? 'Re-evaluate' : 'Run evaluation'}
        </button>
      </div>

      {/* rule-based checks: always shown, no AI involved */}
      <div className="space-y-1.5">
        <H className="text-amber-400">Red flags · automatic checks ({flags.length})</H>
        {!flags.length && <p className="text-xs text-slate-400 flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> No gaps, overlaps, job-hopping or inflated experience claims detected in the dated history.</p>}
        {flags.map((f, i) => (
          <div key={i} className={`text-xs rounded-lg border border-slate-700 border-l-4 px-3 py-1.5 flex items-center gap-2 ${SEVERITY[f.severity]}`}>
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />{f.detail}<span className="ml-auto text-[10px] uppercase opacity-70">{f.severity}</span>
          </div>
        ))}
      </div>

      {error && <p className="text-xs text-rose-300 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2">{error}</p>}
      {!ev && !busy && !error && <p className="text-xs text-slate-400">Run the evaluation to have the AI check each requirement against quotes from the CV, list strengths and concerns, and write interview questions that target this candidate&apos;s gaps and red flags.</p>}

      {ev && (
        <div className={`space-y-4 ${busy ? 'opacity-50' : ''}`}>
          {stale && <p className="text-xs text-amber-300">⚠ The job requirements changed after this evaluation — re-evaluate for up-to-date results.</p>}
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-xs font-bold px-3 py-1 rounded-full border ${VERDICT[ev.verdict].cls}`}>{VERDICT[ev.verdict].label}</span>
            <span className="text-xs text-slate-300">Confidence <b>{ev.confidence}%</b></span>
            <span className="text-xs text-slate-300 flex items-center gap-1" title="Share of the AI's quotes that appear word-for-word in the CV">
              <BadgeCheck className={`w-3.5 h-3.5 ${ev.groundedness >= 80 ? 'text-emerald-400' : ev.groundedness >= 50 ? 'text-amber-400' : 'text-rose-400'}`} /> Evidence grounded <b>{ev.groundedness}%</b>
            </span>
          </div>
          {ev.summary && <p className="text-sm leading-relaxed">{ev.summary}</p>}

          {ev.requirements.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <H>Requirement evidence</H>
                {onShowQuotes && ev.requirements.some((r) => r.evidence && r.evidence_check !== 'unverified') && (
                  <button onClick={() => onShowQuotes(ev.requirements.filter((r) => r.evidence && r.evidence_check !== 'unverified').map((r) => r.evidence))}
                    className="text-[11px] px-2 py-1 rounded-md border border-slate-700 bg-slate-800/70 flex items-center gap-1 hover:border-indigo-400"><Crosshair className="w-3 h-3" /> Show all quotes in CV</button>
                )}
              </div>
              <div className="rounded-lg border border-slate-700 divide-y divide-slate-800">
                {ev.requirements.map((r, i) => {
                  const chk = CHECK[r.evidence_check];
                  return (
                    <div key={i} className="px-3 py-2 text-xs space-y-1">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold ${STATUS[r.status].cls}`}>{STATUS[r.status].icon}</span>
                        <span className="font-semibold">{r.requirement}</span>
                        {chk && <span title={chk.title} className={`ml-auto text-[10px] px-1.5 py-0.5 rounded ${chk.cls}`}>{chk.label}</span>}
                      </div>
                      {r.evidence && (
                        <p className={`pl-5 italic ${r.evidence_check === 'unverified' ? 'text-slate-500 line-through' : 'text-slate-400'}`}>
                          “{r.evidence}”
                          {onShowQuotes && r.evidence_check !== 'unverified' && <button onClick={() => onShowQuotes([r.evidence])} className="not-italic ml-2 text-[11px] text-indigo-300 underline whitespace-nowrap">show in CV</button>}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            {ev.strengths.length > 0 && <div className="space-y-1"><H className="text-emerald-400">Strengths</H>{ev.strengths.map((s) => <div key={s} className="text-xs">• {s}</div>)}</div>}
            {ev.concerns.length > 0 && <div className="space-y-1"><H className="text-rose-400">Concerns</H>{ev.concerns.map((s) => <div key={s} className="text-xs">• {s}</div>)}</div>}
          </div>

          {ev.questions.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <H>Tailored interview questions</H>
                <div className="flex gap-1.5">
                  <button onClick={() => copyQuestions(ev)} className="text-[11px] px-2 py-1 rounded-md border border-slate-700 bg-slate-800/70 flex items-center gap-1"><Copy className="w-3 h-3" /> Copy</button>
                  <button onClick={() => saveToNotes(ev)} className="text-[11px] px-2 py-1 rounded-md border border-slate-700 bg-slate-800/70 flex items-center gap-1"><NotebookPen className="w-3 h-3" /> Add to notes</button>
                </div>
              </div>
              <ol className="space-y-2">
                {ev.questions.map((q, i) => (
                  <li key={i} className="text-xs rounded-lg border border-slate-700 bg-slate-900/50 px-3 py-2 space-y-1">
                    <div className="font-semibold text-slate-100">{i + 1}. {q.question}</div>
                    {q.purpose && <div className="text-slate-400 flex gap-1"><HelpCircle className="w-3 h-3 mt-0.5 shrink-0" /> Probes: {q.purpose}</div>}
                    {q.listen_for && <div className="text-emerald-300/80">Listen for: {q.listen_for}</div>}
                  </li>
                ))}
              </ol>
            </div>
          )}

          <p className="text-[10px] text-slate-500">Generated {new Date(ev.generated_at).toLocaleString()} · {ev.model} · Decision support only; a person makes the hiring decision.</p>
        </div>
      )}
    </div>
  );
};
