// Optional database sync. The app works fully offline; every call is guarded.
import { http } from './http';
import { getCvFile, loadCvFile, setCvFile, updateCandidate } from './store';
import type { Candidate, Job } from './types';

const num = (n: number) => Math.round(n * 100) / 100;

export function toPayload(job: Job, c: Candidate) {
  const p = c.parsed;
  const r = c.result;
  return {
    job_id: job.id,
    full_name: p.name,
    father_name: p.fatherName,
    cnic: p.cnic || null,
    email: p.email,
    phone: p.phone,
    date_of_birth: p.dob || null,
    address: p.address,
    cv_file_name: c.fileName,
    cv_file: getCvFile(c.id) || null,
    experience_score: num(r.parts.experience.pct),
    education_score: num(r.parts.education.pct),
    university_score: num(r.university.pct),
    university_weight: num(r.university.weight),
    university_tier: r.university.tier,
    skills_score: num(r.parts.required.pct),
    overall_score: num(r.total),
    screening_status: c.stage,
    shortlist_status: ['shortlisted', 'interview', 'offer', 'hired'].includes(c.stage),
    referred_by: c.referredBy,
    education: p.education.level ? [{ degree: p.education.label, field_of_study: p.education.field, institution: p.education.institution, completion_year: p.education.year }] : [],
    experience: p.jobs.map((j) => ({ job_title: j.title, company_name: j.company, is_current: j.current, years_of_experience: num(j.months / 12), job_description: j.text })),
    skills: p.skills.map((s) => ({ skill_name: s })),
    job_title: job.title,
  };
}

export async function syncCandidate(job: Job, c: Candidate): Promise<boolean> {
  try {
    await loadCvFile(c.id); // make an original kept in IndexedDB part of the payload
    const json = await http<{ success: boolean; data?: { id: number } }>(c.dbId ? `/api/candidates/${c.dbId}` : '/api/candidates', {
      method: c.dbId ? 'PUT' : 'POST',
      body: toPayload(job, c),
    });
    if (!json?.success) return false;
    if (!c.dbId && json.data?.id) updateCandidate(job.id, c.id, { dbId: json.data.id });
    return true;
  } catch {
    return false;
  }
}

/**
 * Find a candidate's original CV file wherever it is kept: this browser (memory / IndexedDB), the applicant
 * portal (file attached when applying), or the HR candidate database ("Save to DB").
 * keep=false leaves a fetched file out of this browser's cache (bulk downloads would fill it).
 */
export async function fetchCandidateFile(c: Pick<Candidate, 'id' | 'appId' | 'dbId'>, keep = true): Promise<string | null> {
  const local = await loadCvFile(c.id);
  if (local) return local;
  const tries: (() => Promise<string | undefined>)[] = [];
  if (c.appId) tries.push(async () => (await http<{ cv_file: string }>(`/api/portal/applications/${c.appId}/cv-file`)).cv_file);
  if (c.dbId) tries.push(async () => (await http<{ data?: { cv_file?: string } }>(`/api/candidates/${c.dbId}`)).data?.cv_file);
  for (const get of tries) {
    try {
      const file = await get();
      if (file) { if (keep) setCvFile(c.id, file); return file; }
    } catch { /* not stored there: try the next place */ }
  }
  return null;
}
