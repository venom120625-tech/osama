// Primary state store, shape { jobs, activeJobId }. Saved in IndexedDB (filestore.ts), because hundreds of applications
// with their photos and forms are far beyond localStorage's ~5 MB; localStorage key `talentlens_pro_v1` is the fallback
// when IndexedDB is unavailable, and where the store was kept before.
import { useSyncExternalStore } from 'react';
import { idbClearFiles, idbDeleteFiles, idbGetFile, idbGetState, idbPutFile, idbPutState } from './filestore';
import { withFormDetails } from './applicantForm';
import { http, pushApplicationStatus } from './http';
import { parseText, PARSER_VERSION } from './parser';
import { applyOverrides, score, scoresExperience, summarize } from './scorer';
import type { Candidate, Job, ParsedCV, ScoreKey, Stage, Store, UniversityCriteria } from './types';
import { SHORTLIST_STAGES, isEduReq } from './types';

const KEY = 'talentlens_pro_v1';
const TEXT_LIMIT = 20000;
const LOAD_TIMEOUT_MS = 15000; // after this, carry on with the localStorage copy rather than leave HR pages loading

type Saved = Store & { savedAt?: number }; // savedAt tells which copy is newer, IndexedDB's or localStorage's
let localSavedAt = 0;
let hasLocalCopy = false;
let unsaved = false; // changed (or migrated) before loading finished: saved once it has
let hydrated = false;
let state: Store = load();
const listeners = new Set<() => void>();

// The store is shared by everyone who signs in on this browser. An Executive Director sees only the posts the server
// lists for them (their own wing); everyone else sees every post. Pages read `view`, changes are made to `state`.
let scopeIds: Set<string> | null = null;
let view: Store = state;
function refreshView() {
  if (!scopeIds) { view = state; return; }
  const jobs = state.jobs.filter((j) => scopeIds!.has(j.id));
  view = { ...state, jobs, activeJobId: jobs.some((j) => j.id === state.activeJobId) ? state.activeJobId : jobs[0]?.id || null };
}
export let lastStorageWarning = '';

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

// Original uploaded CV files (data URLs): cached in memory and persisted in IndexedDB, never in localStorage
// (base64 file data would blow its quota and get re-serialized on every store write).
const cvFiles = new Map<string, string>();
export const setCvFile = (candId: string, dataUrl: string) => { cvFiles.set(candId, dataUrl); void idbPutFile(candId, dataUrl); };
export const getCvFile = (candId: string) => cvFiles.get(candId);
/** Memory first, then IndexedDB (files uploaded in an earlier session on this device). */
export async function loadCvFile(candId: string): Promise<string | undefined> {
  const hit = cvFiles.get(candId);
  if (hit) return hit;
  const stored = await idbGetFile(candId);
  if (stored) cvFiles.set(candId, stored);
  return stored;
}

/** The localStorage copy, available at once; storeReady then swaps in the IndexedDB copy when that one is newer. */
function load(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      hasLocalCopy = true;
      const { savedAt, ...s } = JSON.parse(raw) as Saved;
      if (Array.isArray(s.jobs)) {
        localSavedAt = savedAt || 0;
        return migrate(s);
      }
    }
  } catch { /* ignore */ }
  return { jobs: [], activeJobId: null };
}

/** Resolves once the saved store has been read. Nothing is saved before then. */
export const storeReady: Promise<void> = new Promise<unknown>((resolve) => {
  const t = setTimeout(resolve, LOAD_TIMEOUT_MS);
  idbGetState().then((v) => { clearTimeout(t); resolve(v); });
})
  .then((saved) => {
    const s = saved as Saved | undefined;
    if (s && Array.isArray(s.jobs) && (s.savedAt || 0) >= localSavedAt) {
      const { savedAt: _, ...rest } = s;
      state = migrate(rest);
    }
  })
  .catch(() => { /* keep the localStorage copy */ })
  .then(() => {
    hydrated = true;
    if (unsaved || hasLocalCopy) persist(); // also moves a localStorage copy into IndexedDB
    refreshView();
    listeners.forEach((l) => l());
  });

/** Automatic score for the job, with HR's manual weightage / score edits kept on top. (A declaration: load() runs before module consts exist.) */
function scoreFor(c: Pick<Candidate, 'cvText' | 'parsed' | 'manual'>, job: Job) {
  return applyOverrides(score(c.cvText, c.parsed, job), c.manual);
}

/**
 * Re-parse stored candidates whose parserVersion is older than the current one, and re-score those saved before the
 * weightage depended on the post (Assistant Manager posts don't score experience).
 */
function migrate(s: Store): Store {
  let changed = false;
  for (const job of s.jobs) {
    job.candidates = job.candidates || [];
    for (const c of job.candidates) {
      const reparse = c.parsed?.parserVersion !== PARSER_VERSION && !!c.cvText;
      // stale when the saved result leaves experience out for a post that scores it, or the other way round
      const reweigh = !!c.result?.parts && scoresExperience(job.title) === !!c.result.parts.experience?.excluded;
      const universityStale = !c.result?.university?.tier;
      if (!reparse && !reweigh && !universityStale) continue;
      try {
        if (reparse) c.parsed = withFormDetails(parseText(c.cvText, c.fileName), c.form, { name: c.parsed?.name, email: c.parsed?.email });
        c.result = scoreFor(c, job);
        c.summary = summarize(c, job, c.result);
        changed = true;
      } catch { /* keep old */ }
    }
  }
  if (changed) unsaved = true;
  return s;
}

let saving = false;
let saveAgain = false;

/** Save in the background: one write at a time, then the latest state, so a burst of changes costs one or two writes. */
function persist() {
  if (!hydrated) { unsaved = true; return; }
  if (saving) { saveAgain = true; return; }
  saving = true;
  unsaved = false;
  const snap: Saved = { ...state, savedAt: Date.now() };
  void idbPutState(snap)
    .then((ok) => {
      if (!ok) return saveLocal(snap);
      lastStorageWarning = '';
      if (hasLocalCopy) {
        hasLocalCopy = false;
        try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      }
    })
    .finally(() => {
      saving = false;
      if (saveAgain) { saveAgain = false; persist(); }
    });
}

/** Fallback when IndexedDB is unavailable. */
function saveLocal(s: Saved) {
  hasLocalCopy = true;
  const write = (x: Saved) => localStorage.setItem(KEY, JSON.stringify(x));
  try {
    write(s);
    lastStorageWarning = '';
  } catch {
    // quota hit: retry without bulky fields
    try {
      write({ ...s, jobs: s.jobs.map((j) => ({ ...j, candidates: j.candidates.map((c) => ({ ...c, cvText: c.cvText.slice(0, 5000) })) })) });
      lastStorageWarning = 'Storage is full — saved with shortened CV text.';
      pushToast(lastStorageWarning, 'warn');
    } catch {
      lastStorageWarning = 'Storage is full — changes are not saved.';
    }
  }
}

function set(next: Store) {
  state = next;
  refreshView();
  persist();
  listeners.forEach((l) => l());
}

/** Set at sign-in: true limits the pages to the posts the server lists for this user (none until the first sync). */
export function limitToListedPosts(on: boolean) {
  scopeIds = on ? new Set() : null;
  refreshView();
  listeners.forEach((l) => l());
}

export const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };
export const getState = () => view;
export const useStore = (): Store => useSyncExternalStore(subscribe, getState);
export const useStoreReady = (): boolean => useSyncExternalStore(subscribe, () => hydrated);

export function activeJob(s: Store = state): Job | null {
  return s.jobs.find((j) => j.id === s.activeJobId) || s.jobs[0] || null;
}

const mapJob = (id: string, fn: (j: Job) => Job) => set({ ...state, jobs: state.jobs.map((j) => (j.id === id ? fn(j) : j)) });

// ----- jobs
export type JobInput = Omit<Job, 'id' | 'createdAt' | 'candidates'>;

export function rescoreJob(job: Job): Job {
  return {
    ...job,
    candidates: job.candidates.map((c) => {
      const result = scoreFor(c, job);
      return { ...c, result, summary: summarize(c, job, result) };
    }),
  };
}

export function addJob(input: JobInput, makeActive = true): Job {
  const job: Job = { ...input, id: uid(), createdAt: Date.now(), candidates: [] };
  set({ jobs: [...state.jobs, job], activeJobId: makeActive || !state.activeJobId ? job.id : state.activeJobId });
  return job;
}

export function addJobs(inputs: JobInput[]): Job[] {
  const jobs = inputs.map((i) => ({ ...i, id: uid(), createdAt: Date.now(), candidates: [] as Candidate[] }));
  set({ jobs: [...state.jobs, ...jobs], activeJobId: state.activeJobId || jobs[0]?.id || null });
  return jobs;
}

export function updateJob(id: string, input: JobInput) {
  mapJob(id, (j) => rescoreJob({ ...j, ...input }));
}

const DISMISSED_KEY = 'talentlens_dismissed_jobs';
function dismissedJobs(): string[] {
  try { return JSON.parse(localStorage.getItem(DISMISSED_KEY) || '[]'); } catch { return []; }
}
export const isDismissedJob = (id: string) => dismissedJobs().includes(id);

/** A post of a job advertisement, as listed by GET /api/portal/posts-all. */
export interface ServerPost {
  id: string; post_id: number; advertisement_id: number; ad_title: string; title: string; package_equivalent: string;
  number_of_vacancies: number; is_active: boolean; closing_date: string; updated_at: string;
  minExperience: number; required: string[]; nice: string[]; education: string; keywords: string[]; description: string;
  weights?: Record<ScoreKey, number> | null;
  universityCriteria?: UniversityCriteria | null;
}

/**
 * Mirror server posts into this browser (same id), so their applications can be scored and reviewed here.
 * A post edited on the server (by any HR user) replaces the local criteria and re-scores its candidates.
 */
export function syncServerPosts(posts: ServerPost[]) {
  const ids = posts.map((p) => p.id);
  if (scopeIds && (ids.length !== scopeIds.size || ids.some((id) => !scopeIds!.has(id)))) {
    scopeIds = new Set(ids);
    refreshView();
    listeners.forEach((l) => l());
  }
  let jobs = state.jobs;
  let changed = false;
  for (const p of posts) {
    const meta = {
      title: p.title, minExperience: p.minExperience || 0, required: p.required || [], nice: p.nice || [],
      education: isEduReq(p.education) ? p.education : 'none',
      keywords: p.keywords || [], description: p.description || '', closingDate: p.closing_date,
      postId: p.post_id, advertisementId: p.advertisement_id, adTitle: p.ad_title, packageEquivalent: p.package_equivalent,
      vacancies: p.number_of_vacancies, isActive: p.is_active, serverUpdatedAt: p.updated_at, weights: p.weights ?? null,
      universityCriteria: p.universityCriteria ?? null,
    };
    const existing = jobs.find((j) => j.id === p.id);
    if (!existing) {
      jobs = [...jobs, { ...meta, id: p.id, createdAt: Date.now(), candidates: [] }];
      changed = true;
    } else if (existing.serverUpdatedAt !== p.updated_at || existing.adTitle !== p.ad_title || existing.closingDate !== p.closing_date || JSON.stringify(existing.universityCriteria ?? null) !== JSON.stringify(meta.universityCriteria)) {
      const criteriaChanged = existing.serverUpdatedAt !== p.updated_at || JSON.stringify(existing.universityCriteria ?? null) !== JSON.stringify(meta.universityCriteria);
      // a new post weightage (set by another HR user) replaces hand-edited weightages here too, as where it was set
      const weightsChanged = JSON.stringify(existing.weights ?? null) !== JSON.stringify(meta.weights);
      const next = (j: Job): Job => (weightsChanged ? { ...j, ...meta, candidates: j.candidates.map((c) => ({ ...c, manual: withoutWeightEdits(c.manual) })) } : { ...j, ...meta });
      jobs = jobs.map((j) => (j.id === p.id ? (criteriaChanged ? rescoreJob(next(j)) : { ...j, ...meta }) : j));
      changed = true;
    }
  }
  if (changed) set({ jobs, activeJobId: state.activeJobId || jobs[0]?.id || null });
}

/** Keep a post's screening keywords on the server, so every HR user scores with the same ones. */
function pushKeywords(job: Job | undefined) {
  if (!job?.postId) return;
  void http<{ updated_at: string }>(`/api/posts/${job.postId}/keywords`, { method: 'PUT', body: { keywords: job.keywords } })
    .then((p) => mapJob(job.id, (j) => ({ ...j, serverUpdatedAt: p.updated_at })))
    .catch(() => pushToast('Keyword saved on this device only (server unreachable)', 'warn'));
}

/** Hand-edited scores stay; hand-edited weightages give way to the post's weightage. */
function withoutWeightEdits(manual: Candidate['manual']): Candidate['manual'] {
  if (!manual) return manual;
  const kept = Object.fromEntries(Object.entries(manual).filter(([, v]) => v?.pct !== undefined).map(([k, v]) => [k, { pct: v!.pct }]));
  return Object.keys(kept).length ? kept : undefined;
}

/**
 * One scoring weightage for every candidate of a post (null: back to the default for its title). Every candidate is
 * re-scored here at once, and the weightage is saved on the server so other HR users and later applicants use it too.
 * Resolves false when it could only be saved on this device.
 */
export async function setPostWeights(jobId: string, weights: Record<ScoreKey, number> | null): Promise<boolean> {
  mapJob(jobId, (j) => rescoreJob({ ...j, weights, candidates: j.candidates.map((c) => ({ ...c, manual: withoutWeightEdits(c.manual) })) }));
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job?.postId) return true;
  try {
    const p = await http<{ updated_at: string }>(`/api/posts/${job.postId}/weights`, { method: 'PUT', body: { weights } });
    mapJob(jobId, (j) => ({ ...j, serverUpdatedAt: p.updated_at }));
    return true;
  } catch (e: any) {
    pushToast(`Weightage applied on this device only — the server did not save it: ${e.message}`, 'warn');
    return false;
  }
}

/** Apply the university preference bonus to every candidate of a post and persist it for later applicants and HR users. */
export async function setUniversityCriteria(jobId: string, universityCriteria: UniversityCriteria | null): Promise<boolean> {
  mapJob(jobId, (j) => rescoreJob({ ...j, universityCriteria }));
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job?.postId) return true;
  try {
    const p = await http<{ updated_at: string }>(`/api/posts/${job.postId}/university-criteria`, { method: 'PUT', body: { universityCriteria } });
    mapJob(jobId, (j) => ({ ...j, serverUpdatedAt: p.updated_at }));
    return true;
  } catch (e: any) {
    pushToast(`University criterion applied on this device only — the server did not save it: ${e.message}`, 'warn');
    return false;
  }
}

export function deleteJob(id: string) {
  try { localStorage.setItem(DISMISSED_KEY, JSON.stringify([...new Set([...dismissedJobs(), id])])); } catch { /* ignore */ }
  const jobs = state.jobs.filter((j) => j.id !== id);
  set({ jobs, activeJobId: state.activeJobId === id ? jobs[0]?.id || null : state.activeJobId });
}

export function setActiveJob(id: string) { set({ ...state, activeJobId: id }); }

export function addKeyword(jobId: string, kw: string) {
  mapJob(jobId, (j) => (j.keywords.includes(kw) ? j : rescoreJob({ ...j, keywords: [...j.keywords, kw] })));
  pushKeywords(state.jobs.find((j) => j.id === jobId));
}
export function removeKeyword(jobId: string, kw: string) {
  mapJob(jobId, (j) => rescoreJob({ ...j, keywords: j.keywords.filter((k) => k !== kw) }));
  pushKeywords(state.jobs.find((j) => j.id === jobId));
}

// ----- candidates
export type DuplicateOf = Candidate | null;

export function findDuplicate(job: Job, p: ParsedCV): DuplicateOf {
  const digits = (s: string) => s.replace(/\D/g, '');
  for (const c of job.candidates) {
    const q = c.parsed;
    if (p.email && q.email && p.email.toLowerCase() === q.email.toLowerCase()) return c;
    const pd = digits(p.phone), qd = digits(q.phone);
    if (pd.length >= 9 && qd.length >= 9 && pd.slice(-9) === qd.slice(-9)) return c;
    if (p.name && q.name && p.name.toLowerCase() === q.name.toLowerCase() && p.email && q.email && p.email.toLowerCase() === q.email.toLowerCase()) return c;
  }
  return null;
}

export function addCandidate(jobId: string, fileName: string, cvText: string, parsed: ParsedCV, referredBy: string, cvFile?: string): Candidate | null {
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return null;
  const result = score(cvText, parsed, job);
  const cand: Candidate = {
    id: uid(),
    fileName,
    addedAt: Date.now(),
    stage: 'new',
    referredBy,
    rating: { technical: 0, communication: 0, culture: 0 },
    notes: [],
    cvText: cvText.slice(0, TEXT_LIMIT),
    parsed,
    result,
    summary: '',
  };
  cand.summary = summarize(cand, job, result);
  if (cvFile) setCvFile(cand.id, cvFile);
  mapJob(jobId, (j) => ({ ...j, candidates: [...j.candidates, cand] }));
  return cand;
}

export function updateCandidate(jobId: string, id: string, patch: Partial<Candidate>) {
  if (patch.stage) {
    // keep the applicant portal in sync so candidates see their real status
    const cur = state.jobs.find((j) => j.id === jobId)?.candidates.find((c) => c.id === id);
    if (cur?.appId && cur.stage !== patch.stage) void pushApplicationStatus(cur.appId, patch.stage);
  }
  mapJob(jobId, (j) => ({ ...j, candidates: j.candidates.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));
}

/** A manual change to one criterion of a CV's score: set a value, or step it up / down from the current one. */
export interface ScoreEdit { key: ScoreKey; field: 'weight' | 'pct'; value?: number; delta?: number }

/**
 * Edit the weightage or score of one criterion on one or more CVs. Values are clamped to 0-100 and kept as manual
 * overrides (they survive re-scoring); total, grade and summary are recalculated. Steps build on the latest saved
 * values, so quick successive clicks never undo each other. Criteria the post does not score are left alone.
 */
export function editScores(jobId: string, ids: string[], edit: ScoreEdit) {
  const pick = new Set(ids);
  mapJob(jobId, (j) => ({
    ...j,
    candidates: j.candidates.map((c) => {
      const part = c.result.parts[edit.key];
      if (!pick.has(c.id) || part.excluded) return c;
      const raw = edit.value ?? part[edit.field] + (edit.delta ?? 0);
      const v = Math.max(0, Math.min(100, isNaN(raw) ? 0 : raw));
      const manual = { ...c.manual, [edit.key]: { ...c.manual?.[edit.key], [edit.field]: v } };
      const result = applyOverrides(c.result, manual);
      return { ...c, manual, result, summary: summarize(c, j, result) };
    }),
  }));
}

/** Drop the manual edits on these CVs and go back to the automatic weightage and scores. */
export function resetScores(jobId: string, ids: string[]) {
  const pick = new Set(ids);
  mapJob(jobId, (j) => ({
    ...j,
    candidates: j.candidates.map((c) => {
      if (!pick.has(c.id) || !c.manual) return c;
      const result = score(c.cvText, c.parsed, j);
      return { ...c, manual: undefined, result, summary: summarize(c, j, result) };
    }),
  }));
}

/** Clicking the same stage action again toggles back to 'new'. */
export function toggleStage(jobId: string, id: string, stage: Stage) {
  const job = state.jobs.find((j) => j.id === jobId);
  const c = job?.candidates.find((x) => x.id === id);
  if (!c) return;
  updateCandidate(jobId, id, { stage: c.stage === stage ? 'new' : stage });
}

export function setStage(jobId: string, id: string, stage: Stage) { updateCandidate(jobId, id, { stage }); }

export function deleteCandidates(jobId: string, ids: string[]) {
  ids.forEach((id) => cvFiles.delete(id));
  void idbDeleteFiles(ids);
  mapJob(jobId, (j) => ({ ...j, candidates: j.candidates.filter((c) => !ids.includes(c.id)) }));
}

export function resetAll() {
  cvFiles.clear();
  void idbClearFiles();
  set({ jobs: [], activeJobId: null });
}

export const isShortlisted = (c: Candidate) => SHORTLIST_STAGES.includes(c.stage);

export function pushToast(msg: string, kind: 'ok' | 'warn' | 'err' = 'ok') {
  window.dispatchEvent(new CustomEvent('tl-toast', { detail: { msg, kind } }));
}
