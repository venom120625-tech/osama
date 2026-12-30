import mammoth from 'mammoth/mammoth.browser';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { formFromParsed } from '../lib/applicantForm';
import { getRatings, MAX_RATING_ROWS, newRatingRow, RATING_SUGGESTIONS, ratingAverage, ratingsPatch } from '../lib/ratings';
import type { RatingRow } from '../lib/types';
import { AiEvaluationPanel } from './AiEvaluationPanel';
import { fetchCandidateFile, syncCandidate } from '../lib/db';
import { http } from '../lib/http';
import { buildEvidence, countMatches, countRules, EV_COLOR, EV_ORDER, quoteRules, type EvKey } from '../lib/evidence';
import { PART_KEYS, PART_LABELS } from '../lib/scorer';
import { buildIndex, termInText } from '../lib/skills';
import { UNIVERSITY_TIER_LABEL } from '../lib/universities';
import { addKeyword, deleteCandidates, editScores, getState, pushToast, removeKeyword, resetScores, setStage, updateCandidate, useStore, type ScoreEdit } from '../lib/store';
import { STAGES, type Candidate, type Job, type ScoreKey } from '../lib/types';
import { ringColor, stageStyle } from './CandidateCard';
import { CvPreview } from './CvPreview';
import { CvPreviewModal } from './CvPreviewModal';
import { EvidenceDetail, EvidenceToolbar, Marked, markHtml, type Focus } from './EvidenceView';
import { NdmaFormModal } from './NdmaFormModal';

const Stars: React.FC<{ value: number; onChange: (n: number) => void }> = ({ value, onChange }) => (
  <span className="inline-flex gap-1 text-xl">
    {[1, 2, 3, 4, 5].map((n) => (
      <button key={n} onClick={() => onChange(value === n ? 0 : n)} className={n <= value ? 'text-amber-400' : 'text-slate-600'}>★</button>
    ))}
  </span>
);

const monthLabel = (m: number) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m % 12]} ${Math.floor(m / 12)}`;

const chip = 'text-[11px] px-2.5 py-1 rounded-full border';
const numIn = 'w-16 rounded-md bg-slate-900/80 border border-slate-700 px-2 py-1 text-sm text-right font-semibold disabled:opacity-40 disabled:cursor-not-allowed';
const EXCLUDED_NOTE = 'Not scored for Assistant Manager posts';
const points = (v: { weight: number; pct: number }) => ((v.weight * v.pct) / 100).toFixed(1).replace(/\.0$/, '');
const H: React.FC<{ children: React.ReactNode; className?: string }> = ({ children, className = 'text-slate-400' }) => (
  <h4 className={`text-xs font-bold uppercase tracking-wider ${className}`}>{children}</h4>
);

type Parts = Candidate['result']['parts'];

export const CandidateModal: React.FC<{ jobId: string; candId: string; onClose: () => void }> = ({ jobId, candId, onClose }) => {
  const store = useStore();
  const job = store.jobs.find((j) => j.id === jobId) as Job | undefined;
  const c = job?.candidates.find((x) => x.id === candId) as Candidate | undefined;
  const [kw, setKw] = useState('');
  const [note, setNote] = useState('');
  const [showRef, setShowRef] = useState(false);
  const [showCv, setShowCv] = useState(true);
  const [cvMode, setCvMode] = useState<'original' | 'formatted' | 'text'>('formatted');
  const [form, setForm] = useState(false);
  const [cvView, setCvView] = useState(false);
  const [originalFile, setOriginalFile] = useState<string | null>(null);
  const [originalHtml, setOriginalHtml] = useState<string | null>(null);
  const [originalError, setOriginalError] = useState<string | null>(null);
  const [loadingOriginal, setLoadingOriginal] = useState(false);
  // evidence: which criteria are highlighted in the CV, what the viewer is asked to show, passages quoted by the AI
  const [hlActive, setHlActive] = useState<Set<EvKey>>(() => new Set(EV_ORDER));
  const [focus, setFocus] = useState<Focus | null>(null);
  const [aiQuotes, setAiQuotes] = useState<string[]>([]);
  const [openWhy, setOpenWhy] = useState<Set<ScoreKey>>(() => new Set());
  const resumeRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOriginalFile(null); setOriginalHtml(null); setOriginalError(null);
    setHlActive(new Set(EV_ORDER)); setFocus(null); setAiQuotes([]); setOpenWhy(new Set());
  }, [candId]);

  // what the score was based on, found in the CV text (recalculated when the CV, the score or the post's criteria change)
  /* eslint-disable react-hooks/exhaustive-deps */
  const evidence = useMemo(() => (job && c ? buildEvidence(c, job) : null),
    [c?.cvText, c?.parsed, c?.result, c?.manual, job?.title, job?.required, job?.nice, job?.keywords, job?.description, job?.education, job?.minExperience, job?.universityCriteria]);
  /* eslint-enable react-hooks/exhaustive-deps */
  const rules = useMemo(() => (evidence ? [...evidence.rules, ...aiQuotes.flatMap(quoteRules)] : []), [evidence, aiQuotes]);
  const counts = useMemo(() => countRules(c?.cvText || '', rules), [c?.cvText, rules]);
  const markedHtml = useMemo(() => (originalHtml ? markHtml(originalHtml, rules, hlActive) : null), [originalHtml, rules, hlActive]);

  // Load the original file once per candidate when the Original tab is shown. The effect depends only on stable
  // ids: depending on the loading flag or the candidate object re-ran it mid-load and cancelled the lookup.
  const appId = c?.appId;
  const dbId = c?.dbId;
  const haveOriginal = !!(originalFile || originalHtml || originalError);
  useEffect(() => {
    if (cvMode !== 'original' || haveOriginal) return;
    let cancelled = false;
    setLoadingOriginal(true);
    (async () => {
      const file = await fetchCandidateFile({ id: candId, appId, dbId });
      if (cancelled) return;
      if (!file) {
        setOriginalError(appId
          ? 'This applicant applied with the online form and did not attach a CV file — their CV built from the form is shown below.'
          : 'The original file is not available on this device — it was uploaded in another browser without "Save to DB". The CV built from the extracted details is shown below.');
      } else {
        // convert a Word file before publishing any result, so the whole outcome lands in one update
        let html: string | null = null;
        let docxError: string | null = null;
        if (/^data:application\/vnd\.openxmlformats/.test(file)) {
          try {
            const bin = atob(file.split(',')[1]);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            html = (await mammoth.convertToHtml({ arrayBuffer: bytes.buffer })).value;
          } catch {
            docxError = 'Could not render this DOCX file — use the download link below to open it.';
          }
          if (cancelled) return;
        }
        setOriginalHtml(html);
        setOriginalError(docxError);
        setOriginalFile(file);
      }
      setLoadingOriginal(false);
    })();
    return () => { cancelled = true; setLoadingOriginal(false); };
    // haveOriginal is a dependency so a candidate switch (which clears the result) starts a fresh load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cvMode, candId, appId, dbId, haveOriginal]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !form && !cvView && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose, form, cvView]);

  if (!job || !c) return null;
  const r = c.result;
  const p = c.parsed;
  const ratings = getRatings(c);
  const ratingAvg = ratingAverage(c);
  // always build on the latest saved ratings, so quick successive clicks never undo each other
  const saveRatings = (change: (rows: RatingRow[]) => RatingRow[]) => {
    const cur = getState().jobs.find((j) => j.id === job.id)?.candidates.find((x) => x.id === c.id);
    if (cur) updateCandidate(job.id, c.id, ratingsPatch(change(getRatings(cur))));
  };
  const parts = Object.entries(r.parts) as [keyof Parts, Parts[keyof Parts]][];
  const weightSum = parts.reduce((a, [, v]) => a + v.weight, 0);

  // kept as a manual edit (survives re-scoring); total, grade and summary are recalculated
  const setPart = (k: keyof Parts, field: 'weight' | 'pct', value: number) => editScores(job.id, [c.id], { key: k, field, value });
  const wheel = (k: keyof Parts, field: 'weight' | 'pct', cur: number) => (e: React.WheelEvent<HTMLInputElement>) => {
    if (document.activeElement !== e.currentTarget) return;
    setPart(k, field, cur + (e.deltaY < 0 ? 5 : -5));
  };

  const scrollToResume = () => requestAnimationFrame(() => resumeRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  /** Open the CV's text view with one criterion (or some of its terms) highlighted and scroll to its first mark. */
  const showInCv = (key: EvKey, marks?: string[]) => {
    setShowCv(true); setCvMode('text'); setHlActive(new Set([key])); setFocus({ key, marks, n: Date.now() }); scrollToResume();
  };
  const showAllEvidence = () => { setShowCv(true); setCvMode('text'); setHlActive(new Set(EV_ORDER)); setFocus(null); scrollToResume(); };
  const showQuotes = (quotes: string[]) => {
    const qs = [...new Set(quotes.map((q) => q.trim()).filter(Boolean))];
    if (!qs.some((q) => quoteRules(q).some((r) => countMatches(c.cvText, r) > 0))) return pushToast('Could not find that wording in the CV text', 'warn');
    setAiQuotes(qs); setShowCv(true); setCvMode('text'); setHlActive(new Set<EvKey>(['ai'])); setFocus({ key: 'ai', n: Date.now() }); scrollToResume();
  };
  const toggleWhy = (k: ScoreKey) => setOpenWhy((w) => { const n = new Set(w); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const evidenceTotal = EV_ORDER.filter((k) => k !== 'ai').reduce((n, k) => n + counts[k], 0);

  const checkKeyword = () => {
    const t = kw.trim();
    if (!t) return;
    const found = termInText(buildIndex(c.cvText), t);
    addKeyword(job.id, t.toLowerCase());
    pushToast(found ? `"${t}" found in CV — added to job keywords` : `"${t}" not in this CV — added to job keywords`, found ? 'ok' : 'warn');
    setKw('');
  };

  const addNote = () => {
    if (!note.trim()) return;
    updateCandidate(job.id, c.id, { notes: [...c.notes, { id: String(Date.now()), text: note.trim(), at: Date.now() }] });
    setNote('');
  };

  const save = async (msg: string) => pushToast((await syncCandidate(job, c)) ? msg : 'Database unavailable — saved locally', 'ok');
  /** Save the referrer to the HR database and, for portal applicants, onto their application as well. */
  const saveReferrer = async () => {
    const value = c.referredBy.trim();
    const [db, portal] = await Promise.all([
      syncCandidate(job, c),
      c.appId ? http(`/api/portal/applications/${c.appId}/referrer`, { method: 'PUT', body: { referred_by: value } }).then(() => true, () => false) : Promise.resolve(null),
    ]);
    if (portal === false) pushToast('Referrer saved, but the portal could not be updated', 'warn');
    else pushToast(db || portal ? `Referrer saved${portal ? ' to the portal application' : ' to DB'}` : 'Database unavailable — saved locally', db || portal ? 'ok' : 'warn');
  };
  const eduLabel = p.education.label ? `${p.education.label}'s degree` : 'Not detected';
  const btn = 'px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-700 bg-slate-800/70 hover:border-brand-500 flex flex-col items-center gap-1';
  const link = (u: string) => (u.startsWith('http') ? u : `https://${u}`);

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="glass-panel rounded-2xl w-full max-w-2xl my-6 p-6 space-y-6">
        {/* header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            {c.photo && <img src={c.photo} alt={p.name} className="w-20 h-[106px] rounded-lg object-cover border border-slate-600 mb-1" />}
            <h2 className="text-2xl font-extrabold">{p.name}</h2>
            <p className="text-xs text-slate-400">✉ {p.email || 'no email'} · 📄 {c.fileName}</p>
            <div className="flex flex-wrap gap-2 items-center">
              <button onClick={() => setShowRef((v) => !v)} className="text-xs px-3 py-1 rounded-lg border border-dashed border-purple-500/60 text-purple-300">👤 + Add / Show Referrer</button>
              {p.linkedin && <a href={link(p.linkedin)} target="_blank" rel="noreferrer" className={`${chip} border-sky-500/40 text-sky-300 bg-sky-500/10 underline`}>in LinkedIn</a>}
              {p.github && <a href={link(p.github)} target="_blank" rel="noreferrer" className={`${chip} border-slate-600 text-slate-300 underline`}>GitHub</a>}
            </div>
            {showRef && (
              <div className="flex gap-2">
                <input value={c.referredBy} onChange={(e) => updateCandidate(job.id, c.id, { referredBy: e.target.value })} placeholder="Referred / recommended by…" className="text-xs rounded-lg px-3 py-1.5 bg-slate-900/80 border border-slate-700 w-64" />
                <button onClick={saveReferrer} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">Save DB</button>
              </div>
            )}
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full border border-slate-700 text-slate-300 hover:text-white shrink-0">✕</button>
        </div>

        {/* score */}
        <div className="flex items-center gap-4 flex-wrap">
          <div><span className="text-6xl font-extrabold" style={{ color: ringColor(r.total) }}>{r.total}</span><span className="text-slate-400 font-semibold">/100</span></div>
          <span className={`${chip} font-semibold`} style={{ color: ringColor(r.total), borderColor: ringColor(r.total) + '66', background: ringColor(r.total) + '1a' }}>{r.grade} Match</span>
          <select value={c.stage} onChange={(e) => setStage(job.id, c.id, e.target.value as any)} className={`text-sm rounded-lg px-3 py-1.5 border border-slate-700 ${stageStyle[c.stage]}`}>
            {STAGES.map((s) => <option key={s} value={s} className="bg-slate-900 text-white">{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </div>

        {/* what the score is based on */}
        {evidence && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-500/30 bg-brand-500/5 px-4 py-3">
            <div className="text-xs leading-relaxed min-w-0">
              <b className="text-sm text-slate-100">How this score was worked out</b>
              <div className="text-slate-400">Every point comes from words found in this CV. Open <i>why this score?</i> on a criterion to see what was found, or mark it all in the CV.</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setOpenWhy(new Set(PART_KEYS.filter((k) => !c.result.parts[k].excluded)))} className="text-xs px-3 py-1.5 rounded-lg border border-slate-600 hover:border-brand-500">Explain every criterion</button>
              <button onClick={showAllEvidence} className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white">🖍 Mark evidence in the CV{evidenceTotal ? ` · ${evidenceTotal}` : ''}</button>
            </div>
          </div>
        )}

        {/* editable breakdown */}
        <div className="rounded-xl border border-slate-700 overflow-hidden">
          <div className="grid grid-cols-[1fr_96px_96px_64px] gap-3 items-center px-4 py-2.5 bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <span>Criteria</span>
            <span className="text-center" title="How much this criterion counts towards the total">Weightage</span>
            <span className="text-center" title="How well the candidate meets this criterion">Score</span>
            <span className="text-right" title="Weightage × score">Points</span>
          </div>
          {parts.map(([k, v]) => (
            <div key={k} className="px-4 py-2.5 border-t border-slate-800 space-y-1.5">
              <div className="grid grid-cols-[1fr_96px_96px_64px] gap-3 items-center">
                <span className="text-sm font-semibold min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: EV_COLOR[k] }} title="This colour marks the criterion's evidence in the CV" />{v.label}
                    {evidence && !v.excluded && <button onClick={() => toggleWhy(k)} className="text-[11px] font-normal text-brand-300 underline">{openWhy.has(k) ? 'hide' : 'why this score?'}</button>}
                  </span>
                  {v.excluded && <span className="block text-[11px] font-normal text-slate-500">{EXCLUDED_NOTE}</span>}
                </span>
                <span className="flex items-center justify-center gap-1"><input type="number" min={0} max={100} value={v.weight} disabled={v.excluded} onChange={(e) => setPart(k, 'weight', +e.target.value)} onWheel={wheel(k, 'weight', v.weight)} className={numIn + ' text-sky-300'} /><span className="text-xs text-slate-400">%</span></span>
                <span className="flex items-center justify-center gap-1"><input type="number" min={0} max={100} value={v.pct} disabled={v.excluded} onChange={(e) => setPart(k, 'pct', +e.target.value)} onWheel={wheel(k, 'pct', v.pct)} className={numIn} /><span className="text-xs text-slate-400">%</span></span>
                <span className="text-right text-sm font-semibold tabular-nums text-slate-200">{points(v)}</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full rounded-full" style={{ width: v.pct + '%', background: v.pct >= 75 ? '#10b981' : v.pct >= 40 ? '#c2410c' : '#ef4444' }} /></div>
              {evidence && !v.excluded && openWhy.has(k) && <EvidenceDetail crit={evidence.criteria[k]} onJump={(marks, key) => showInCv(key ?? k, marks)} />}
            </div>
          ))}
          <div className="grid grid-cols-[1fr_96px_96px_64px] gap-3 items-center px-4 py-2.5 border-t border-slate-700 bg-slate-900/60 text-sm font-bold">
            <span>Total</span>
            <span className={`text-center ${weightSum !== 100 ? 'text-amber-300' : 'text-sky-300'}`}>{weightSum}%</span>
            <span />
            <span className="text-right tabular-nums" style={{ color: ringColor(r.total) }}>{r.total}/100</span>
          </div>
        </div>
        <div className="rounded-xl border border-brand-500/25 bg-brand-500/5 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
          <div><div className="text-sm font-semibold">University preference bonus</div><div className="text-xs text-slate-400">{p.education.institution || 'No university detected'} · {UNIVERSITY_TIER_LABEL[r.university.tier]} · up to {r.university.weight} bonus points</div></div>
          <div className="text-right"><div className="text-lg font-bold text-sky-300">{r.university.pct}%</div><div className="text-[11px] text-slate-400">score · max +{r.university.weight}</div></div>
        </div>
        {weightSum !== 100 && <p className="text-xs text-amber-300 -mt-3">⚠ Weightages add up to {weightSum}% (should be 100%) — the total follows these weightages as entered.</p>}
        {c.manual && (
          <p className="text-xs text-slate-400 -mt-3">✎ Edited by hand — kept when the CV is re-scored.{' '}
            <button onClick={() => confirm('Discard the manual edits and go back to the automatic weightage and scores?') && resetScores(job.id, [c.id])} className="text-brand-300 underline">↺ Reset to automatic</button>
          </p>
        )}

        {/* keyword search */}
        <div className="space-y-2">
          <H>🔑 Keyword search</H>
          <p className="text-sm text-slate-400">Type any term to check whether it appears in this résumé — matches are added to the job&apos;s keyword list so every candidate for this job gets re-scored against it.</p>
          <div className="flex flex-wrap gap-2">
            {job.keywords.map((k) => {
              const hit = r.matchedKeywords.includes(k.toLowerCase());
              return <span key={k} className={`${chip} ${hit ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/40 bg-rose-500/10 text-rose-300'}`}>{hit ? '✓' : '✗'} {k} <button className="opacity-60 ml-1" onClick={() => removeKeyword(job.id, k)}>×</button></span>;
            })}
          </div>
          <div className="flex gap-2">
            <input value={kw} onChange={(e) => setKw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && checkKeyword()} placeholder="e.g. AutoCAD, GIS, project management…" className="flex-1 rounded-xl bg-slate-900/80 border border-slate-700 px-4 py-2.5 text-sm" />
            <button onClick={checkKeyword} className="px-4 rounded-xl text-sm font-semibold border border-slate-700 bg-slate-800/70">🔍 Search &amp; Add</button>
          </div>
        </div>

        <div className="space-y-2">
          <H>🧠 AI summary</H>
          <p className="text-sm leading-relaxed rounded-xl border border-sky-500/30 bg-sky-500/10 p-4">{c.summary}</p>
        </div>

        <AiEvaluationPanel job={job} cand={c} onShowQuotes={showQuotes} />

        <div className="grid sm:grid-cols-2 gap-5">
          <div className="space-y-2">
            <H className="text-emerald-400">💪 Strengths</H>
            {r.strengths.map((s) => <div key={s} className="text-sm rounded-lg border border-slate-700 border-l-4 border-l-emerald-500 px-3 py-2">{s}</div>)}
          </div>
          <div className="space-y-2">
            <H className="text-amber-400">⚠ Watch-outs</H>
            {r.weaknesses.map((s) => <div key={s} className="text-sm rounded-lg border border-slate-700 border-l-4 border-l-orange-600 px-3 py-2">{s}</div>)}
          </div>
        </div>

        <div className="space-y-2">
          <H>Skills</H>
          <div className="flex flex-wrap gap-1.5">
            {r.matchedRequired.map((s) => <span key={s} className={`${chip} border-emerald-500/40 text-emerald-300`}>✓ {s}</span>)}
            {r.relatedRequired.map((s) => <span key={s.skill} className={`${chip} border-amber-500/40 text-amber-300`}>≈ {s.skill} (via {s.via})</span>)}
            {r.missingRequired.map((s) => <span key={s} className={`${chip} border-rose-500/40 text-rose-300`}>✗ {s}</span>)}
          </div>
        </div>

        {p.jobs.length > 0 && (
          <div className="space-y-2">
            <H>💼 Work history</H>
            <ul className="space-y-2 border-l border-slate-700 pl-4">
              {p.jobs.map((j, i) => (
                <li key={i} className="text-sm"><b>{j.title}</b>{j.company && <> · {j.company}</>}
                  <div className="text-xs text-slate-400">{monthLabel(j.start)} – {j.current ? 'Present' : monthLabel(j.end)} ({(j.months / 12).toFixed(1)} yrs)</div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="space-y-2">
          <H>🎓 Education</H>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${chip} border-sky-500/40 text-sky-300 bg-sky-500/10`}>{eduLabel}</span>
            {p.education.field && <span className="text-sm">{p.education.field}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-400">{p.education.institution}{p.education.year && <span className={`${chip} border-slate-600`}>{p.education.year}</span>}</div>
        </div>

        <div className="space-y-2">
          <H>Profile signals</H>
          <div className="flex flex-wrap gap-2">
            <span className={`${chip} border-slate-600 bg-slate-800/60`}>💼 ~{p.experienceYears} yrs experience (need {r.minExperience})</span>
            <span className={`${chip} border-slate-600 bg-slate-800/60`}>🎓 {eduLabel}</span>
            <span className={`${chip} border-slate-600 bg-slate-800/60`}>🔑 {r.matchedKeywords.length}/{r.totalKeywords} keywords</span>
            <span className={`${chip} border-slate-600 bg-slate-800/60`}>📊 {p.kpis.length} quantified achievements</span>
          </div>
        </div>

        {p.certifications.length > 0 && <div className="space-y-2"><H>Certifications ({p.certifications.length})</H>{p.certifications.map((x) => <div key={x} className="text-sm rounded-lg border border-slate-700 px-3 py-2">{x}</div>)}</div>}
        {p.projects.length > 0 && <div className="space-y-2"><H>🛠 Projects ({p.projects.length} · {r.relevantProjects.length} relevant)</H>{p.projects.map((x) => <div key={x} className="text-sm rounded-lg border border-slate-700 px-3 py-2">{x}</div>)}</div>}
        {p.kpis.length > 0 && <div className="space-y-2"><H>Key achievements</H>{p.kpis.map((x) => <div key={x} className="text-sm rounded-lg border border-slate-700 px-3 py-2">{x}</div>)}</div>}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <H>⭐ Interview ratings</H>
            {ratingAvg > 0 && <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-300">Average ★ {ratingAvg.toFixed(1)} / 5 · {Math.round((ratingAvg / 5) * 100)}%</span>}
          </div>
          <div className="rounded-xl border border-slate-700 overflow-hidden">
            <div className="grid grid-cols-[1fr_auto_44px_28px] gap-3 items-center px-4 py-2.5 bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              <span>Criteria <span className="normal-case font-normal text-slate-500">(click a name to edit)</span></span><span>Rating</span><span className="text-right">Score</span><span />
            </div>
            {ratings.map((row) => (
              <div key={row.id} className="grid grid-cols-[1fr_auto_44px_28px] gap-3 items-center px-4 py-2 border-t border-slate-800">
                <input value={row.label} onChange={(e) => saveRatings((rows) => rows.map((x) => (x.id === row.id ? { ...x, label: e.target.value } : x)))} placeholder="Criterion name"
                  className="min-w-0 bg-transparent text-sm font-semibold rounded-md px-2 py-1 -ml-2 border border-transparent hover:border-slate-700 focus:border-brand-500 focus:bg-slate-900/80 outline-none" />
                <Stars value={row.score} onChange={(n) => saveRatings((rows) => rows.map((x) => (x.id === row.id ? { ...x, score: n } : x)))} />
                <span className={`text-right text-sm tabular-nums ${row.score ? 'text-amber-300 font-semibold' : 'text-slate-600'}`}>{row.score ? `${row.score}/5` : '—'}</span>
                <button onClick={() => saveRatings((rows) => (rows.length > 1 ? rows.filter((x) => x.id !== row.id) : rows))} disabled={ratings.length <= 1} title="Remove criterion" className="text-slate-500 hover:text-rose-400 disabled:opacity-20 text-lg leading-none">×</button>
              </div>
            ))}
          </div>
          {ratings.length < MAX_RATING_ROWS && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button onClick={() => saveRatings((rows) => (rows.length < MAX_RATING_ROWS ? [...rows, newRatingRow()] : rows))} className="text-xs px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70 hover:border-brand-500">+ Add criterion</button>
              {RATING_SUGGESTIONS.filter((s) => !ratings.some((r) => r.label.toLowerCase() === s.toLowerCase())).slice(0, 4).map((s) => (
                <button key={s} onClick={() => saveRatings((rows) => (rows.length < MAX_RATING_ROWS && !rows.some((x) => x.label.toLowerCase() === s.toLowerCase()) ? [...rows, newRatingRow(s)] : rows))} className="text-[11px] px-2 py-1 rounded-full border border-dashed border-slate-600 text-slate-400 hover:text-brand-200 hover:border-brand-400">+ {s}</button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <H>▯ Recruiter notes ({c.notes.length})</H>
          {!c.notes.length && <div className="text-sm text-slate-500 text-center rounded-xl border border-dashed border-slate-700 py-4">No notes yet.</div>}
          {c.notes.map((n) => (
            <div key={n.id} className="text-sm flex justify-between gap-3 rounded-lg bg-slate-900/60 px-3 py-2">
              <span>{n.text} <span className="text-[10px] text-slate-500">{new Date(n.at).toLocaleString()}</span></span>
              <button onClick={() => updateCandidate(job.id, c.id, { notes: c.notes.filter((x) => x.id !== n.id) })} className="text-slate-500 hover:text-rose-400">×</button>
            </div>
          ))}
          <div className="flex gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addNote()} placeholder="Add a note — e.g. “strong portfolio, call Tuesday”" className="flex-1 rounded-xl bg-slate-900/80 border border-slate-700 px-4 py-2.5 text-sm" />
            <button onClick={addNote} className="px-5 rounded-xl text-sm font-semibold border border-slate-700 bg-slate-800/70">Add</button>
          </div>
        </div>

        <div ref={resumeRef} className="space-y-2 scroll-mt-4">
          <div className="flex justify-between items-center flex-wrap gap-2">
            <H>📄 Resume — evidence highlighted</H>
            <div className="flex items-center gap-2">
              <div className="flex rounded-lg border border-slate-700 overflow-hidden text-[11px]">
                <button onClick={() => setCvMode('original')} className={`px-2.5 py-1 ${cvMode === 'original' ? 'bg-brand-600 text-white' : 'bg-slate-900 text-slate-400'}`}>Original</button>
                <button onClick={() => setCvMode('formatted')} className={`px-2.5 py-1 ${cvMode === 'formatted' ? 'bg-brand-600 text-white' : 'bg-slate-900 text-slate-400'}`}>Formatted</button>
                <button onClick={() => setCvMode('text')} className={`px-2.5 py-1 ${cvMode === 'text' ? 'bg-brand-600 text-white' : 'bg-slate-900 text-slate-400'}`}>Text</button>
              </div>
              <button onClick={() => setShowCv((v) => !v)} className="text-xs text-slate-300">👁 Hide / Show</button>
            </div>
          </div>
          {showCv && evidence && (
            <EvidenceToolbar counts={counts} hasAi={aiQuotes.length > 0} active={hlActive} onActive={(n) => { setHlActive(n); setFocus(null); }} focus={focus} onClearFocus={() => setFocus(null)}
              viewerRef={viewerRef} viewKey={`${cvMode}|${markedHtml ? 'h' : originalFile ? 'f' : ''}|${rules.length}`} />
          )}
          <div ref={viewerRef} className="relative space-y-2">
          {showCv && cvMode === 'original' && (
            <div className="rounded-xl border border-slate-700 bg-slate-900/60 overflow-hidden">
              {loadingOriginal && <div className="p-6 text-center text-sm text-slate-400">Loading original file…</div>}
              {!loadingOriginal && originalError && (
                <>
                  <div className="px-5 py-3 text-xs text-amber-300 border-b border-slate-700">{originalError}</div>
                  <div className="max-h-96 overflow-y-auto"><CvPreview form={c.form || formFromParsed(p)} photo={c.photo} mark={(t) => <Marked text={t} rules={rules} active={hlActive} />} /></div>
                </>
              )}
              {!loadingOriginal && originalHtml && (
                <div className="max-h-[420px] overflow-auto p-5 bg-white text-slate-900 text-sm" dangerouslySetInnerHTML={{ __html: markedHtml ?? originalHtml }} />
              )}
              {!loadingOriginal && !originalHtml && originalFile && (
                <div className="px-4 py-2 text-[11px] text-slate-400 border-b border-slate-700">A PDF can't be marked here. <button onClick={() => setCvMode('text')} className="text-brand-300 underline">Open the text view</button> to see the highlights.</div>
              )}
              {!loadingOriginal && !originalHtml && originalFile && (
                <iframe src={originalFile} title="Original CV" style={{ width: '100%', height: 420, border: 'none', background: '#fff' }} />
              )}
              {originalFile && (
                <a href={originalFile} download={c.fileName} className="block text-center text-xs text-brand-300 underline py-2 border-t border-slate-700">⬇ Download original ({c.fileName})</a>
              )}
            </div>
          )}
          {showCv && cvMode === 'formatted' && (
            <div className="rounded-xl overflow-hidden border border-slate-700 max-h-96 overflow-y-auto">
              <CvPreview form={c.form || formFromParsed(p)} photo={c.photo} mark={(t) => <Marked text={t} rules={rules} active={hlActive} />} />
            </div>
          )}
          {showCv && cvMode === 'text' && (
            <pre className="relative text-xs whitespace-pre-wrap max-h-[28rem] overflow-auto rounded-xl border border-slate-700 bg-slate-900/60 p-4 text-slate-300 font-mono leading-relaxed"><Marked text={c.cvText} rules={rules} active={hlActive} /></pre>
          )}
          </div>
        </div>

        {/* footer */}
        <div className="flex flex-wrap gap-2 items-stretch">
          <button className={btn} onClick={() => save('Saved to database')}><span>💾</span>Save to DB</button>
          <button className={btn} onClick={() => setStage(job.id, c.id, 'shortlisted')}><span>⭐</span>Shortlist</button>
          <button className={btn} onClick={() => setStage(job.id, c.id, 'interview')}><span>🎤</span>Interview</button>
          <button className={btn} onClick={() => setStage(job.id, c.id, 'hold')}><span>⏸</span>Hold</button>
          <button className={btn} onClick={() => setStage(job.id, c.id, 'rejected')}><span>✗</span>Reject</button>
          <button className={btn} onClick={() => setForm(true)}><span>📋</span>NDMA Form</button>
          <button className={btn} onClick={() => setCvView(true)}><span>🪪</span>CV (PDF)</button>
          <button className="ml-auto text-sm text-rose-400 px-3" onClick={() => { if (confirm(`Delete ${p.name}?`)) { deleteCandidates(job.id, [c.id]); onClose(); } }}>🗑 Delete</button>
        </div>
      </div>
      {form && <NdmaFormModal job={job} cands={[c]} onClose={() => setForm(false)} />}
      {cvView && <CvPreviewModal cands={[c]} onClose={() => setCvView(false)} />}
    </div>
  );
};

export const CompareModal: React.FC<{ jobId: string; ids: string[]; onClose: () => void }> = ({ jobId, ids, onClose }) => {
  const store = useStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  const cands = job.candidates.filter((c) => ids.includes(c.id));
  const best = Math.max(...cands.map((c) => c.result.total));
  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="glass-panel rounded-2xl w-full max-w-5xl my-6 p-5">
        <div className="flex justify-between mb-4"><h2 className="text-xl font-extrabold">Compare candidates</h2><button onClick={onClose} className="text-xl text-slate-400">×</button></div>
        <div className={`grid gap-4 ${cands.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
          {cands.map((c) => (
            <div key={c.id} className={`rounded-xl p-4 space-y-3 border ${c.result.total === best ? 'border-emerald-500 bg-emerald-500/5' : 'border-slate-700'}`}>
              <div className="text-center"><div className="text-4xl font-extrabold" style={{ color: ringColor(c.result.total) }}>{c.result.total}</div><div className="font-bold">{c.parsed.name}</div><div className="text-xs text-slate-400">{c.result.grade}{c.result.total === best && ' · Best'}</div></div>
              {Object.values(c.result.parts).map((v) => (
                <div key={v.label} className="text-xs"><div className="flex justify-between"><span>{v.label}</span><b>{v.excluded ? 'Not scored' : `${v.pct}%`}</b></div><div className="h-1.5 rounded-full bg-slate-800"><div className="h-full rounded-full" style={{ width: v.pct + '%', background: ringColor(v.pct) }} /></div></div>
              ))}
              <div className="text-xs"><div className="flex justify-between"><span>University · {UNIVERSITY_TIER_LABEL[c.result.university.tier]}</span><b>{c.result.university.pct}% · up to +{c.result.university.weight} pts</b></div><div className="h-1.5 rounded-full bg-slate-800"><div className="h-full rounded-full" style={{ width: c.result.university.pct + '%', background: ringColor(c.result.university.pct) }} /></div></div>
              <div className="text-xs text-slate-400">{c.parsed.experienceYears} yrs · {c.result.educationLabel}</div>
              <div className="flex flex-wrap gap-1">
                {c.result.matchedRequired.map((s) => <span key={s} className="text-[10px] px-1.5 rounded bg-emerald-500/15 text-emerald-300">✓ {s}</span>)}
                {c.result.missingRequired.map((s) => <span key={s} className="text-[10px] px-1.5 rounded bg-rose-500/15 text-rose-300">✗ {s}</span>)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

/** Edit the weightage and scores of several CVs at once; changes apply immediately and every total is recalculated. */
export const BulkScoreModal: React.FC<{ jobId: string; ids: string[]; onClose: () => void }> = ({ jobId, ids, onClose }) => {
  const store = useStore();
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  const job = store.jobs.find((j) => j.id === jobId);
  const cands = ids.map((id) => job?.candidates.find((c) => c.id === id)).filter((c): c is Candidate => !!c);
  if (!job || !cands.length) return null;

  const all = cands.map((c) => c.id);
  const edit = (e: ScoreEdit, only?: string) => editScores(job.id, only ? [only] : all, e);
  // the weightage every selected CV shares for a criterion, or null when they differ
  const weights = PART_KEYS.map((k) => (cands.every((c) => c.result.parts[k].weight === cands[0].result.parts[k].weight) ? cands[0].result.parts[k].weight : null));
  const weightSum = weights.every((w) => w !== null) ? weights.reduce<number>((a, w) => a + (w ?? 0), 0) : null;
  const excluded = PART_KEYS.map((k) => !!cands[0].result.parts[k].excluded);
  const edited = cands.filter((c) => c.manual).length;
  const wheel = (cur: number, apply: (value: number) => void) => (e: React.WheelEvent<HTMLInputElement>) => {
    if (document.activeElement === e.currentTarget) apply(cur + (e.deltaY < 0 ? 5 : -5));
  };
  const row = 'grid grid-cols-[minmax(140px,1fr)_repeat(6,100px)_56px] gap-2 items-center px-4';
  const step = 'w-9 py-1 rounded-md text-[11px] font-semibold border border-slate-700 bg-slate-800/70 hover:border-brand-500 disabled:opacity-30 disabled:cursor-not-allowed';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="glass-panel rounded-2xl w-full max-w-5xl my-6 p-5 space-y-4">
        <div className="flex justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">Edit weightage &amp; scores</h2>
            <p className="text-xs text-slate-400">{cands.length} selected CV(s) · {job.title} · changes apply immediately and every total is recalculated</p>
          </div>
          <button onClick={onClose} className="text-xl text-slate-400">×</button>
        </div>
        {excluded.some(Boolean) && <p className="text-xs text-slate-400">{EXCLUDED_NOTE} — experience keeps a 0% weightage and adds no points.</p>}

        <div className="rounded-xl border border-slate-700 overflow-x-auto">
          <div className="min-w-[900px]">
            <div className={`${row} py-2.5 bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-400`}>
              <span>Criteria</span>
              {PART_KEYS.map((k) => <span key={k} className="text-center leading-tight">{PART_LABELS[k]}</span>)}
              <span className="text-right">Total</span>
            </div>

            {/* one weightage for every selected CV */}
            <div className={`${row} py-2.5 border-t border-slate-800`}>
              <span className="text-sm font-semibold" title="How much each criterion counts towards the total">Weightage<span className="block text-[11px] font-normal text-slate-500">for all selected CVs</span></span>
              {PART_KEYS.map((k, i) => (
                <span key={k} className="flex items-center justify-center gap-1">
                  <input type="number" min={0} max={100} value={weights[i] ?? ''} placeholder="mixed" disabled={excluded[i]}
                    onChange={(e) => edit({ key: k, field: 'weight', value: +e.target.value })}
                    onWheel={weights[i] === null ? undefined : wheel(weights[i] as number, (value) => edit({ key: k, field: 'weight', value }))} className={numIn + ' text-sky-300'} />
                  <span className="text-xs text-slate-400">%</span>
                </span>
              ))}
              <span className={`text-right text-sm font-bold ${weightSum === 100 ? 'text-sky-300' : 'text-amber-300'}`}>{weightSum === null ? '—' : `${weightSum}%`}</span>
            </div>

            {/* step every selected CV's score up or down */}
            <div className={`${row} py-2 border-t border-slate-800 bg-slate-900/40`}>
              <span className="text-sm font-semibold">Adjust scores<span className="block text-[11px] font-normal text-slate-500">all selected CVs</span></span>
              {PART_KEYS.map((k, i) => (
                <span key={k} className="flex items-center justify-center gap-1">
                  <button disabled={excluded[i]} onClick={() => edit({ key: k, field: 'pct', delta: -5 })} title={`Lower every selected CV's ${PART_LABELS[k]} score by 5`} className={step}>−5</button>
                  <button disabled={excluded[i]} onClick={() => edit({ key: k, field: 'pct', delta: 5 })} title={`Raise every selected CV's ${PART_LABELS[k]} score by 5`} className={step}>+5</button>
                </span>
              ))}
              <span />
            </div>

            {/* each CV's own scores */}
            {cands.map((c) => (
              <div key={c.id} className={`${row} py-2 border-t border-slate-800`}>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold truncate" title={c.parsed.name}>{c.parsed.name}</span>
                  {c.manual && <span className="block text-[10px] text-slate-500">✎ edited by hand</span>}
                </span>
                {PART_KEYS.map((k) => {
                  const v = c.result.parts[k];
                  return (
                    <span key={k} className="flex items-center justify-center gap-1" title={v.excluded ? EXCLUDED_NOTE : `${v.label}: ${v.weight}% weightage × ${v.pct}% score = ${points(v)} points`}>
                      <input type="number" min={0} max={100} value={v.pct} disabled={v.excluded}
                        onChange={(e) => edit({ key: k, field: 'pct', value: +e.target.value }, c.id)}
                        onWheel={wheel(v.pct, (value) => edit({ key: k, field: 'pct', value }, c.id))} className={numIn} />
                      <span className="text-xs text-slate-400">%</span>
                    </span>
                  );
                })}
                <span className="text-right leading-tight"><b className="text-sm tabular-nums" style={{ color: ringColor(c.result.total) }}>{c.result.total}</b><span className="block text-[10px] text-slate-400">{c.result.grade}</span></span>
              </div>
            ))}
          </div>
        </div>

        {weightSum === null
          ? <p className="text-xs text-slate-400">Some weightages differ between the selected CVs (shown as “mixed”) — type a value to use it for all of them.</p>
          : weightSum !== 100 && <p className="text-xs text-amber-300">⚠ Weightages add up to {weightSum}% (should be 100%) — the totals follow these weightages as entered.</p>}
        <div className="flex flex-wrap items-center gap-3">
          {edited > 0 && <button onClick={() => confirm(`Discard the manual edits on ${edited} CV(s) and go back to the automatic weightage and scores?`) && resetScores(job.id, all)} className="text-xs text-brand-300 underline">↺ Reset {edited} edited CV(s) to automatic</button>}
          <button onClick={onClose} className="ml-auto btn-primary px-5 py-2 rounded-xl text-sm font-semibold">Done</button>
        </div>
      </div>
    </div>
  );
};
