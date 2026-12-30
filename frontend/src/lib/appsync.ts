// Keeps this browser in step with the server: posts of job advertisements become jobs, new applications become
// candidates (scored here with the same engine for every HR user), and screening scores are saved back to the server.
import { type ApplicantForm, normalizeForm, withFormDetails } from './applicantForm';
import { http } from './http';
import { parseText } from './parser';
import { addCandidate, findDuplicate, getState, storeReady, syncServerPosts, updateCandidate, type ServerPost } from './store';
import type { Candidate, Stage } from './types';

export interface AppRow {
  id: number;
  job_id: string; // String(post_id): the local job that mirrors the post
  post_id: number;
  advertisement_id: number;
  ad_title: string;
  job_title: string;
  file_name: string;
  status: string;
  created_at: string;
  updated_at: string;
  full_name: string;
  email: string;
  phone?: string;
  cnic?: string;
  ai_score?: number | null;
  screening_status?: string;
  doc_count?: number;
  doc_pending?: number;
  interview_at?: string | null;
  referred_by?: string | null;
  eligibility?: '' | 'not_eligible' | 'override'; // degree check: not_eligible ones are hidden from the lists
  eligibility_note?: string;
}

type FullApp = AppRow & { cv_text: string; form_data?: string | null; photo?: string | null };

const BATCH = 8; // server requests in flight at once while importing applications and saving scores
let running: Promise<{ rows: AppRow[]; added: number }> | null = null;

function batches<T>(items: T[]): T[][] {
  return Array.from({ length: Math.ceil(items.length / BATCH) }, (_, i) => items.slice(i * BATCH, (i + 1) * BATCH));
}

/** Save a candidate's screening result so exports, statistics and other HR users see the same score. */
async function pushScore(c: Candidate) {
  const r = c.result;
  await http(`/api/portal/applications/${c.appId}/score`, {
    method: 'PUT',
    body: {
      ai_score: Math.round(r.total * 10) / 10,
      grade: r.grade,
      detail: {
        parts: Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, { pct: v.pct, weight: v.weight, excluded: !!v.excluded }])),
        matchedRequired: r.matchedRequired, missingRequired: r.missingRequired, criticalMissing: r.criticalMissing,
        experienceYears: r.experienceYears, educationLabel: r.educationLabel, manual: !!c.manual,
      },
    },
  });
}

/** Turn one application into a scored local candidate (or link it to the same applicant added by hand); true if added. */
function importApplication(r: AppRow, full: FullApp): boolean {
  const job = getState().jobs.find((j) => j.id === r.job_id);
  if (!job) return false;
  let form: ApplicantForm | undefined;
  try { form = full.form_data ? normalizeForm(JSON.parse(full.form_data)) : undefined; } catch { form = undefined; }
  const extra = { ...(form ? { form } : {}), ...(full.photo ? { photo: full.photo } : {}) };
  const parsed = withFormDetails(parseText(full.cv_text, full.file_name), form, { name: full.full_name, email: full.email });
  const dup = findDuplicate(job, parsed);
  if (dup && !dup.appId) {
    updateCandidate(job.id, dup.id, { appId: r.id, ...extra });
    return false;
  }
  const c = addCandidate(job.id, full.file_name, full.cv_text, parsed, full.referred_by?.trim() || 'Applicant portal');
  if (!c) return false;
  updateCandidate(job.id, c.id, { appId: r.id, stage: r.status as Stage, ...extra });
  return true;
}

async function run(onRows?: (rows: AppRow[]) => void): Promise<{ rows: AppRow[]; added: number }> {
  const [rows, posts] = await Promise.all([http<AppRow[]>('/api/portal/applications'), http<ServerPost[]>('/api/portal/posts-all')]);
  onRows?.(rows); // the list can be shown now; importing and scoring new applications below takes longer
  await storeReady;
  syncServerPosts(posts);

  const known = new Set(getState().jobs.flatMap((j) => j.candidates.map((c) => c.appId)).filter(Boolean));
  // pick up a referrer saved on the portal (by the applicant or another HR device), unless one was typed here
  const refByApp = new Map(rows.filter((r) => r.referred_by?.trim()).map((r) => [r.id, r.referred_by!.trim()]));
  for (const j of getState().jobs) {
    for (const c of j.candidates) {
      const ref = c.appId ? refByApp.get(c.appId) : undefined;
      if (ref && ref !== c.referredBy && (!c.referredBy.trim() || c.referredBy === 'Applicant portal')) updateCandidate(j.id, c.id, { referredBy: ref });
    }
  }

  let added = 0;
  const fresh = rows.filter((x) => !known.has(x.id) && getState().jobs.some((j) => j.id === x.job_id));
  for (const batch of batches(fresh)) {
    // fetched in parallel, then added together in list order (one save and re-render per batch)
    const details = await Promise.all(batch.map((r) => http<FullApp>(`/api/portal/applications/${r.id}`).catch(() => null)));
    batch.forEach((r, k) => {
      const full = details[k];
      try {
        if (full && importApplication(r, full)) added++;
      } catch { /* skip this one; it is retried on the next sync */ }
    });
  }

  // save new or changed scores on the server
  const byId = new Map(rows.map((r) => [r.id, r]));
  const changed = getState().jobs.flatMap((j) => j.candidates).flatMap((c) => {
    const row = c.appId ? byId.get(c.appId) : undefined;
    const total = Math.round(c.result.total * 10) / 10;
    return row && (row.ai_score == null || Math.abs(row.ai_score - total) > 0.05 || row.screening_status !== c.result.grade) ? [{ c, row, total }] : [];
  });
  for (const batch of batches(changed)) {
    await Promise.all(batch.map(async ({ c, row, total }) => {
      try {
        await pushScore(c);
        row.ai_score = total;
        row.screening_status = c.result.grade;
      } catch { /* retried on the next sync */ }
    }));
  }
  return { rows, added };
}

/**
 * Pull posts and new applications into the local store, and push scores. Concurrent calls share one run.
 * onRows gets the application list as soon as it arrives, before the slower import.
 */
export function syncApplications(onRows?: (rows: AppRow[]) => void) {
  if (!running) running = run(onRows).finally(() => { running = null; });
  return running;
}
