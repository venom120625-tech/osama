import React, { useEffect, useMemo, useState } from 'react';
import { GraduationCap, Scale, SlidersHorizontal, Tags, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { CandidateCard } from '../components/CandidateCard';
import { BulkScoreModal, CandidateModal, CompareModal } from '../components/CandidateModal';
import { NdmaFormModal } from '../components/NdmaFormModal';
import { CriteriaPanel, UniversityCriteriaPanel } from '../components/ScoringCriteriaPanels';
import { useApplications } from '../components/AppsProvider';
import { fetchCandidateFile, syncCandidate } from '../lib/db';
import { http } from '../lib/http';
import { parseText } from '../lib/parser';
import { exportCsv } from '../lib/csv';
import { jdKeywordsFor, matchesEntry, type PostKeywords, type RowKey, ROWS } from '../lib/jdKeywords';
import { activeCount, descriptionNeed, EDU_OPTIONS, EMPTY_FILTER, filterFromJob, matchesFilter, splitList, type CandidateFilter } from '../lib/candidateFilter';
import { activeJob, addCandidate, deleteCandidates, findDuplicate, pushToast, setStage, updateCandidate, useStore } from '../lib/store';
import type { Candidate, EduReq, Job, Stage } from '../lib/types';
import { STAGES } from '../lib/types';
import { makeZip } from '../lib/zip';

const CV_EXT: Record<string, string> = {
  'application/pdf': 'pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx', 'application/msword': 'doc',
  'text/plain': 'txt', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const safeName = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Candidate';

// the filter panel's fields as typed (lists as comma-separated text), and the applied filter
type Draft = { minExperience: string; education: EduReq; required: string; nice: string; keywords: string; description: string };
const toDraft = (f: CandidateFilter): Draft => ({
  minExperience: String(f.minExperience || 0), education: f.education, required: f.required.join(', '), nice: f.nice.join(', '), keywords: f.keywords.join(', '), description: f.description,
});
const fromDraft = (d: Draft): CandidateFilter => ({
  minExperience: Math.max(0, Number(d.minExperience) || 0), education: d.education, required: splitList(d.required), nice: splitList(d.nice), keywords: splitList(d.keywords), description: d.description.trim(),
});

export const CandidatesPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  const [q, setQ] = useState('');
  // the top bar's search box opens this page with ?q=
  const [params] = useSearchParams();
  useEffect(() => { const s = params.get('q'); if (s !== null) setQ(s); }, [params]);
  const [stage, setStageF] = useState('all');
  const [minScore, setMinScore] = useState(0);
  const [minExp, setMinExp] = useState(0);
  const [minEdu, setMinEdu] = useState(0);
  const [sort, setSort] = useState('score');
  const [sel, setSel] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [scoring, setScoring] = useState(false);
  const { refresh: refreshApps, rows: appRows } = useApplications();
  // applications that failed the post's degree check (Applications → Check degrees) are left out here
  const outApps = useMemo(() => new Set(appRows.filter((r) => r.eligibility === 'not_eligible').map((r) => r.id)), [appRows]);
  const [hideRef, setHideRef] = useState(false);
  const [forms, setForms] = useState<string[] | null>(null);
  const [filter, setFilter] = useState<CandidateFilter>(EMPTY_FILTER);
  const [draft, setDraft] = useState<Draft>(toDraft(EMPTY_FILTER));
  const [showFilters, setShowFilters] = useState(false);
  const [showCriteria, setShowCriteria] = useState(false);
  const [showUniversityCriteria, setShowUniversityCriteria] = useState(false);
  // Keywords: for each scoring criterion, entries from the post's job description (HR can add more). Clicking picks
  // entries; Apply lists only the candidates who meet them (no score change). Each post keeps its applied entries.
  const [showKeywords, setShowKeywords] = useState(false);
  const [kwPick, setKwPick] = useState<string[]>([]); // picked entries ("row::entry"), not applied yet
  const [kwPickAll, setKwPickAll] = useState(false); // within a row: false, any picked entry; true, all of them
  const [kwApplied, setKwApplied] = useState<Record<string, { keys: string[]; all: boolean }>>({}); // by job id
  const [kwAdded, setKwAdded] = useState<AddedEntries>(loadAddedEntries); // HR's own entries, by job id and row
  const [cvProgress, setCvProgress] = useState(''); // "3/12" while CVs are being collected for download
  const filtersOn = activeCount(filter);
  const applied = job ? kwApplied[job.id] : undefined;
  const kwSel = applied?.keys ?? [];
  const kwAll = applied?.all ?? false;
  // another post's candidates: start without filters; its entries are the ones applied to it before, if any
  useEffect(() => {
    setFilter(EMPTY_FILTER); setDraft(toDraft(EMPTY_FILTER));
    setKwPick(job ? kwApplied[job.id]?.keys ?? [] : []); setKwPickAll(job ? kwApplied[job.id]?.all ?? false : false);
  }, [job?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // every filter except the keywords, so each keyword can say how many of these CVs mention it
  const base = useMemo(() => {
    if (!job) return [];
    const term = q.trim().toLowerCase();
    return job.candidates.filter((c) => {
      const p = c.parsed;
      if (stage !== 'all' && c.stage !== stage) return false;
      if (c.result.total < minScore || p.experienceYears < minExp || p.education.level < minEdu) return false;
      if (!matchesFilter(c, filter)) return false;
      if (c.appId && outApps.has(c.appId)) return false;
      if (!term) return true;
      const hay = [p.name, p.email, c.referredBy, p.education.field, p.education.institution, ...p.certifications, ...p.skills, ...p.jobs.map((j) => j.title)].join(' ').toLowerCase();
      return hay.includes(term);
    });
  }, [job, q, stage, minScore, minExp, minEdu, filter, outApps]);

  const list = useMemo(() => {
    const out = kwSel.length ? base.filter((c) => meetsEntries(c, kwSel, kwAll)) : base;
    return [...out].sort((a, b) =>
      sort === 'experience' ? b.parsed.experienceYears - a.parsed.experienceYears : sort === 'name' ? a.parsed.name.localeCompare(b.parsed.name) : sort === 'newest' ? b.addedAt - a.addedAt : b.result.total - a.result.total,
    );
  }, [base, kwSel, kwAll, sort]);

  const jdKw = useMemo<PostKeywords | null>(() => (job ? jdKeywordsFor(job) : null), [job]);
  // each criterion's entries from the job description, then HR's own, then any applied entry no longer listed
  const kwRows = useMemo(() => (jdKw?.rows || []).map((r) => {
    const own = (job && kwAdded[job.id]?.[r.key]) || [];
    const extra = kwSel.filter((k) => k.startsWith(`${r.key}::`)).map((k) => k.slice(r.key.length + 2));
    const seen = new Set<string>();
    const entries = [...r.entries, ...own, ...extra].filter((e) => !seen.has(e.toLowerCase()) && !!seen.add(e.toLowerCase()));
    return { ...r, entries, own: new Set(own.map((e) => e.toLowerCase())) };
  }), [jdKw, kwAdded, kwSel, job]);
  // counted only while the panel is open: each entry is checked against every listed candidate
  const kwCounts = useMemo(() => (showKeywords
    ? new Map(kwRows.flatMap((r) => r.entries.map((e) => [entryKey(r.key, e), base.filter((c) => matchesEntry(c, r.key, e)).length] as const)))
    : null), [showKeywords, kwRows, base]);
  const toggleKw = (key: string) => setKwPick((s) => (s.includes(key) ? s.filter((x) => x !== key) : [...s, key]));
  const applyKw = () => {
    if (!job) return;
    setKwApplied((m) => {
      const { [job.id]: _old, ...rest } = m;
      return kwPick.length ? { ...rest, [job.id]: { keys: kwPick, all: kwPickAll } } : rest;
    });
    setSel([]);
  };
  const clearKw = () => {
    setKwPick([]);
    if (job) setKwApplied((m) => { const { [job.id]: _old, ...rest } = m; return rest; });
  };
  /** An entry HR adds to a criterion of this post: kept in this browser for the post, and picked. */
  const addKw = (row: RowKey, raw: string) => {
    const e = raw.trim().replace(/\s+/g, ' ');
    if (!e || !job) return;
    const listed = kwRows.find((r) => r.key === row)?.entries.find((x) => x.toLowerCase() === e.toLowerCase());
    if (!listed) setKwAdded((m) => saveAddedEntries({ ...m, [job.id]: { ...m[job.id], [row]: [...(m[job.id]?.[row] || []), e] } }));
    const key = entryKey(row, listed || e);
    setKwPick((s) => (s.includes(key) ? s : [...s, key]));
  };
  /** Remove one of HR's own entries (and its pick). */
  const removeKw = (row: RowKey, e: string) => {
    if (!job) return;
    setKwAdded((m) => saveAddedEntries({ ...m, [job.id]: { ...m[job.id], [row]: (m[job.id]?.[row] || []).filter((x) => x.toLowerCase() !== e.toLowerCase()) } }));
    setKwPick((s) => s.filter((k) => k !== entryKey(row, e)));
  };
  const kwDirty = JSON.stringify([[...kwPick].sort(), kwPickAll]) !== JSON.stringify([[...kwSel].sort(), kwAll]);

  if (!job) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center">
        <p className="text-4xl mb-3">👥</p>
        <h2 className="text-xl font-bold mb-2">No active job</h2>
        <Link to="/advertisements" className="text-brand-300 underline">Create a job advertisement and its posts</Link>
      </div>
    );
  }

  const rankOf = new Map([...job.candidates].filter((c) => !(c.appId && outApps.has(c.appId))).sort((a, b) => b.result.total - a.result.total).map((c, i) => [c.id, i + 1]));
  const sf = 'rounded-lg bg-slate-900/80 border border-slate-700 px-2 py-1.5 text-xs';
  const toggle = (id: string, v: boolean) => setSel((s) => (v ? [...s, id] : s.filter((x) => x !== id)));
  const transfer = async () => {
    const targets = sel.length ? job.candidates.filter((c) => sel.includes(c.id)) : job.candidates;
    let ok = 0;
    for (const c of targets) if (await syncCandidate(job, c)) ok++;
    pushToast(ok ? `Synced ${ok}/${targets.length} candidate(s) to the database` : 'Database unavailable — data is kept locally', ok ? 'ok' : 'warn');
  };
  const fetchApplications = async () => {
    const n = await refreshApps();
    pushToast(n ? `Imported ${n} new application(s)` : 'No new applications');
  };
  const chosen = job.candidates.filter((c) => sel.includes(c.id));

  /** One ZIP of the original CV files: the selected candidates, else everyone listed (filters apply), best rank first. */
  const downloadCvs = async () => {
    if (cvProgress) return;
    const targets = (sel.length ? chosen : list).slice().sort((a, b) => (rankOf.get(a.id) ?? 0) - (rankOf.get(b.id) ?? 0));
    if (!targets.length) return pushToast('No candidates to download', 'warn');
    const files: { name: string; data: Uint8Array<ArrayBuffer> }[] = [];
    const missing: string[] = [];
    const used = new Set<string>();
    let done = 0;
    setCvProgress(`0/${targets.length}`);
    for (let i = 0; i < targets.length; i += 4) {
      const batch = targets.slice(i, i + 4);
      const urls = await Promise.all(batch.map((c) => fetchCandidateFile(c, false).catch(() => null)));
      batch.forEach((c, k) => {
        const m = /^data:([^;,]+)[^,]*,(.*)$/s.exec(urls[k] || '');
        if (!m) { missing.push(c.parsed.name || c.fileName); return; }
        const ext = CV_EXT[m[1]] || c.fileName.split('.').pop()?.toLowerCase() || 'pdf';
        let name = `${String(rankOf.get(c.id) ?? 0).padStart(2, '0')} - ${safeName(c.parsed.name || c.fileName)} (${Math.round(c.result.total)})`;
        while (used.has(name)) name += '_';
        used.add(name);
        files.push({ name: `${name}.${ext}`, data: Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0)) });
      });
      done += batch.length;
      setCvProgress(`${done}/${targets.length}`);
    }
    setCvProgress('');
    if (!files.length) return pushToast('None of these candidates has a CV file', 'warn');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(makeZip(files));
    a.download = `${safeName(job.title)} - CVs.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    pushToast(`Downloaded ${files.length} CV(s)` + (missing.length ? ` · no CV file for ${missing.length}: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}` : ''), missing.length ? 'warn' : 'ok');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-3xl font-extrabold">Candidates</h1>
          <p className="text-sm text-slate-400">Ranked by screening score for: {job.title}</p>
        </div>
        <div className="flex gap-2 text-sm font-semibold">
          <button onClick={() => job.candidates.length && setForms(sel.length ? sel : job.candidates.map((c) => c.id))} className="px-4 py-2 rounded-xl bg-slate-800/70 border border-slate-700">📋 NDMA Forms</button>
          <button onClick={fetchApplications} className="px-4 py-2 rounded-xl bg-slate-800/70 border border-slate-700">📥 Fetch applications</button>
          <button onClick={transfer} className="px-4 py-2 rounded-xl bg-slate-800/70 border border-slate-700">💾 Transfer to DB</button>
          <button onClick={downloadCvs} disabled={!!cvProgress} title={sel.length ? 'CV files of the selected candidates, in one ZIP' : 'CV files of every candidate listed below, in one ZIP'} className="px-4 py-2 rounded-xl bg-slate-800/70 border border-slate-700 disabled:opacity-60">{cvProgress ? `⏳ CVs ${cvProgress}` : '⬇ Download CVs'}</button>
          <button onClick={() => exportCsv(job, job.candidates)} className="px-4 py-2 rounded-xl bg-slate-800/70 border border-slate-700">⬇ Export CSV</button>
        </div>
      </div>

      <div className="glass-card rounded-xl p-3 flex flex-wrap gap-2 items-center">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Name, skill, degree, university, employer…" className={sf + ' flex-1 min-w-[200px]'} />
        {/* Keywords, Criteria, University and Filters open one panel at a time, right under this bar */}
        <button onClick={() => { setShowKeywords((v) => !v); setShowCriteria(false); setShowUniversityCriteria(false); setShowFilters(false); }} aria-expanded={showKeywords}
          title="Entries for every scoring criterion of this post, from its job description: list the candidates who meet them"
          className={`${sf} flex items-center gap-1.5 font-semibold ${kwSel.length ? '!border-brand-500 text-brand-200 bg-brand-500/15' : ''}`}>
          <Tags className="w-3.5 h-3.5" />Keywords{kwSel.length > 0 && <span className="ml-0.5 rounded-full bg-brand-500 text-white px-1.5 text-[10px] leading-4">{kwSel.length}</span>}
        </button>
        <button onClick={() => { setShowCriteria((v) => !v); setShowFilters(false); setShowKeywords(false); }} aria-expanded={showCriteria} title="Scoring weightage for every candidate of this post"
          className={`${sf} flex items-center gap-1.5 font-semibold ${job?.weights ? '!border-brand-500 text-brand-200 bg-brand-500/15' : ''}`}>
          <Scale className="w-3.5 h-3.5" />Criteria{job?.weights && <span className="ml-0.5 text-[10px] font-normal text-brand-300">custom</span>}
        </button>
        <button onClick={() => { setShowUniversityCriteria((v) => !v); setShowCriteria(false); setShowFilters(false); setShowKeywords(false); }} aria-expanded={showUniversityCriteria} title="Set the university preference bonus for candidate ranking"
          className={`${sf} flex items-center gap-1.5 font-semibold ${job?.universityCriteria ? '!border-brand-500 text-brand-200 bg-brand-500/15' : ''}`}>
          <GraduationCap className="w-3.5 h-3.5" />University{job?.universityCriteria ? <span className="ml-0.5 text-[10px] font-normal text-brand-300">+{job.universityCriteria.weight} pts</span> : null}
        </button>
        <button onClick={() => { setShowFilters((v) => !v); setShowCriteria(false); setShowKeywords(false); }} aria-expanded={showFilters} className={`${sf} flex items-center gap-1.5 font-semibold ${filtersOn ? '!border-brand-500 text-brand-200 bg-brand-500/15' : ''}`}>
          <SlidersHorizontal className="w-3.5 h-3.5" />Filters{filtersOn > 0 && <span className="ml-0.5 rounded-full bg-brand-500 text-white px-1.5 text-[10px] leading-4">{filtersOn}</span>}
        </button>
        <select className={sf} value={stage} onChange={(e) => setStageF(e.target.value)}><option value="all">All stages</option>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>
        <select className={sf} value={minScore} onChange={(e) => setMinScore(+e.target.value)}><option value={0}>Any score</option><option value={40}>40+</option><option value={60}>60+</option><option value={80}>80+</option></select>
        <select className={sf} value={minExp} onChange={(e) => setMinExp(+e.target.value)}><option value={0}>Any exp</option>{[1, 3, 5, 8, 10].map((n) => <option key={n} value={n}>{n}+ yrs</option>)}</select>
        <select className={sf} value={minEdu} onChange={(e) => setMinEdu(+e.target.value)}><option value={0}>Any education</option><option value={2}>Bachelor+</option><option value={3}>Master+</option><option value={4}>PhD</option></select>
        <select className={sf} value={sort} onChange={(e) => setSort(e.target.value)}><option value="score">Sort: score</option><option value="experience">experience</option><option value="name">name</option><option value="newest">newest</option></select>
        <button onClick={() => setHideRef((v) => !v)} className={sf}>👁 {hideRef ? 'Show' : 'Hide'} Referrers</button>
      </div>

      {/* kept mounted while hidden, so weightages being edited survive a look at the filters */}
      <div hidden={!showCriteria}><CriteriaPanel job={job} open={showCriteria} onClose={() => setShowCriteria(false)} onApplied={() => { void refreshApps(); }} /></div>
      <div hidden={!showUniversityCriteria}><UniversityCriteriaPanel job={job} open={showUniversityCriteria} onClose={() => setShowUniversityCriteria(false)} onApplied={() => { void refreshApps(); }} /></div>
      {showFilters && (
        <FilterPanel
          draft={draft}
          setDraft={setDraft}
          onApply={() => { setFilter(fromDraft(draft)); setSel([]); }}
          onClear={() => { setFilter(EMPTY_FILTER); setDraft(toDraft(EMPTY_FILTER)); }}
          onUsePost={() => setDraft(toDraft(filterFromJob(job)))}
          onClose={() => setShowFilters(false)}
          dirty={JSON.stringify(fromDraft(draft)) !== JSON.stringify(filter)}
        />
      )}
      {showKeywords && (
        <KeywordsPanel
          title={job.title}
          rows={kwRows}
          facts={jdKw?.facts || ''}
          counts={kwCounts}
          listed={base.length}
          generated={!!jdKw?.generated}
          picked={kwPick}
          all={kwPickAll}
          dirty={kwDirty}
          applied={kwSel.length}
          onToggle={toggleKw}
          onMatchAll={setKwPickAll}
          onAdd={addKw}
          onRemove={removeKw}
          onApply={applyKw}
          onClear={clearKw}
          onClose={() => setShowKeywords(false)}
        />
      )}
      {kwSel.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="text-brand-200 font-semibold">Keywords applied: {describeEntries(kwSel, kwAll)}</span>
          {!filtersOn && <span className="text-slate-400">· showing {list.length} of {job.candidates.length} candidates</span>}
          <button onClick={clearKw} className="ml-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 flex items-center gap-1"><X className="w-3 h-3" />Remove keywords</button>
        </div>
      )}
      {filtersOn > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
          <span className="text-brand-200 font-semibold">{filtersOn} filter{filtersOn === 1 ? '' : 's'} on</span>
          <span className="text-slate-400">· showing {list.length} of {job.candidates.length} candidates</span>
          <button onClick={() => { setFilter(EMPTY_FILTER); setDraft(toDraft(EMPTY_FILTER)); }} className="ml-1 px-2 py-1 rounded-lg border border-slate-700 hover:bg-slate-800 flex items-center gap-1"><X className="w-3 h-3" />Remove filters</button>
        </div>
      )}

      {sel.length > 0 && (
        <div className="glass-card rounded-xl p-3 flex flex-wrap items-center gap-2 text-xs border border-brand-500/40">
          <b>{sel.length} selected</b>
          <button disabled={sel.length < 2 || sel.length > 3} onClick={() => setCompare(true)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-40">Compare (2–3)</button>
          <button onClick={() => setScoring(true)} title="Edit the weightage and scores of the selected CVs" className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">⚖ Edit scores</button>
          <button onClick={() => { sel.forEach((id) => setStage(job.id, id, 'shortlisted')); setSel([]); }} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white">Shortlist</button>
          <button onClick={() => { sel.forEach((id) => setStage(job.id, id, 'rejected')); setSel([]); }} className="px-3 py-1.5 rounded-lg bg-amber-600 text-white">Reject</button>
          <button onClick={() => setForms(sel)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">NDMA Forms</button>
          <button onClick={transfer} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">Sync to DB</button>
          <button onClick={downloadCvs} disabled={!!cvProgress} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-60">{cvProgress ? `CVs ${cvProgress}` : 'Download CVs'}</button>
          <button onClick={() => exportCsv(job, chosen)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">Export</button>
          <button onClick={() => { if (confirm(`Delete ${sel.length} candidate(s)?`)) { deleteCandidates(job.id, sel); setSel([]); } }} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white">Delete</button>
          <button onClick={() => setSel([])} className="ml-auto text-slate-400">Clear</button>
        </div>
      )}

      {!list.length ? (
        <div className="glass-card rounded-2xl p-10 text-center text-slate-400">
          {job.candidates.length ? <>No candidates match these filters.{filtersOn > 0 && <> <button onClick={() => { setFilter(EMPTY_FILTER); setDraft(toDraft(EMPTY_FILTER)); }} className="text-brand-300 underline">Remove filters</button> to see all {job.candidates.length}.</>}{kwSel.length > 0 && <> <button onClick={clearKw} className="text-brand-300 underline">Remove keywords</button></>}</> : <>No CVs yet. <Link to="/cv-upload" className="text-brand-300 underline">Upload CVs</Link></>}
        </div>
      ) : (
        <div className="space-y-3">
          {list.map((c) => <CandidateCard key={c.id} jobId={job.id} c={c} rank={rankOf.get(c.id)} selected={sel.includes(c.id)} onSelect={(v) => toggle(c.id, v)} onOpen={() => setOpen(c.id)} hideReferrer={hideRef} />)}
        </div>
      )}

      {open && <CandidateModal jobId={job.id} candId={open} onClose={() => setOpen(null)} />}
      {forms && <NdmaFormModal job={job} cands={job.candidates.filter((c) => forms.includes(c.id))} onClose={() => setForms(null)} />}
      {compare && <CompareModal jobId={job.id} ids={sel} onClose={() => setCompare(false)} />}
      {scoring && <BulkScoreModal jobId={job.id} ids={sel} onClose={() => setScoring(false)} />}
    </div>
  );
};

const label = 'block text-xs font-bold text-slate-200 mb-1.5';
const hint = 'font-normal text-slate-400';
const field = 'w-full rounded-xl bg-slate-950/60 border border-slate-700 px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 outline-none focus:border-brand-500';

/** HR's detailed filter: the same fields as a post's screening criteria. Applied with the button, removed with Clear. */
const FilterPanel: React.FC<{ draft: Draft; setDraft: (d: Draft) => void; onApply: () => void; onClear: () => void; onUsePost: () => void; onClose: () => void; dirty: boolean }> = ({ draft, setDraft, onApply, onClear, onUsePost, onClose, dirty }) => {
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const desc = descriptionNeed(draft.description);
  return (
    <form onSubmit={(e) => { e.preventDefault(); onApply(); }} className="glass-card rounded-xl p-4 sm:p-5 space-y-4 border border-brand-500/30">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold flex items-center gap-2 mr-auto"><SlidersHorizontal className="w-4 h-4 text-brand-300" />Filter candidates</h2>
        <button type="button" onClick={onUsePost} className="text-xs px-3 py-1.5 rounded-lg border border-slate-700 hover:bg-slate-800">Use this post's criteria</button>
        <button type="button" onClick={onClose} title="Hide filters (they stay applied)" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-4 h-4" /></button>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        <label><span className={label}>Minimum experience (years) <span className={hint}>at least</span></span>
          <input type="number" min={0} max={50} step={0.5} value={draft.minExperience} onChange={(e) => set({ minExperience: e.target.value })} className={field} />
        </label>
        <label><span className={label}>Education <span className={hint}>at least</span></span>
          <select value={draft.education} onChange={(e) => set({ education: e.target.value as EduReq })} className={field}>
            {EDU_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      </div>
      <label className="block"><span className={label}>Required skills <span className={hint}>(comma-separated) · must have all</span></span>
        <input value={draft.required} onChange={(e) => set({ required: e.target.value })} placeholder="e.g. GIS, Remote Sensing, Python" className={field} />
      </label>
      <label className="block"><span className={label}>Nice-to-have skills <span className={hint}>(comma-separated) · at least one</span></span>
        <input value={draft.nice} onChange={(e) => set({ nice: e.target.value })} placeholder="e.g. Power BI, AutoCAD" className={field} />
      </label>
      <label className="block"><span className={label}>Screening keywords <span className={hint}>(comma-separated) · all must appear in the CV</span></span>
        <input value={draft.keywords} onChange={(e) => set({ keywords: e.target.value })} placeholder="e.g. flood, early warning" className={field} />
      </label>
      <label className="block"><span className={label}>Post description <span className={hint}>· the CV mentions at least half of its main terms</span></span>
        <textarea rows={3} value={draft.description} onChange={(e) => set({ description: e.target.value })} placeholder="Paste or type the post description" className={field + ' resize-y'} />
        {desc.terms.length > 0 && <span className="block mt-1.5 text-[11px] text-slate-400">Main terms ({desc.need} of {desc.terms.length} needed): {desc.terms.join(', ')}</span>}
      </label>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="submit" className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold">{dirty ? 'Apply filters' : 'Filters applied ✓'}</button>
        <button type="button" onClick={onClear} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Clear all</button>
        <span className="text-[11px] text-slate-500">Empty fields are ignored. Clear all shows every candidate again.</span>
      </div>
    </form>
  );
};

// ------------------------------------------------------------------ Keywords panel
type AddedEntries = Record<string, Partial<Record<RowKey, string[]>>>;
const ADDED_KEY = 'talentlens_keyword_entries';
function loadAddedEntries(): AddedEntries {
  try { return JSON.parse(localStorage.getItem(ADDED_KEY) || '{}') || {}; } catch { return {}; }
}
function saveAddedEntries(m: AddedEntries): AddedEntries {
  try { localStorage.setItem(ADDED_KEY, JSON.stringify(m)); } catch { /* keep them for this visit */ }
  return m;
}
const entryKey = (row: RowKey, entry: string) => `${row}::${entry}`;
const splitKey = (key: string) => { const i = key.indexOf('::'); return { row: key.slice(0, i) as RowKey, entry: key.slice(i + 2) }; };
const ROW_LABEL = Object.fromEntries(ROWS.map((r) => [r.key, r.label])) as Record<RowKey, string>;

/** Picked entries grouped by criterion: a candidate must meet every criterion, and within one any (or all) of its entries. */
function meetsEntries(c: Candidate, keys: string[], all: boolean): boolean {
  const byRow = new Map<RowKey, string[]>();
  keys.forEach((k) => { const { row, entry } = splitKey(k); byRow.set(row, [...(byRow.get(row) || []), entry]); });
  return [...byRow].every(([row, entries]) => (all ? entries.every((e) => matchesEntry(c, row, e)) : entries.some((e) => matchesEntry(c, row, e))));
}
/** "Experience: 4+ years · Required skills: Python or SQL" */
function describeEntries(keys: string[], all: boolean): string {
  const byRow = new Map<RowKey, string[]>();
  keys.forEach((k) => { const { row, entry } = splitKey(k); byRow.set(row, [...(byRow.get(row) || []), entry]); });
  return ROWS.filter((r) => byRow.has(r.key)).map((r) => `${r.label}: ${byRow.get(r.key)!.join(all ? ' and ' : ' or ')}`).join(' · ');
}

/** A small box at the end of a row for HR's own entry of that criterion. */
const AddEntry: React.FC<{ hint: string; onAdd: (e: string) => void }> = ({ hint, onAdd }) => {
  const [v, setV] = useState('');
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (v.trim()) { onAdd(v); setV(''); } }} className="flex items-center">
      <input value={v} onChange={(e) => setV(e.target.value)} placeholder={`+ Add (${hint})`} aria-label="Add an entry"
        className="w-48 rounded-full bg-slate-950/60 border border-dashed border-slate-600 px-3 py-1 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-brand-500" />
    </form>
  );
};

/**
 * For each scoring criterion of the post, entries from its job description (and HR's own), each with how many of the
 * listed candidates meet it. Clicking picks entries; Apply lists only the candidates who meet them. No score changes.
 */
const KeywordsPanel: React.FC<{
  title: string; rows: { key: RowKey; label: string; hint: string; entries: string[]; own: Set<string> }[]; facts: string;
  counts: Map<string, number> | null; listed: number; generated: boolean; picked: string[]; all: boolean; dirty: boolean; applied: number;
  onToggle: (key: string) => void; onMatchAll: (all: boolean) => void; onAdd: (row: RowKey, e: string) => void; onRemove: (row: RowKey, e: string) => void;
  onApply: () => void; onClear: () => void; onClose: () => void;
}> = ({ title, rows, facts, counts, listed, generated, picked, all, dirty, applied, onToggle, onMatchAll, onAdd, onRemove, onApply, onClear, onClose }) => {
  const seg = (on: boolean) => `px-2.5 py-1 ${on ? 'bg-brand-500/25 text-brand-100 font-semibold' : 'text-slate-400 hover:text-white'}`;
  return (
    <section className="glass-card rounded-xl p-4 sm:p-5 space-y-3 border border-brand-500/30" aria-label="Keywords">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-bold flex items-center gap-2 mr-auto"><Tags className="w-4 h-4 text-brand-300" />Keywords · {title}</h2>
        <div role="group" aria-label="How picked entries of one criterion combine" className="flex items-center rounded-lg border border-slate-700 overflow-hidden text-xs">
          <button type="button" onClick={() => onMatchAll(false)} aria-pressed={!all} className={seg(!all)}>Any in a row</button>
          <button type="button" onClick={() => onMatchAll(true)} aria-pressed={all} className={seg(all)}>All in a row</button>
        </div>
        <button type="button" onClick={onClose} title="Hide keywords (applied entries stay applied)" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-4 h-4" /></button>
      </div>
      <p className="text-xs text-slate-400">
        {generated ? 'From this post’s own criteria and description.' : 'From this post’s job description in the vacancy announcement.'}{' '}
        Pick entries, then Apply: a candidate must meet every criterion you picked from, and any (or all) of its entries. Years are checked against
        the candidate’s experience, degree levels against their education, everything else in their CV. The number shows how many of the {listed} listed candidates meet an entry. Scores never change.
        {facts && <span className="block mt-1 text-slate-300">{facts}</span>}
      </p>
      <div className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.key} className="grid sm:grid-cols-[170px_1fr] gap-x-3 gap-y-1.5 items-start">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 sm:pt-1.5">{r.label}</h3>
            <div className="flex flex-wrap items-center gap-2">
              {r.entries.map((e) => {
                const key = entryKey(r.key, e);
                const on = picked.includes(key);
                const n = counts?.get(key) ?? 0;
                const own = r.own.has(e.toLowerCase());
                return (
                  <span key={key} className={`text-xs rounded-full border flex items-center ${on ? 'border-brand-500 bg-brand-500/20 text-brand-100' : n ? 'border-slate-600 bg-slate-800/60 text-slate-200 hover:border-brand-500/60' : 'border-slate-800 text-slate-500 hover:border-slate-600'} ${own ? 'border-dashed' : ''}`}>
                    <button type="button" onClick={() => onToggle(key)} aria-pressed={on} title={`${n} of ${listed} listed candidates meet “${e}”`} className="pl-3 pr-1.5 py-1 flex items-center gap-1.5">
                      {on && <span aria-hidden>✓</span>}{e}
                      <span className={`rounded-full px-1.5 text-[10px] leading-4 tabular-nums ${on ? 'bg-brand-500 text-white' : 'bg-slate-700/80 text-slate-300'}`}>{n}</span>
                    </button>
                    {own && <button type="button" onClick={() => onRemove(r.key, e)} title={`Remove “${e}”`} className="pr-2 text-slate-400 hover:text-white">×</button>}
                  </span>
                );
              })}
              <AddEntry hint={r.hint} onAdd={(e) => onAdd(r.key, e)} />
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={onApply} disabled={!dirty} className="btn-primary px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-60">
          {dirty ? (picked.length ? `Apply ${picked.length} entr${picked.length === 1 ? 'y' : 'ies'}` : 'Apply (show everyone)') : applied ? 'Applied ✓' : 'Apply'}
        </button>
        {(picked.length > 0 || applied > 0) && <button type="button" onClick={onClear} className="px-3 py-2 rounded-lg text-sm text-slate-300 border border-slate-700 hover:bg-slate-800">Clear</button>}
        <span className="text-[11px] text-slate-500">Entries you add are kept for this post in this browser; × removes them.</span>
      </div>
    </section>
  );
};
