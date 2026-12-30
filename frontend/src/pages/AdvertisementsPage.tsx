import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDays, ChevronDown, ChevronRight, Download, FileUp, Megaphone, Pencil, Plus, Power, Trash2, Users, X } from 'lucide-react';
import { useApplications } from '../components/AppsProvider';
import {
  Ads, DEFAULT_REQUIRED_DOCS, DOC_LABELS, emptyCriteria, exportShortlisted, fmtIsoDay, STATUS_LABEL, STATUS_STYLE, todayIso,
  type AdInput, type Advertisement, type Post, type PostInput, type PostStats,
} from '../lib/ads';
import { extractPdfLayout, extractText } from '../lib/extract';
import { TermInput } from '../components/TermInput';
import { termSuggestions } from '../lib/jdKeywords';
import { TEMPLATES } from '../lib/jobData';
import { detectJobs, detectJobsInLayout, type DetectedJob } from '../lib/jobpdf';
import { PART_KEYS, PART_LABELS, postWeights, scoresExperience } from '../lib/scorer';
import { useAuth } from '../lib/auth';
import { pushToast, setActiveJob } from '../lib/store';
import { EDU_LABEL, type EduReq } from '../lib/types';
import { useWings, type Wing } from '../lib/wings';

const field = 'w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm focus:outline-none focus:border-brand-500';
const splitList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const daysUntil = (iso: string) => Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(`${todayIso()}T00:00:00`).getTime()) / 86400000);

const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }> = ({ title, onClose, children, wide }) => (
  <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className={`glass-panel rounded-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-xl'} my-6`}>
      <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
        <h2 className="font-bold text-lg">{title}</h2>
        <button onClick={onClose} className="w-8 h-8 rounded-full border border-slate-700 grid place-items-center text-slate-300 hover:text-white"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5">{children}</div>
    </div>
  </div>
);

// ------------------------------------------------------------------ advertisement form
const AdModal: React.FC<{ ad?: Advertisement; onClose: () => void; onSaved: () => void }> = ({ ad, onClose, onSaved }) => {
  const [f, setF] = useState<AdInput>(() => ad
    ? { title: ad.title, reference_no: ad.reference_no, announcement_date: ad.announcement_date, closing_date: ad.closing_date, description: ad.description, status: ad.status }
    : { title: '', reference_no: '', announcement_date: todayIso(), closing_date: '', description: '', status: 'draft' });
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<AdInput>) => setF((x) => ({ ...x, ...p }));
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title.trim() || !f.announcement_date || !f.closing_date) return pushToast('Title, announcement date and closing date are required', 'warn');
    if (f.closing_date < f.announcement_date) return pushToast('The closing date must be on or after the announcement date', 'warn');
    setBusy(true);
    try {
      if (ad) await Ads.update(ad.id, f); else await Ads.create(f);
      pushToast(ad ? 'Advertisement updated' : 'Advertisement created — now add its posts');
      onSaved();
    } catch (err: any) { pushToast(err.message, 'err'); }
    setBusy(false);
  };
  return (
    <Modal title={ad ? 'Edit advertisement' : 'New job advertisement'} onClose={onClose}>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <label className="sm:col-span-2 text-xs font-semibold">Title *
          <input className={field + ' mt-1'} value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. NDMA Advertisement No. 3/2026" />
        </label>
        <label className="text-xs font-semibold">Reference no.
          <input className={field + ' mt-1'} value={f.reference_no} onChange={(e) => set({ reference_no: e.target.value })} placeholder="optional" />
        </label>
        <label className="text-xs font-semibold">Status
          <select className={field + ' mt-1'} value={f.status} onChange={(e) => set({ status: e.target.value as AdInput['status'] })}>
            <option value="draft">Draft — hidden from candidates</option>
            <option value="active">Active — open between the dates</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label className="text-xs font-semibold">Announcement date *
          <input type="date" className={field + ' mt-1'} value={f.announcement_date} onChange={(e) => set({ announcement_date: e.target.value })} />
        </label>
        <label className="text-xs font-semibold">Closing date * <span className="font-normal text-slate-400">(last day to apply)</span>
          <input type="date" className={field + ' mt-1'} value={f.closing_date} min={f.announcement_date} onChange={(e) => set({ closing_date: e.target.value })} />
        </label>
        <label className="sm:col-span-2 text-xs font-semibold">Description / instructions to applicants
          <textarea rows={5} className={field + ' mt-1'} value={f.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <p className="sm:col-span-2 text-[11px] text-slate-400">Candidates see an active advertisement from its announcement date to its closing date; it closes automatically afterwards. Extending the closing date reopens it.</p>
        <div className="sm:col-span-2 flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Cancel</button>
          <button disabled={busy} className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : ad ? 'Save' : 'Create'}</button>
        </div>
      </form>
    </Modal>
  );
};

// ------------------------------------------------------------------ post form
type PostForm = { post_name: string; package_equivalent: string; vacancies: string; is_active: boolean; minExperience: string; education: EduReq; required: string; nice: string; keywords: string; subjects: string; description: string; docs: string[]; wing: string };

const toForm = (p?: Post): PostForm => {
  const c = p?.criteria || emptyCriteria();
  return {
    post_name: p?.post_name || '', package_equivalent: p?.package_equivalent || '', vacancies: String(p?.number_of_vacancies ?? 1), is_active: p?.is_active ?? true,
    minExperience: String(c.minExperience ?? 0), education: c.education || 'none', required: c.required.join(', '), nice: c.nice.join(', '),
    keywords: c.keywords.join(', '), subjects: (c.degreeSubjects || []).join(', '), description: c.description, docs: p?.required_documents ?? [...DEFAULT_REQUIRED_DOCS], wing: p?.wing_id ? String(p.wing_id) : '',
  };
};
const fromForm = (f: PostForm): PostInput => ({
  post_name: f.post_name.trim(), package_equivalent: f.package_equivalent.trim(), number_of_vacancies: Math.max(1, parseInt(f.vacancies, 10) || 1), is_active: f.is_active,
  criteria: { minExperience: Math.max(0, Number(f.minExperience) || 0), education: f.education, required: splitList(f.required), nice: splitList(f.nice), keywords: splitList(f.keywords), degreeSubjects: splitList(f.subjects), description: f.description },
  required_documents: f.docs,
  wing_id: f.wing ? Number(f.wing) : null,
});

const PostModal: React.FC<{ ad: Advertisement; post?: Post; wings: Wing[]; onClose: () => void; onSaved: () => void }> = ({ ad, post, wings, onClose, onSaved }) => {
  const [f, setF] = useState<PostForm>(() => toForm(post));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<PostForm>) => setF((x) => ({ ...x, ...p }));
  const weights = postWeights({ title: f.post_name, weights: post?.criteria.weights });
  const termGroups = useMemo(() => termSuggestions(f.post_name, f.description), [f.post_name, f.description]);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = fromForm(f);
    if (body.post_name.length < 2) return pushToast('Post name is required', 'warn');
    if (!body.criteria.required.length) return pushToast('Add at least one required skill so applications can be screened', 'warn');
    setBusy(true);
    try {
      if (post) await Ads.updatePost(post.id, body); else await Ads.addPost(ad.id, body);
      pushToast(post ? 'Post updated — its candidates are re-scored' : 'Post added');
      onSaved();
    } catch (err: any) { pushToast(err.message, 'err'); }
    setBusy(false);
  };
  return (
    <Modal title={post ? 'Edit post' : `Add a post to “${ad.title}”`} onClose={onClose} wide>
      <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        {!post && (
          <label className="sm:col-span-2 text-xs font-semibold">Start from a template <span className="font-normal text-slate-400">(optional — only fills the form)</span>
            <select className={field + ' mt-1'} value="" onChange={(e) => { const t = TEMPLATES[Number(e.target.value)]; if (t) set({ post_name: f.post_name || t.title, minExperience: String(t.minExperience), education: t.education, required: t.required.join(', '), nice: t.nice.join(', '), keywords: t.keywords.join(', '), description: t.description }); }}>
              <option value="">— choose —</option>
              {TEMPLATES.map((t, i) => <option key={t.title} value={i}>{t.title}</option>)}
            </select>
          </label>
        )}
        <label className="sm:col-span-2 text-xs font-semibold">Post name *
          <input className={field + ' mt-1'} value={f.post_name} onChange={(e) => set({ post_name: e.target.value })} />
        </label>
        <p className="sm:col-span-2 -mt-2 text-[11px] text-slate-400">
          Scoring weightage{post?.criteria.weights ? ' (custom, set on the Candidates page → Criteria)' : ''}: {PART_KEYS.map((k) => `${PART_LABELS[k]} ${weights[k]}%`).join(' · ')}
          {!scoresExperience(f.post_name) && <span className="text-amber-300"> — Assistant Manager post: experience is not scored</span>}
        </p>
        <label className="sm:col-span-2 text-xs font-semibold">Wing <span className="font-normal text-slate-400">(its Executive Director sees and reviews this post’s applications)</span>
          <select className={field + ' mt-1'} value={f.wing} onChange={(e) => set({ wing: e.target.value })}>
            <option value="">— No wing (HR and administrators only) —</option>
            {wings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </label>
        <label className="text-xs font-semibold">Package / pay scale
          <input className={field + ' mt-1'} value={f.package_equivalent} onChange={(e) => set({ package_equivalent: e.target.value })} placeholder="e.g. PPS-07 / BPS-17 equivalent" />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold">Vacancies
            <input type="number" min={1} className={field + ' mt-1'} value={f.vacancies} onChange={(e) => set({ vacancies: e.target.value })} />
          </label>
          <label className="text-xs font-semibold flex flex-col">Accepting applications
            <span className="mt-1 flex items-center gap-2 h-[38px]"><input type="checkbox" checked={f.is_active} onChange={(e) => set({ is_active: e.target.checked })} className="h-4 w-4 accent-emerald-500" />{f.is_active ? 'Active' : 'Inactive'}</span>
          </label>
        </div>
        <label className="text-xs font-semibold">Minimum experience (years)
          <input type="number" min={0} step={0.5} className={field + ' mt-1'} value={f.minExperience} onChange={(e) => set({ minExperience: e.target.value })} />
        </label>
        <label className="text-xs font-semibold">Education
          <select className={field + ' mt-1'} value={f.education} onChange={(e) => set({ education: e.target.value as EduReq })} title="The minimum level: a higher qualification also qualifies (e.g. a B.Sc holder for an F.Sc post)">
            <option value="none">None</option>
            <optgroup label="Intermediate (12 years)"><option value="fsc">F.Sc</option><option value="fa">FA</option><option value="dae">DAE</option></optgroup>
            <optgroup label="Bachelor (14–16 years)"><option value="bsc">B.Sc</option><option value="ba">BA</option><option value="bachelor">BS</option></optgroup>
            <option value="master">Master</option><option value="phd">PhD</option>
          </select>
        </label>
        <label className="sm:col-span-2 text-xs font-semibold">Accepted degree subjects <span className="font-normal text-slate-400">(comma-separated, e.g. Computer Science, Software Engineering, IT — leave empty to accept any subject)</span>
          <input className={field + ' mt-1'} value={f.subjects} onChange={(e) => set({ subjects: e.target.value })} placeholder="Any subject" />
          <span className="block mt-1 font-normal text-[11px] text-slate-500">New applicants without a degree in one of these cannot apply. For people who already applied, use <b>Check degrees</b> on the post’s Applications page.</span>
        </label>
        <div className="sm:col-span-2 text-xs font-semibold">Required skills * <span className="font-normal text-slate-400">(comma-separated)</span>
          <TermInput value={f.required} onChange={(v) => set({ required: v })} groups={termGroups} exclude={splitList(f.nice)} placeholder="Type or pick from the job descriptions" />
        </div>
        <div className="sm:col-span-2 text-xs font-semibold">Nice-to-have skills
          <TermInput value={f.nice} onChange={(v) => set({ nice: v })} groups={termGroups} exclude={splitList(f.required)} placeholder="Type or pick from the job descriptions" />
        </div>
        <div className="sm:col-span-2 text-xs font-semibold">Screening keywords
          <TermInput value={f.keywords} onChange={(v) => set({ keywords: v })} groups={termGroups} placeholder="Type or pick from the job descriptions" />
        </div>
        <label className="sm:col-span-2 text-xs font-semibold">Post description <span className="font-normal text-slate-400">(shown to candidates)</span>
          <textarea rows={4} className={field + ' mt-1'} value={f.description} onChange={(e) => set({ description: e.target.value })} />
        </label>
        <fieldset className="sm:col-span-2 text-xs">
          <legend className="font-semibold mb-1.5">Documents required when applying</legend>
          <div className="flex flex-wrap gap-2">
            {Object.entries(DOC_LABELS).map(([k, v]) => (
              <label key={k} className={`px-2.5 py-1.5 rounded-lg border cursor-pointer ${f.docs.includes(k) ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-200' : 'border-slate-700 text-slate-400'}`}>
                <input type="checkbox" className="mr-1.5 accent-emerald-500" checked={f.docs.includes(k)} onChange={(e) => set({ docs: e.target.checked ? [...f.docs, k] : f.docs.filter((d) => d !== k) })} />{v}
              </label>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 mt-1.5">The NDMA application form (PDF) and the CV are always saved with the application.</p>
        </fieldset>
        <div className="sm:col-span-2 flex gap-2 justify-end">
          <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Cancel</button>
          <button disabled={busy} className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : post ? 'Save post' : 'Add post'}</button>
        </div>
      </form>
    </Modal>
  );
};

// ------------------------------------------------------------------ import posts from an announcement file
const ImportModal: React.FC<{ ad: Advertisement; onClose: () => void; onSaved: () => void }> = ({ ad, onClose, onSaved }) => {
  const [found, setFound] = useState<DetectedJob[]>([]);
  const [pick, setPick] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const read = async (file?: File) => {
    if (!file) return;
    if (!/\.(pdf|docx|txt)$/i.test(file.name)) return pushToast('Please choose a PDF, DOCX or TXT file', 'warn');
    setBusy(true);
    setName(file.name);
    try {
      // ruled tables are read cell by cell; other files (or PDFs without table borders) as plain text
      let jobs = /\.pdf$/i.test(file.name) ? detectJobsInLayout(await extractPdfLayout(file)) : [];
      if (!jobs.length) jobs = detectJobs(await extractText(file));
      setFound(jobs);
      setPick(new Set(jobs.map((_, i) => i)));
      if (!jobs.length) pushToast('No posts were detected in this file', 'warn');
    } catch (e: any) { pushToast(e.message || 'Could not read the file', 'err'); }
    setBusy(false);
  };
  const add = async () => {
    setBusy(true);
    let ok = 0;
    for (const i of [...pick].sort((a, b) => a - b)) {
      const j = found[i];
      try {
        await Ads.addPost(ad.id, { post_name: j.title, package_equivalent: j.packageEquivalent, number_of_vacancies: j.vacancies, is_active: true, required_documents: [...DEFAULT_REQUIRED_DOCS],
          criteria: { minExperience: j.minExperience, education: j.education, required: j.required, nice: j.nice, keywords: j.keywords, description: j.description } });
        ok++;
      } catch (e: any) { pushToast(`${j.title}: ${e.message}`, 'err'); }
    }
    setBusy(false);
    pushToast(`Added ${ok} post${ok === 1 ? '' : 's'} — open each one to check its details`);
    onSaved();
  };
  return (
    <Modal title="Import posts from the announcement" onClose={onClose} wide>
      <div className="space-y-4">
        <p className="text-xs text-slate-400">Upload the vacancy notice (PDF, DOCX or TXT). Each detected post is added to “{ad.title}” with its skills, experience and education, which you can then edit.</p>
        <button type="button" disabled={busy} onClick={() => ref.current?.click()} className="w-full rounded-xl border-2 border-dashed border-slate-700 hover:border-brand-500 p-6 text-sm">
          <FileUp className="w-6 h-6 mx-auto mb-2 text-brand-300" />{busy && !found.length ? 'Reading…' : name || 'Choose the announcement file'}
        </button>
        <input ref={ref} type="file" accept=".pdf,.docx,.txt" hidden onChange={(e) => { read(e.target.files?.[0]); e.target.value = ''; }} />
        {found.length > 0 && (
          <>
            <div className="max-h-72 overflow-y-auto grid gap-2 sm:grid-cols-2">
              {found.map((j, i) => (
                <label key={i} className={`text-xs p-3 rounded-lg border cursor-pointer ${pick.has(i) ? 'border-brand-500 bg-brand-500/10' : 'border-slate-800 bg-slate-900/60'}`}>
                  <input type="checkbox" className="mr-2" checked={pick.has(i)} onChange={() => setPick((s) => { const n = new Set(s); n.has(i) ? n.delete(i) : n.add(i); return n; })} />
                  <b className="text-sm">{j.title}</b>
                  <div className="text-slate-400 mt-0.5 pl-5">{[j.packageEquivalent, `${j.vacancies} vacanc${j.vacancies === 1 ? 'y' : 'ies'}`, `${j.minExperience}+ yrs`, j.education === 'none' ? 'no degree' : EDU_LABEL[j.education], j.ageLimit && `age ${j.ageLimit}`].filter(Boolean).join(' · ')}</div>
                </label>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Cancel</button>
              <button disabled={busy || !pick.size} onClick={add} className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Adding…' : `Add ${pick.size} post${pick.size === 1 ? '' : 's'}`}</button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

// ------------------------------------------------------------------ page
/** Executive Directors do not manage advertisements: HR creates the posts and assigns each one to a wing. */
export const AdvertisementsPage: React.FC = () => {
  const { user } = useAuth();
  return user?.role === 'ed' ? (
    <div className="glass-card rounded-2xl p-10 text-center text-slate-400 space-y-2">
      <Megaphone className="w-8 h-8 mx-auto text-slate-500" />
      <p>Job advertisements and their posts are created by HR. Posts assigned to your wing appear under <Link to="/jobs" className="text-brand-300 underline">Posts</Link> and <Link to="/applications" className="text-brand-300 underline">Applications</Link>.</p>
    </div>
  ) : <AdvertisementsManager />;
};

const AdvertisementsManager: React.FC = () => {
  const navigate = useNavigate();
  const { wings, wingName } = useWings();
  const { refresh: refreshApps } = useApplications();
  const [ads, setAds] = useState<Advertisement[] | null>(null);
  const [stats, setStats] = useState<Map<number, PostStats>>(new Map());
  const [totals, setTotals] = useState({ total: 0, shortlisted: 0 });
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Set<number>>(new Set());
  const [adModal, setAdModal] = useState<{ ad?: Advertisement } | null>(null);
  const [postModal, setPostModal] = useState<{ ad: Advertisement; post?: Post } | null>(null);
  const [importFor, setImportFor] = useState<Advertisement | null>(null);
  const [filter, setFilter] = useState<'all' | 'open' | 'scheduled' | 'draft' | 'closed'>('all');

  const load = useCallback(async () => {
    try {
      const [list, st] = await Promise.all([Ads.list(), Ads.stats()]);
      setAds(list);
      setStats(new Map(st.posts.map((p) => [p.post_id, p])));
      setTotals({ total: st.total, shortlisted: st.shortlisted });
      setOpen((s) => (s.size ? s : new Set(list.filter((a) => a.effective_status !== 'closed').slice(0, 2).map((a) => a.id))));
      setError('');
    } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const saved = () => { setAdModal(null); setPostModal(null); setImportFor(null); load(); void refreshApps(); };

  const shown = useMemo(() => (ads || []).filter((a) => filter === 'all' || a.effective_status === filter), [ads, filter]);
  const count = (s: string) => (ads || []).filter((a) => a.effective_status === s).length;

  const setAdStatus = async (ad: Advertisement, status: AdInput['status']) => {
    try {
      await Ads.update(ad.id, { title: ad.title, reference_no: ad.reference_no, announcement_date: ad.announcement_date, closing_date: ad.closing_date, description: ad.description, status });
      pushToast(status === 'active' ? 'Advertisement activated' : status === 'closed' ? 'Advertisement closed' : 'Moved to draft');
      load();
    } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const removeAd = async (ad: Advertisement) => {
    if (!confirm(`Delete “${ad.title}” and its ${ad.posts.length} post(s)? This cannot be undone.`)) return;
    try { await Ads.remove(ad.id); pushToast('Advertisement deleted'); load(); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const togglePost = async (p: Post) => {
    try { await Ads.setPostActive(p.id, !p.is_active); pushToast(p.is_active ? 'Post deactivated — no new applications' : 'Post activated'); load(); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const removePost = async (p: Post) => {
    if (!confirm(`Delete the post “${p.post_name}”?`)) return;
    try { await Ads.removePost(p.id); pushToast('Post deleted'); load(); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const exportXlsx = async (q: Parameters<typeof exportShortlisted>[0]) => {
    try { await exportShortlisted(q); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const openCandidates = async (p: Post) => {
    await refreshApps(); // make sure the post and its applications are on this device
    setActiveJob(String(p.id));
    navigate('/candidates');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2"><Megaphone className="w-6 h-6 text-brand-300" />Job Advertisements</h1>
          <p className="text-sm text-slate-400">Each advertisement has its own dates and any number of posts. Candidates apply to the posts while it is open.</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => exportXlsx({})} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700 flex items-center gap-1.5"><Download className="w-4 h-4" />Shortlisted (Excel)</button>
          <button onClick={() => setAdModal({})} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold flex items-center gap-1.5"><Plus className="w-4 h-4" />New advertisement</button>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          ['Advertisements', ads?.length ?? '—'], ['Open now', count('open')], ['Posts', ads ? ads.reduce((n, a) => n + a.posts.length, 0) : '—'],
          ['Applications', totals.total], ['Shortlisted', totals.shortlisted],
        ].map(([l, v]) => (
          <div key={l as string} className="glass-card rounded-xl px-4 py-3"><div className="text-2xl font-extrabold">{v}</div><div className="text-xs text-slate-400">{l}</div></div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs">
        {(['all', 'open', 'scheduled', 'draft', 'closed'] as const).map((s) => (
          <button key={s} onClick={() => setFilter(s)} className={`px-3 py-1.5 rounded-lg border ${filter === s ? 'border-brand-500 bg-brand-500/15 text-brand-100' : 'border-slate-700 text-slate-400'}`}>
            {s === 'all' ? 'All' : STATUS_LABEL[s]}{s !== 'all' && ` (${count(s)})`}
          </button>
        ))}
      </div>

      {error && <div className="glass-card rounded-xl p-4 text-rose-300 text-sm">{error}</div>}
      {ads && !ads.length && (
        <div className="glass-card rounded-2xl p-10 text-center">
          <Megaphone className="w-10 h-10 mx-auto text-slate-500 mb-3" />
          <h2 className="text-xl font-bold mb-1">No advertisements yet</h2>
          <p className="text-slate-400 mb-5 text-sm">Create an advertisement with its announcement and closing dates, then add its posts.</p>
          <button onClick={() => setAdModal({})} className="btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold">Create the first advertisement</button>
        </div>
      )}

      {shown.map((ad) => {
        const isOpen = open.has(ad.id);
        const apps = ad.posts.reduce((n, p) => n + (p.applications || 0), 0);
        const left = daysUntil(ad.closing_date);
        return (
          <section key={ad.id} className="glass-card rounded-2xl overflow-hidden">
            <header className="p-5 flex flex-wrap items-start gap-4">
              <button onClick={() => setOpen((s) => { const n = new Set(s); n.has(ad.id) ? n.delete(ad.id) : n.add(ad.id); return n; })} className="mt-1 text-slate-400 hover:text-white">
                {isOpen ? <ChevronDown className="w-5 h-5" /> : <ChevronRight className="w-5 h-5" />}
              </button>
              <div className="flex-1 min-w-[220px]">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-bold text-lg">{ad.title}</h2>
                  <span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${STATUS_STYLE[ad.effective_status]}`}>{STATUS_LABEL[ad.effective_status]}</span>
                  {ad.reference_no && <span className="text-xs text-slate-500">Ref. {ad.reference_no}</span>}
                </div>
                <div className="text-xs text-slate-400 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5" />{fmtIsoDay(ad.announcement_date)} → {fmtIsoDay(ad.closing_date)}</span>
                  {ad.effective_status === 'open' && <span className={left <= 3 ? 'text-amber-300' : ''}>{left === 0 ? 'Closes today' : `${left} day${left === 1 ? '' : 's'} left`}</span>}
                  {ad.effective_status === 'scheduled' && <span className="text-sky-300">Opens in {daysUntil(ad.announcement_date)} day(s)</span>}
                  <span>{ad.posts.length} post{ad.posts.length === 1 ? '' : 's'} · {apps} application{apps === 1 ? '' : 's'}</span>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-xs">
                <button onClick={() => setPostModal({ ad })} className="px-3 py-1.5 rounded-lg btn-primary font-semibold flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Add post</button>
                <button onClick={() => setImportFor(ad)} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 flex items-center gap-1"><FileUp className="w-3.5 h-3.5" />Import posts</button>
                <button onClick={() => setAdModal({ ad })} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 flex items-center gap-1"><Pencil className="w-3.5 h-3.5" />Edit</button>
                {ad.status !== 'active' && <button onClick={() => setAdStatus(ad, 'active')} className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">Activate</button>}
                {ad.status === 'active' && <button onClick={() => setAdStatus(ad, 'closed')} className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">Close now</button>}
                <button onClick={() => exportXlsx({ advertisement_id: ad.id })} title="Shortlisted candidates of this advertisement" className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 flex items-center gap-1"><Download className="w-3.5 h-3.5" />Excel</button>
                {apps === 0 && <button onClick={() => removeAd(ad)} title="Delete (only possible while nobody has applied)" className="px-2.5 py-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>}
              </div>
            </header>
            {isOpen && (
              <div className="border-t border-slate-800">
                {ad.description && <p className="px-5 pt-4 text-sm text-slate-300 whitespace-pre-line">{ad.description}</p>}
                {!ad.posts.length ? (
                  <div className="p-6 text-center text-sm text-slate-400">No posts yet. <button onClick={() => setPostModal({ ad })} className="text-brand-300 underline">Add a post</button> or <button onClick={() => setImportFor(ad)} className="text-brand-300 underline">import them from the announcement</button>.</div>
                ) : (
                  <div className="overflow-x-auto p-3">
                    <table className="w-full text-sm min-w-[760px]">
                      <thead className="text-[11px] uppercase tracking-wider text-slate-500 text-left">
                        <tr><th className="px-3 py-2">Post</th><th className="px-3 py-2">Package</th><th className="px-3 py-2 text-center">Vacancies</th><th className="px-3 py-2 text-center">Applications</th><th className="px-3 py-2 text-center">Shortlisted</th><th className="px-3 py-2 text-center">Avg score</th><th className="px-3 py-2">Status</th><th className="px-3 py-2 text-right">Actions</th></tr>
                      </thead>
                      <tbody>
                        {ad.posts.map((p) => {
                          const st = stats.get(p.id);
                          return (
                            <tr key={p.id} className="border-t border-slate-800/80 hover:bg-slate-800/30">
                              <td className="px-3 py-2.5">
                                <div className="font-semibold">{p.post_name}</div>
                                <div className={`text-[11px] ${p.wing_id ? 'text-brand-300/80' : 'text-amber-300/80'}`}>{p.wing_id ? wingName(p.wing_id) || 'Wing' : 'No wing assigned'}</div>
                                <div className="text-[11px] text-slate-500">{p.criteria.minExperience}+ yrs · {EDU_LABEL[p.criteria.education] ?? p.criteria.education} · {p.criteria.required.slice(0, 4).join(', ')}{p.criteria.required.length > 4 ? '…' : ''}</div>
                              </td>
                              <td className="px-3 py-2.5 text-slate-300">{p.package_equivalent || '—'}</td>
                              <td className="px-3 py-2.5 text-center">{p.number_of_vacancies}</td>
                              <td className="px-3 py-2.5 text-center font-semibold">{p.applications || 0}{st?.unscored ? <span className="block text-[10px] text-amber-300 font-normal">{st.unscored} unscored</span> : null}</td>
                              <td className="px-3 py-2.5 text-center">{st?.shortlisted || 0}</td>
                              <td className="px-3 py-2.5 text-center">{st?.avg_score ?? '—'}</td>
                              <td className="px-3 py-2.5"><span className={`text-[11px] px-2 py-0.5 rounded-full font-semibold ${p.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-700/60 text-slate-300'}`}>{p.is_active ? 'Active' : 'Inactive'}</span></td>
                              <td className="px-3 py-2.5">
                                <div className="flex justify-end gap-1">
                                  <button onClick={() => openCandidates(p)} title="Screen candidates" className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white"><Users className="w-4 h-4" /></button>
                                  <button onClick={() => exportXlsx({ post_id: p.id })} title="Shortlisted (Excel)" className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white"><Download className="w-4 h-4" /></button>
                                  <button onClick={() => setPostModal({ ad, post: p })} title="Edit" className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 hover:text-white"><Pencil className="w-4 h-4" /></button>
                                  <button onClick={() => togglePost(p)} title={p.is_active ? 'Deactivate' : 'Activate'} className={`p-1.5 rounded-lg border ${p.is_active ? 'bg-slate-800 border-slate-700' : 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'}`}><Power className="w-4 h-4" /></button>
                                  {!p.applications && <button onClick={() => removePost(p)} title="Delete (only possible while nobody has applied)" className="p-1.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300"><Trash2 className="w-4 h-4" /></button>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}

      {adModal && <AdModal ad={adModal.ad} onClose={() => setAdModal(null)} onSaved={saved} />}
      {postModal && <PostModal ad={postModal.ad} post={postModal.post} wings={wings} onClose={() => setPostModal(null)} onSaved={saved} />}
      {importFor && <ImportModal ad={importFor} onClose={() => setImportFor(null)} onSaved={saved} />}
    </div>
  );
};
