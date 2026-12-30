import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApplicationEngageModal } from '../components/ApplicationEngageModal';
import { CandidateModal } from '../components/CandidateModal';
import { ringColor, stageStyle } from '../components/CandidateCard';
import { CvPreviewModal } from '../components/CvPreviewModal';
import { EducationCheckModal } from '../components/EducationCheckModal';
import { useApplications } from '../components/AppsProvider';
import { exportShortlisted } from '../lib/ads';
import type { AppRow } from '../lib/appsync';
import { useAuth } from '../lib/auth';
import { fmtDateTime } from '../lib/engage';
import { http, pushApplicationStatus } from '../lib/http';
import { pushToast, setActiveJob, setStage, useStore } from '../lib/store';
import { STAGES, type Stage } from '../lib/types';

const when = (s: string) => new Date(s.replace(' ', 'T') + 'Z');
const ago = (s: string) => {
  const m = Math.max(0, Math.round((Date.now() - when(s).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};
// failed the post's degree subjects: hidden from the lists and counts unless the "Not eligible" filter is chosen
const isOut = (r: AppRow) => r.eligibility === 'not_eligible';

type Suggestions = { jd: string[]; applicants: { subject: string; count: number }[]; common: string[] };
type DegreeResult = { subjects: string[]; total: number; eligible: number; marked_eligible_by_hand: number; not_eligible: { id: number; full_name: string; email: string; status: string; note: string }[]; suggestions: Suggestions; has_jd: boolean };
type Option = { subject: string; group: string; count?: number };
const GROUPS = { jd: 'From the job description', applicants: 'In applicants’ degrees', common: 'Common subjects' };

/** Set the post's accepted degree subjects, preview which applicants' degrees are not among them, then mark those not
 * eligible. HR and the wing's Executive Director can both use it. */
const DegreeCheckModal: React.FC<{ postId: string; title: string; marked: number; onClose: () => void; onDone: () => void }> = ({ postId, title, marked, onClose, onDone }) => {
  const [data, setData] = useState<DegreeResult | null>(null);
  const [typed, setTyped] = useState<string[]>([]); // the subjects chosen in the box (saved with "Save & preview")
  const [draft, setDraft] = useState('');
  const [listOpen, setListOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [sugg, setSugg] = useState<Suggestions>({ jd: [], applicants: [], common: [] });
  const [jdOpen, setJdOpen] = useState(false);
  const [jdText, setJdText] = useState('');
  const [busy, setBusy] = useState(false);
  const run = (apply: boolean, jd = '') => http<DegreeResult>(`/api/portal/posts/${postId}/degree-check`, { method: 'POST', body: { apply, jd } });
  const show = (r: DegreeResult) => { setData(r); setTyped(r.subjects); setSugg((old) => ({ ...r.suggestions, jd: r.suggestions.jd.length ? r.suggestions.jd : old.jd })); };
  useEffect(() => { run(false).then(show).catch((e) => { pushToast(e.message, 'err'); onClose(); }); }, [postId]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!data && typed.join('|').toLowerCase() !== data.subjects.join('|').toLowerCase();
  const has = (x: string) => typed.some((t) => t.toLowerCase() === x.toLowerCase());
  const add = (x: string) => { const v = x.trim().replace(/\s+/g, ' '); if (v && !has(v)) setTyped((t) => [...t, v]); setDraft(''); setHi(0); };
  const known = useMemo(() => new Set([...sugg.jd, ...sugg.common, ...sugg.applicants.map((a) => a.subject)].map((x) => x.toLowerCase())), [sugg]);
  // the pick-list: job description first, then what applicants studied (with how many), then the standard list
  const options = useMemo(() => {
    const seen = new Set(typed.map((t) => t.toLowerCase()));
    const all: Option[] = [
      ...sugg.jd.map((x) => ({ subject: x, group: GROUPS.jd })),
      ...sugg.applicants.map((a) => ({ subject: a.subject, group: GROUPS.applicants, count: a.count })),
      ...sugg.common.map((x) => ({ subject: x, group: GROUPS.common })),
    ].filter((o) => !seen.has(o.subject.toLowerCase()) && (seen.add(o.subject.toLowerCase()), true));
    const q = draft.trim().toLowerCase();
    const hits = q ? all.filter((o) => o.subject.toLowerCase().includes(q)) : all;
    // a matching suggestion comes first so Enter picks it (typos avoided); typing your own subject stays possible
    return q && !hits.some((o) => o.subject.toLowerCase() === q) && !has(q) ? [...hits, { subject: draft.trim(), group: 'Add your own' }] : hits;
  }, [sugg, typed, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setListOpen(true); setHi((i) => Math.min(i + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (listOpen && options[hi] && (draft.trim() || e.key === 'Enter')) add(options[hi].subject);
      else if (draft.trim()) add(draft);
      else if (e.key === 'Enter' && dirty && !busy) save();
    } else if (e.key === 'Backspace' && !draft && typed.length) setTyped((t) => t.slice(0, -1));
    else if (e.key === 'Escape' && listOpen) { e.stopPropagation(); setListOpen(false); }
  };
  const readJd = async () => {
    try { const r = await run(false, jdText); setSugg(r.suggestions); pushToast(r.suggestions.jd.length ? `${r.suggestions.jd.length} subject(s) found in the job description` : 'No degree subjects found in that text', r.suggestions.jd.length ? 'ok' : 'warn'); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const save = async () => {
    setBusy(true);
    try {
      await http(`/api/posts/${postId}/degree-subjects`, { method: 'PUT', body: { subjects: typed } });
      show(await run(false));
      pushToast(typed.length ? 'Accepted subjects saved' : 'Accepted subjects cleared — any subject is accepted');
    } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
  };
  const confirm = async () => {
    setBusy(true);
    try { const r = await run(true); pushToast(`${r.not_eligible.length} application(s) marked not eligible`); onDone(); } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
  };
  const n = data?.not_eligible.length ?? 0;
  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="glass-panel rounded-2xl w-full max-w-3xl my-6 p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div><h2 className="font-bold text-lg">Check degrees</h2><p className="text-xs text-slate-400">{title}</p></div>
          <button onClick={onClose} className="w-8 h-8 rounded-full border border-slate-700 text-slate-300 hover:text-white">✕</button>
        </div>
        {!data ? <p className="text-sm text-slate-400">Checking every application…</p> : (
          <>
            <div className="text-xs">
              <div className="font-semibold">Accepted degree subjects <span className="font-normal text-slate-400">(pick from the list or type your own — none accepts any subject)</span></div>
              <div className="flex gap-2 mt-1 items-start">
                <div className="relative flex-1">
                  <div className="flex flex-wrap gap-1.5 items-center rounded-lg bg-slate-900/80 border border-slate-700 px-2 py-1.5 min-h-[40px]">
                    {typed.map((t) => (
                      <span key={t} title={known.has(t.toLowerCase()) ? undefined : 'Not a known subject — check the spelling'}
                        className={`inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs ${known.has(t.toLowerCase()) ? 'bg-brand-600/25 text-brand-100' : 'bg-amber-500/15 text-amber-200 border border-amber-500/40'}`}>
                        {!known.has(t.toLowerCase()) && '⚠ '}{t}
                        <button onClick={() => setTyped((x) => x.filter((y) => y !== t))} title="Remove" className="w-4 h-4 rounded-full grid place-items-center hover:bg-white/10">×</button>
                      </span>
                    ))}
                    <input value={draft} onChange={(e) => { setDraft(e.target.value); setListOpen(true); setHi(0); }} onFocus={() => setListOpen(true)} onBlur={() => setTimeout(() => setListOpen(false), 120)} onKeyDown={keyDown}
                      placeholder={typed.length ? 'Add another subject…' : 'Click to choose, or type a subject…'} className="flex-1 min-w-[180px] bg-transparent outline-none text-sm py-0.5" />
                  </div>
                  {listOpen && options.length > 0 && (
                    <div className="absolute z-10 left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-700 bg-slate-900 shadow-xl text-sm">
                      {options.map((o, i) => (
                        <React.Fragment key={o.group + o.subject}>
                          {(i === 0 || options[i - 1].group !== o.group) && <div className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wider text-slate-500 font-semibold">{o.group}</div>}
                          <button onMouseDown={(e) => { e.preventDefault(); add(o.subject); }} onMouseEnter={() => setHi(i)}
                            className={`w-full text-left px-3 py-1.5 flex justify-between gap-3 ${i === hi ? 'bg-brand-600/25 text-white' : 'text-slate-200'}`}>
                            <span>{o.group === 'Add your own' ? <>Add “<b>{o.subject}</b>”</> : o.subject}</span>
                            {o.count !== undefined && <span className="text-[11px] text-slate-400">{o.count} applicant{o.count === 1 ? '' : 's'}</span>}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>
                <button disabled={!dirty || busy} onClick={save} className="px-4 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700 disabled:opacity-40 whitespace-nowrap">Save &amp; preview</button>
              </div>
              {sugg.jd.some((x) => !has(x)) && (
                <div className="flex flex-wrap items-center gap-1.5 mt-2">
                  <span className="text-slate-400">From the job description:</span>
                  {sugg.jd.filter((x) => !has(x)).map((x) => <button key={x} onClick={() => add(x)} className="px-2 py-0.5 rounded-full border border-brand-500/40 text-brand-200 hover:bg-brand-600/20">+ {x}</button>)}
                  <button onClick={() => sugg.jd.forEach(add)} className="text-brand-300 underline ml-1">Add all</button>
                </div>
              )}
              <div className="mt-1.5 text-[11px] text-slate-500">
                Also used for new applicants: anyone without a degree in one of these subjects cannot apply to this post. ·{' '}
                <button onClick={() => setJdOpen((v) => !v)} className="text-brand-300 underline">{jdOpen ? 'Hide the job description box' : data.has_jd ? 'Paste another job description' : 'Paste the job description'}</button>{!jdOpen && ' to get its subjects suggested.'}
              </div>
              {jdOpen && (
                <div className="mt-2 space-y-2">
                  <textarea value={jdText} onChange={(e) => setJdText(e.target.value)} rows={4} placeholder="Paste the post’s job description or its qualification section, e.g. “BS/BE in Computer Science, Software Engineering, IT or a related field…”"
                    className="w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm" />
                  <button disabled={!jdText.trim()} onClick={readJd} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-40">Find subjects</button>
                </div>
              )}
            </div>
            {dirty ? <p className="text-sm text-amber-300">Save the subjects to see who matches.</p> : !data.subjects.length ? (
              <p className="text-sm text-slate-300">No subjects yet, so every applicant is accepted. Choose the accepted subjects above and press <b>Save &amp; preview</b>.</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold">{data.eligible} match</span>
                  <span className="px-3 py-1 rounded-full bg-rose-500/15 text-rose-300 font-semibold">{n} don’t match</span>
                  {data.marked_eligible_by_hand > 0 && <span className="px-3 py-1 rounded-full bg-slate-700/60 text-slate-300">{data.marked_eligible_by_hand} kept eligible by hand</span>}
                </div>
                {n > 0 && (
                  <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-800">
                    <table className="w-full text-xs">
                      <thead className="text-slate-400 text-left sticky top-0 bg-slate-900"><tr><th className="px-3 py-2">Applicant</th><th className="px-3 py-2">Degrees in the application</th><th className="px-3 py-2">Status</th></tr></thead>
                      <tbody>{data.not_eligible.map((r) => (
                        <tr key={r.id} className="border-t border-slate-800"><td className="px-3 py-2"><div className="font-semibold">{r.full_name}</div><div className="text-slate-500">{r.email}</div></td><td className="px-3 py-2 text-slate-300">{r.note.replace(/^Degrees: /, '')}</td><td className="px-3 py-2">{r.status}</td></tr>
                      ))}</tbody>
                    </table>
                  </div>
                )}
                <p className="text-[11px] text-slate-400">Applicants who don’t match are hidden from Applications and Candidates. Their status does not change and no message is sent; you can mark anyone eligible again. If the list shows a degree you accept written differently (for example “Computing”), add it to the subjects and save again first.</p>
              </>
            )}
          </>
        )}
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Cancel</button>
          {data && !dirty && data.subjects.length > 0 && <button disabled={busy} onClick={confirm} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : n ? `Mark ${n} as not eligible` : 'Apply'}</button>}
          {data && !dirty && !data.subjects.length && marked > 0 && <button disabled={busy} onClick={confirm} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">Mark everyone eligible again</button>}
        </div>
      </div>
    </div>
  );
};

export const ApplicationsPage: React.FC = () => {
  const store = useStore();
  const { user } = useAuth();
  const { rows, loaded, offline, refresh } = useApplications();
  const [checking, setChecking] = useState(false);
  const [checkingUniversity, setCheckingUniversity] = useState(false);
  const [params, setParams] = useSearchParams();
  const post = params.get('post'); // job_id of the post being viewed; without it the page lists the posts
  const [q, setQ] = useState('');
  const [statusF, setStatusF] = useState('all');
  const [open, setOpen] = useState<{ jobId: string; candId: string } | null>(null);
  const [cvOpen, setCvOpen] = useState<{ jobId: string; candId: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [engage, setEngage] = useState<{ row: AppRow; tab: 'documents' | 'interview' | 'messages' } | null>(null);
  const cvCandidate = cvOpen && store.jobs.find((j) => j.id === cvOpen.jobId)?.candidates.find((c) => c.id === cvOpen.candId);

  // applicant-portal application id -> the local candidate created from it
  const local = useMemo(() => {
    const m = new Map<number, { jobId: string; candId: string; score: number; grade: string }>();
    store.jobs.forEach((j) => j.candidates.forEach((c) => { if (c.appId) m.set(c.appId, { jobId: j.id, candId: c.id, score: c.result.total, grade: c.result.grade }); }));
    return m;
  }, [store.jobs]);

  // applications passing the search and status filters, newest first
  const matching = useMemo(() => {
    const term = q.trim().toLowerCase();
    return [...rows]
      .filter((r) => (statusF === 'not_eligible' ? isOut(r) : !isOut(r) && (statusF === 'all' || r.status === statusF)) && (!term || `${r.full_name} ${r.email} ${r.job_title} ${r.ad_title} ${r.cnic || ''}`.toLowerCase().includes(term)))
      .sort((a, b) => when(b.created_at).getTime() - when(a.created_at).getTime());
  }, [rows, q, statusF]);

  // one entry per post, the post with the latest application first
  const posts = useMemo(() => {
    const m = new Map<string, AppRow[]>();
    matching.forEach((r) => { const apps = m.get(r.job_id); if (apps) apps.push(r); else m.set(r.job_id, [r]); });
    return [...m.entries()].map(([id, apps]) => {
      const scores = apps.flatMap((r) => { const l = local.get(r.id); return l ? [l.score] : []; });
      return {
        id, apps, job: apps[0].job_title, ad: apps[0].ad_title,
        fresh: apps.filter((r) => r.status === 'new').length,
        pending: apps.reduce((n, r) => n + (r.doc_pending || 0), 0),
        top: scores.length ? Math.max(...scores) : null,
        avg: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      };
    });
  }, [matching, local]);
  const outByPost = useMemo(() => {
    const m = new Map<string, number>();
    rows.forEach((r) => { if (isOut(r)) m.set(r.job_id, (m.get(r.job_id) || 0) + 1); });
    return m;
  }, [rows]);
  const setEligible = async (r: AppRow, eligible: boolean) => {
    try { await http(`/api/portal/applications/${r.id}/eligibility`, { method: 'PUT', body: { eligible } }); pushToast(eligible ? `${r.full_name} marked eligible` : `${r.full_name} marked not eligible`); refresh(); } catch (e: any) { pushToast(e.message, 'err'); }
  };

  const postRows = post ? rows.filter((r) => r.job_id === post) : [];
  const list = post ? matching.filter((r) => r.job_id === post) : [];
  const hasLocalJob = !!post && store.jobs.some((j) => j.id === post);
  const openPost = (id: string | null) => setParams(id ? { post: id } : {});

  const changeStatus = async (appId: number, status: Stage) => {
    const l = local.get(appId);
    if (l) setStage(l.jobId, l.candId, status); // also pushes the status to the portal
    else await pushApplicationStatus(appId, status);
    setTimeout(refresh, 600);
  };

  const sf = 'rounded-lg bg-slate-900/80 border border-slate-700 px-2.5 py-2 text-xs';
  const newCount = rows.filter((r) => r.status === 'new' && !isOut(r)).length;
  const outCount = rows.filter(isOut).length;
  const filtered = !!q.trim() || statusF !== 'all';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        {post ? (
          <div>
            <button onClick={() => openPost(null)} className="text-xs text-brand-300 hover:underline">← All posts</button>
            <h1 className="text-2xl font-extrabold">{postRows[0]?.job_title || 'Post'}</h1>
            <p className="text-sm text-slate-400">{postRows[0] && <span className="text-brand-300/80">{postRows[0].ad_title} · </span>}{postRows.length - (outByPost.get(post) || 0)} application(s){outByPost.get(post) ? <> · <button onClick={() => setStatusF('not_eligible')} className="text-rose-300 hover:underline">{outByPost.get(post)} not eligible</button></> : null}{hasLocalJob && <> · <Link to="/candidates" onClick={() => setActiveJob(post)} className="text-brand-300 hover:underline">All candidates (ranking) →</Link></>}</p>
          </div>
        ) : (
          <div>
            <h1 className="text-2xl font-extrabold">Applications</h1>
            <p className="text-sm text-slate-400">{rows.length - outCount} received for {new Set(rows.map((r) => r.job_id)).size} post(s){newCount > 0 && <> · <span className="text-amber-300 font-semibold">{newCount} new</span></>}{outCount > 0 && <> · <button onClick={() => setStatusF('not_eligible')} className="text-rose-300 hover:underline">{outCount} not eligible (degree)</button></>}. Select a post to see its applications. Updates automatically every 30 seconds.</p>
          </div>
        )}
        <div className="flex gap-2">
          {post && <>
            <button onClick={() => setChecking(true)} title="Hide applicants whose degree is not in the post's accepted subjects" className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">🎓 Check degrees</button>
            <button onClick={() => setCheckingUniversity(true)} title="Find applicants who list a selected Pakistani university" className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">🏛 Check university</button>
          </>}
          <button onClick={() => exportShortlisted(post ? { post_id: Number(post) } : {}).catch((e) => pushToast(e.message, 'err'))} title={post ? 'Shortlisted candidates of this post' : 'Shortlisted candidates of every post'} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">⬇ Shortlisted (Excel)</button>
          <button disabled={busy} onClick={async () => { setBusy(true); const n = await refresh(); setBusy(false); pushToast(n ? `Imported ${n} new candidate(s)` : 'Up to date'); }} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700 disabled:opacity-50">{busy ? 'Refreshing…' : '↻ Refresh now'}</button>
        </div>
      </div>

      {offline && <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-200 text-sm px-4 py-3">Can’t reach the server right now — showing the last data received.</div>}

      <div className="glass-card rounded-xl p-3 flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={post ? '🔍 Search applicant, email or CNIC…' : '🔍 Search post, applicant, email or CNIC…'} className={sf + ' flex-1 min-w-[200px]'} />
        <select className={sf} value={statusF} onChange={(e) => setStatusF(e.target.value)}><option value="all">All statuses</option>{STAGES.map((s) => <option key={s} value={s}>{s}</option>)}<option value="not_eligible">Not eligible (degree)</option></select>
      </div>

      {!loaded ? (
        <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Loading applications…</div>
      ) : !post ? (
        !posts.length ? (
          <div className="glass-card rounded-2xl p-10 text-center text-slate-400">
            {rows.length ? 'No applications match these filters.' : <>No applications yet. Create a job advertisement in <Link to="/advertisements" className="text-brand-300 underline">Advertisements</Link> so candidates can apply.</>}
          </div>
        ) : (
          <div className="glass-card rounded-2xl overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-xs text-slate-400 text-left"><tr>{['Post', filtered ? 'Matching' : 'Applications', 'Not eligible', 'New', 'Documents', 'Top / avg score', 'Latest', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody>
                {posts.map((p) => (
                  <tr key={p.id} onClick={() => openPost(p.id)} className="border-t border-slate-800 hover:bg-slate-800/40 cursor-pointer">
                    <td className="px-4 py-3 max-w-[340px]"><div className="font-semibold">{p.job}</div><div className="text-xs text-brand-300/80 truncate">{p.ad}</div></td>
                    <td className="px-4 font-bold">{p.apps.length}</td>
                    <td className="px-4 text-xs">{outByPost.get(p.id) ? <span className="text-rose-300">{outByPost.get(p.id)}</span> : <span className="text-slate-500">—</span>}</td>
                    <td className="px-4">{p.fresh ? <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">{p.fresh} new</span> : <span className="text-xs text-slate-500">—</span>}</td>
                    <td className="px-4 text-xs whitespace-nowrap">{p.pending ? <span className="text-amber-300">📎 {p.pending} to check</span> : <span className="text-slate-500">—</span>}</td>
                    <td className="px-4 whitespace-nowrap">{p.top !== null ? <><b style={{ color: ringColor(p.top) }}>{p.top}</b><span className="text-xs text-slate-400"> / {p.avg}</span></> : <span className="text-xs text-slate-500">Scoring…</span>}</td>
                    <td className="px-4 text-xs text-slate-400 whitespace-nowrap">{ago(p.apps[0].created_at)}</td>
                    <td className="px-4 text-right"><button onClick={(e) => { e.stopPropagation(); openPost(p.id); }} className="text-xs text-brand-300 hover:underline whitespace-nowrap">View applications →</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : !list.length ? (
        <div className="glass-card rounded-2xl p-10 text-center text-slate-400">
          {postRows.length ? 'No applications for this post match these filters.' : <>This post has no applications. <button onClick={() => openPost(null)} className="text-brand-300 underline">Back to all posts</button></>}
        </div>
      ) : (
        <div className="glass-card rounded-2xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-slate-400 text-left"><tr>{['Applicant', 'Applied', 'Score', 'Status', 'Documents', 'Interview', ''].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>
              {list.map((r) => {
                const l = local.get(r.id);
                const isNew = r.status === 'new';
                return (
                  <tr key={r.id} className="border-t border-slate-800 hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <div className="font-semibold flex items-center gap-2">{r.full_name}{isNew && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold">NEW</span>}</div>
                      <div className="text-xs text-slate-400">{r.email}</div>
                      {isOut(r) && <div className="text-[11px] text-rose-300 mt-0.5 max-w-[320px]">Not eligible · {(r.eligibility_note || '').replace(/^Degrees: /, '') || 'degree not accepted'} <button onClick={() => setEligible(r, true)} className="ml-1 underline text-brand-300">Mark eligible</button></div>}
                    </td>
                    <td className="px-4 text-xs text-slate-400 whitespace-nowrap">{ago(r.created_at)}</td>
                    <td className="px-4">
                      {l ? <div className="flex items-center gap-2"><b style={{ color: ringColor(l.score) }}>{l.score}</b><span className="text-[11px] text-slate-400">{l.grade}</span></div> : <span className="text-xs text-slate-500">Scoring…</span>}
                    </td>
                    <td className="px-4">
                      <select value={r.status} onChange={(e) => changeStatus(r.id, e.target.value as Stage)} className={`text-xs rounded-lg px-2 py-1 border border-slate-700 ${stageStyle[r.status as Stage] || ''}`}>
                        {STAGES.map((s) => <option key={s} value={s} className="bg-slate-900 text-white">{s}</option>)}
                      </select>
                    </td>
                    <td className="px-4">
                      <button onClick={() => setEngage({ row: r, tab: 'documents' })} className="text-xs hover:underline whitespace-nowrap">
                        {r.doc_count ? <>📎 {r.doc_count}{r.doc_pending ? <span className="ml-1 text-amber-300">({r.doc_pending} to check)</span> : <span className="ml-1 text-emerald-300">✓</span>}</> : <span className="text-slate-500">none</span>}
                      </button>
                    </td>
                    <td className="px-4 text-xs whitespace-nowrap">
                      <button onClick={() => setEngage({ row: r, tab: 'interview' })} className="hover:underline">
                        {r.interview_at ? <span className="text-sky-300">🗓 {fmtDateTime(r.interview_at)}</span> : r.status === 'interview' ? <span className="text-amber-300">awaiting booking</span> : <span className="text-slate-500">—</span>}
                      </button>
                    </td>
                    <td className="px-4">
                      {l ? (
                        <div className="flex gap-3 text-xs">
                          <button onClick={() => setOpen({ jobId: l.jobId, candId: l.candId })} className="text-brand-300 hover:underline whitespace-nowrap">View CV &amp; score</button>
                          <button onClick={() => setCvOpen({ jobId: l.jobId, candId: l.candId })} className="text-brand-300 hover:underline whitespace-nowrap">CV (PDF)</button>
                          <button onClick={() => setEngage({ row: r, tab: 'messages' })} className="text-brand-300 hover:underline">Messages</button>
                        </div>
                      ) : <button onClick={() => setEngage({ row: r, tab: 'messages' })} className="text-xs text-brand-300 hover:underline">Messages</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {checking && post && <DegreeCheckModal postId={post} title={postRows[0]?.job_title || 'Post'} marked={outByPost.get(post) || 0} onClose={() => setChecking(false)} onDone={() => { setChecking(false); refresh(); }} />}
      {checkingUniversity && post && <EducationCheckModal postId={post} title={postRows[0]?.job_title || 'Post'} onClose={() => setCheckingUniversity(false)} />}
      {open && <CandidateModal jobId={open.jobId} candId={open.candId} onClose={() => setOpen(null)} />}
      {engage && <ApplicationEngageModal row={engage.row} initialTab={engage.tab} onClose={() => setEngage(null)} onChanged={refresh} />}
      {cvCandidate && <CvPreviewModal cands={[cvCandidate]} onClose={() => setCvOpen(null)} />}
    </div>
  );
};
