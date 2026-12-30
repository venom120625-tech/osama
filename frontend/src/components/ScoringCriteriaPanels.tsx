// The post's scoring weightage and university preference editors, shared by the Candidates and Settings pages.
import React, { useEffect, useState } from 'react';
import { GraduationCap, Scale, X } from 'lucide-react';
import { syncCandidate } from '../lib/db';
import { MAX_UNIVERSITY_WEIGHT, PART_KEYS, PART_LABELS, postWeights, scaleWeights, scoresExperience, weightsFor } from '../lib/scorer';
import { getState, pushToast, setPostWeights, setUniversityCriteria } from '../lib/store';
import type { Candidate, Job, ScoreKey, UniversityCriteria } from '../lib/types';
import { DEFAULT_UNIVERSITY_CRITERIA, INTERNATIONAL_UNIVERSITIES, TOP_PAKISTANI_UNIVERSITIES, universityTier } from '../lib/universities';

const toDraftWeights = (w: Record<ScoreKey, number>) => Object.fromEntries(PART_KEYS.map((k) => [k, String(w[k])])) as Record<ScoreKey, string>;

/**
 * The post's scoring weightage, set once for every candidate (now and later, on every HR user's screen). Apply
 * re-scores them all, also without changes; hand-edited scores on single CVs stay, hand-edited weightages give way.
 * Weightages typed in any total are scaled to 100% on Apply, keeping their proportions.
 */
export const CriteriaPanel: React.FC<{ job: Job; open: boolean; onClose?: () => void; onApplied: () => void }> = ({ job, open, onClose, onApplied }) => {
  const current = postWeights(job);
  const [draft, setDraft] = useState(() => toDraftWeights(current));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  // follow a weightage applied elsewhere (another HR user) or another post
  useEffect(() => setDraft(toDraftWeights(postWeights(job))), [job.id, JSON.stringify(job.weights ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) setDone(''); }, [open]);
  const expScored = scoresExperience(job.title);
  const values = Object.fromEntries(PART_KEYS.map((k) => [k, k === 'experience' && !expScored ? 0 : Math.max(0, Math.min(100, Math.round(Number(draft[k]) || 0)))])) as Record<ScoreKey, number>;
  const sum = PART_KEYS.reduce((a, k) => a + values[k], 0);
  // what Apply saves: the weightages as typed, scaled to add up to 100%
  const scaled = scaleWeights(values);
  const willScale = sum > 0 && sum !== 100;
  const dirty = PART_KEYS.some((k) => values[k] !== current[k]);
  const defaults = weightsFor(job.title);
  const isDefault = PART_KEYS.every((k) => scaled[k] === defaults[k]);
  const n = job.candidates.length;
  const mean = (k: ScoreKey) => (n ? job.candidates.reduce((a, c) => a + c.result.parts[k].pct, 0) / n : 0);
  const avg = (k: ScoreKey) => Math.round(mean(k));
  const universityWeight = Math.max(0, Math.min(MAX_UNIVERSITY_WEIGHT, job.universityCriteria?.weight ?? DEFAULT_UNIVERSITY_CRITERIA.weight));
  const avgTotal = n ? Math.round(job.candidates.reduce((sum, candidate) => {
    const baseTotal = PART_KEYS.reduce((scoreTotal, k) => scoreTotal + (scaled[k] * candidate.result.parts[k].pct) / 100, 0);
    const universityBonus = (Math.max(0, candidate.result.university.pct - 50) / 50) * universityWeight;
    return sum + Math.min(100, baseTotal + universityBonus);
  }, 0) / n) : 0;
  const apply = async (w: Record<ScoreKey, number> | null, note = '') => {
    setBusy(true);
    setDone('');
    const before = new Map(job.candidates.map((c) => [c.id, Math.round(c.result.total)]));
    try {
      const saved = await setPostWeights(job.id, w);
      const after = getState().jobs.find((j) => j.id === job.id)?.candidates ?? [];
      const changed = after.filter((c) => before.get(c.id) !== Math.round(c.result.total)).length;
      const what = w ? 'This weightage' : 'The default weightage';
      const msg = note + (n
        ? `${what} was applied to all ${n} candidate${n === 1 ? '' : 's'}: ${changed ? `${changed} score${changed === 1 ? '' : 's'} changed` : 'no score changed'}.`
        : `${what} was saved for this post; candidates who apply will be scored with it.`);
      setDone(saved ? msg : `${msg} It applies on this device only: the server did not save it.`);
      if (saved) pushToast(msg);
      onApplied();
    } catch (e: any) {
      pushToast(`The weightage could not be applied: ${e?.message || e}`, 'err');
    } finally {
      setBusy(false);
    }
  };
  const cell = 'px-3 py-2.5';
  return (
    <section className="glass-card rounded-xl p-4 sm:p-5 space-y-4 border border-brand-500/30" aria-label="Scoring criteria">
      <div className="flex flex-wrap items-start gap-2">
        <div className="mr-auto">
          <h2 className="font-bold flex items-center gap-2"><Scale className="w-4 h-4 text-brand-300" />Scoring criteria · {job.title}</h2>
          <p className="text-xs text-slate-400 mt-0.5">One weightage for every candidate of this post ({n}), including later applicants and on every HR user's screen. The six weights total 100%; the university factor adds a bonus of up to {universityWeight} points.{job.weights ? ' A custom weightage is in use.' : ' The default weightage is in use.'}</p>
        </div>
        {onClose && <button type="button" onClick={onClose} title="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-4 h-4" /></button>}
      </div>
      <div className="rounded-xl border border-slate-700 overflow-x-auto">
        <table className="w-full text-sm min-w-[520px]">
          <thead className="bg-slate-900/80 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            <tr><th className={`${cell} text-left`}>Criteria</th><th className={`${cell} text-center`}>Weightage</th><th className={`${cell} text-center`}>Avg. score</th><th className={`${cell} text-right`}>Avg. points</th></tr>
          </thead>
          <tbody>
            {PART_KEYS.map((k) => {
              const off = k === 'experience' && !expScored;
              return (
                <tr key={k} className="border-t border-slate-800">
                  <td className={cell}><div className={`font-semibold ${off ? 'text-slate-500' : ''}`}>{PART_LABELS[k]}</div>{off && <div className="text-[11px] text-slate-500">Not scored for Assistant Manager posts</div>}</td>
                  <td className={`${cell} text-center whitespace-nowrap`}>
                    <input type="number" min={0} max={100} step={1} value={off ? 0 : draft[k]} disabled={off || busy} aria-label={`${PART_LABELS[k]} weightage`}
                      onChange={(e) => { setDraft({ ...draft, [k]: e.target.value }); setDone(''); }}
                      className="w-16 rounded-lg bg-slate-950/60 border border-slate-700 px-2 py-1.5 text-center text-sky-300 font-semibold disabled:opacity-40 outline-none focus:border-brand-500" />
                    <span className="ml-1 text-xs text-slate-400">%</span>
                    {willScale && !off && <span className="ml-1.5 inline-block w-11 text-left text-xs font-semibold text-amber-300 tabular-nums" title="Scaled to add up to 100%">→ {scaled[k]}%</span>}
                  </td>
                  <td className={`${cell} text-center tabular-nums text-slate-300`}>{off ? '—' : `${avg(k)}%`}</td>
                  <td className={`${cell} text-right tabular-nums font-semibold`}>{off ? 0 : Math.round((scaled[k] * mean(k)) / 100)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="border-t border-slate-700 bg-slate-900/60 font-bold">
            <tr>
              <td className={cell}>Total</td>
              <td className={`${cell} text-center whitespace-nowrap ${sum === 100 ? 'text-sky-300' : 'text-amber-300'}`}>{sum}%{willScale && <span className="ml-1.5 inline-block w-11 text-left text-xs">→ 100%</span>}</td>
              <td className={cell} />
              <td className={`${cell} text-right text-purple-300`} title="Average total score of this post's candidates with this weightage">{avgTotal}/100</td>
            </tr>
          </tfoot>
        </table>
      </div>
      {sum === 0 && <p className="text-xs text-amber-300">Give at least one criterion a weightage.</p>}
      {willScale && (
        <p className="text-xs text-amber-300">
          The weightages add up to {sum}%. Apply scales them to 100% and keeps their proportions (the numbers after the arrows).{' '}
          <button type="button" disabled={busy} onClick={() => { setDraft(toDraftWeights(scaled)); setDone(''); }} className="font-semibold underline hover:text-amber-200">Scale to 100% now</button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {/* works at any total (scaled to 100%) and without changes (re-scores everyone); the default's numbers stay the default */}
        <button type="button" disabled={busy || sum === 0} onClick={() => apply(isDefault ? null : scaled, willScale ? `Your weightages added up to ${sum}%, so they were scaled to 100%. ` : '')}
          className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50"
          title={sum === 0 ? 'Give at least one criterion a weightage' : `Re-score every candidate of this post with this weightage${willScale ? ' (scaled to 100%)' : ''}${dirty ? ' and save it for the post' : ''}`}>
          {busy ? 'Applying…' : n ? `Apply to all ${n} candidate${n === 1 ? '' : 's'}` : 'Save for this post'}
        </button>
        {dirty && <button type="button" disabled={busy} onClick={() => { setDraft(toDraftWeights(current)); setDone(''); }} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Undo changes</button>}
        {job.weights && <button type="button" disabled={busy} onClick={() => confirm('Go back to the default weightage for every candidate of this post?') && apply(null)} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Reset to default</button>}
        <span className="text-[11px] text-slate-500">Default: {PART_KEYS.filter((k) => defaults[k]).map((k) => `${PART_LABELS[k]} ${defaults[k]}%`).join(' · ')}. Scores edited by hand on single CVs are kept.</span>
      </div>
      {done && <p role="status" className="text-sm text-emerald-300">✓ {done}</p>}
    </section>
  );
};

/** A capped university preference bonus added to the six regular criteria. */
export const UniversityCriteriaPanel: React.FC<{ job: Job; open: boolean; onClose?: () => void; onApplied: () => void }> = ({ job, open, onClose, onApplied }) => {
  const current = job.universityCriteria || DEFAULT_UNIVERSITY_CRITERIA;
  const [international, setInternational] = useState(current.international || []);
  const [national, setNational] = useState(current.national || current.universities || []);
  const [weight, setWeight] = useState(String(current.weight));
  const [tier, setTier] = useState<'international' | 'national'>('international');
  const [choice, setChoice] = useState('');
  const [custom, setCustom] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  useEffect(() => {
    const cfg = job.universityCriteria || DEFAULT_UNIVERSITY_CRITERIA;
    setInternational(cfg.international || []);
    setNational(cfg.national || cfg.universities || []);
    setWeight(String(cfg.weight));
  }, [job.id, JSON.stringify(job.universityCriteria ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!open) setDone(''); }, [open]);
  const numericWeight = Math.max(0, Math.min(MAX_UNIVERSITY_WEIGHT, Math.round(Number(weight) || 0)));
  const draft: UniversityCriteria = { international, national, weight: numericWeight };
  const dirty = JSON.stringify(draft) !== JSON.stringify(current);
  const add = () => {
    const name = choice === 'Other / enter a university' ? custom.trim() : choice;
    const all = [...international, ...national];
    if (name && !all.some((u) => u.toLowerCase() === name.toLowerCase())) {
      if (tier === 'international') setInternational((u) => [...u, name]);
      else setNational((u) => [...u, name]);
    }
    setChoice('');
    setCustom('');
    setDone('');
  };
  const preferred = (c: Candidate) => {
    const candidateTier = universityTier(c.parsed.education.institution || '', draft);
    return candidateTier === 'international' || candidateTier === 'top_national';
  };
  const matches = job.candidates.filter(preferred).length;
  const apply = async (cfg: UniversityCriteria | null) => {
    setBusy(true);
    setDone('');
    const before = new Map(job.candidates.map((c) => [c.id, c.result.total]));
    try {
      const saved = await setUniversityCriteria(job.id, cfg);
      const after = getState().jobs.find((j) => j.id === job.id)?.candidates ?? [];
      const changed = after.filter((c) => before.get(c.id) !== c.result.total).length;
      let dbSync = '';
      if (saved) {
        const linked = after.filter((c) => c.dbId);
        let synced = 0;
        for (const candidate of linked) if (await syncCandidate(job, candidate)) synced++;
        if (linked.length) dbSync = ` Candidate database scores updated for ${synced}/${linked.length} linked records.`;
      }
      const msg = `University score applied to ${after.length} candidate${after.length === 1 ? '' : 's'}; ${changed} overall rank score${changed === 1 ? '' : 's'} changed.${dbSync}`;
      setDone(saved ? msg : `${msg} The post setting applies on this device only because the server did not save it.`);
      if (saved) pushToast(msg);
      onApplied();
    } catch (e: any) {
      pushToast(`University criterion could not be saved: ${e?.message || e}`, 'err');
    } finally {
      setBusy(false);
    }
  };
  const baseInput = 'rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm';
  const suggested = tier === 'international' ? INTERNATIONAL_UNIVERSITIES : TOP_PAKISTANI_UNIVERSITIES;
  const tiers = [
    { label: 'International · 100%', names: international, remove: (name: string) => setInternational((all) => all.filter((x) => x !== name)) },
    { label: 'Top national · 80%', names: national, remove: (name: string) => setNational((all) => all.filter((x) => x !== name)) },
  ];
  return <section className="glass-card rounded-xl p-4 sm:p-5 space-y-4 border border-brand-500/30" aria-label="University scoring criterion">
    <div className="flex flex-wrap items-start gap-2">
      <div className="mr-auto"><h2 className="font-bold flex items-center gap-2"><GraduationCap className="w-4 h-4 text-brand-300" />University criterion · {job.title}</h2>
        <p className="text-xs text-slate-400 mt-0.5">A modest preference bonus, defaulting to 10 points and capped at 15. International scores 100%, top national 80%, other recognized Pakistani 60%, and unlisted or undetected 50% (no bonus or penalty). The regular job criteria remain the main score.</p>
      </div>
      {onClose && <button type="button" onClick={onClose} title="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"><X className="w-4 h-4" /></button>}
    </div>
    <div className="grid md:grid-cols-[minmax(280px,1fr)_180px] gap-4">
      <div className="space-y-2">
        <label className="block text-xs font-semibold text-slate-300">Classify institution</label>
        <div className="flex gap-2">
          <select value={tier} onChange={(e) => { setTier(e.target.value as 'international' | 'national'); setChoice(''); }} className={baseInput}>
            <option value="international">International · 100%</option>
            <option value="national">Top national · 80%</option>
          </select>
          <select value={choice} onChange={(e) => setChoice(e.target.value)} className={baseInput + ' min-w-0 flex-1'}>
            <option value="">Choose a suggested university…</option>
            {suggested.filter((u) => ![...international, ...national].some((chosen) => chosen.toLowerCase() === u.toLowerCase())).map((u) => <option key={u} value={u}>{u}</option>)}
            <option value="Other / enter a university">Other / enter a university</option>
          </select>
          <button type="button" onClick={add} disabled={!choice || choice === 'Other / enter a university' && !custom.trim()} className="px-3 py-2 rounded-lg bg-slate-800 border border-slate-700 text-sm disabled:opacity-40">Add</button>
        </div>
        {choice === 'Other / enter a university' && <input value={custom} onChange={(e) => setCustom(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} className={baseInput + ' w-full'} placeholder="Type another university" />}
        <div className="space-y-2">
          {tiers.map(({ label, names, remove }) => (
            <div key={label} className="space-y-1">
              <div className="text-[11px] font-semibold text-slate-400">{label}</div>
              <div className="flex flex-wrap gap-1.5 min-h-6">
                {names.map((name) => <span key={name} className="inline-flex items-center gap-1 rounded-full bg-brand-600/20 border border-brand-500/30 px-2.5 py-1 text-xs text-brand-100">{name}<button type="button" onClick={() => { remove(name); setDone(''); }} title={`Remove ${name}`} className="text-slate-300 hover:text-white">×</button></span>)}
                {!names.length && <span className="text-xs text-slate-500">No universities in this tier.</span>}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div>
        <label className="block text-xs font-semibold text-slate-300">Maximum bonus</label>
        <div className="flex items-center gap-2 mt-2"><input type="number" min={0} max={MAX_UNIVERSITY_WEIGHT} step={1} value={weight} onChange={(e) => { setWeight(e.target.value); setDone(''); }} className={baseInput + ' w-24 text-sky-300 font-semibold'} /><span className="text-sm text-slate-400">points</span></div>
        <p className="mt-2 text-xs text-slate-400">Points added to the merit score: up to {numericWeight}, capped at {MAX_UNIVERSITY_WEIGHT}. An unlisted or undetected university receives no bonus.</p>
      </div>
    </div>
    <div className="flex flex-wrap gap-2 text-xs"><span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold">{matches} candidates in a preferred tier</span><span className="px-3 py-1 rounded-full bg-slate-700/60 text-slate-300">{job.candidates.length} candidates</span></div>
    {Number(weight) > MAX_UNIVERSITY_WEIGHT && <p className="text-xs text-amber-300">Bonus is capped at {MAX_UNIVERSITY_WEIGHT} points.</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={() => apply(draft)} className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Applying…' : job.candidates.length ? `Apply to all ${job.candidates.length} candidates` : 'Save for this post'}</button>
      {dirty && <button type="button" disabled={busy} onClick={() => { setInternational(current.international || []); setNational(current.national || current.universities || []); setWeight(String(current.weight)); setDone(''); }} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Undo changes</button>}
      {job.universityCriteria && <button type="button" disabled={busy} onClick={() => apply(null)} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Reset to default tiers</button>}
      {done && <p role="status" className="text-sm text-emerald-300">✓ {done}</p>}
    </div>
  </section>;
};
