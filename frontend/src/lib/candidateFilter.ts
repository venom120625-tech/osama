// HR's detailed candidate filter (Candidates page): the same fields as a post's screening criteria. Skills are matched
// with the scorer's skill matcher (synonyms such as ArcGIS for GIS count), so the filter agrees with the AI score.
import { descriptionTerms } from './scorer';
import { buildIndex, matchSkill, termInText, type TextIndex } from './skills';
import { EDU_LEVEL, type Candidate, type EduReq, type Job } from './types';

export interface CandidateFilter {
  minExperience: number; // at least this many years
  education: EduReq; // at least this level
  required: string[]; // all of them
  nice: string[]; // at least one of them
  keywords: string[]; // all of them appear in the CV
  description: string; // the CV mentions at least half of its main terms
}

export const EMPTY_FILTER: CandidateFilter = { minExperience: 0, education: 'none', required: [], nice: [], keywords: [], description: '' };
export const EDU_OPTIONS: { value: EduReq; label: string }[] = [
  { value: 'none', label: 'None' }, { value: 'fsc', label: 'Intermediate (F.Sc / FA) / DAE or higher' }, { value: 'bachelor', label: 'BS / B.Sc / BA or higher' }, { value: 'master', label: "Master's or higher" }, { value: 'phd', label: 'PhD' },
];

/** "GIS, Python ,, ArcGIS" -> ["GIS", "Python", "ArcGIS"] (duplicates removed, case-insensitively). */
export function splitList(s: string): string[] {
  const seen = new Set<string>();
  return s.split(',').map((x) => x.trim()).filter((x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()));
}

/** How many of the six filters are in use. */
export function activeCount(f: CandidateFilter): number {
  return [f.minExperience > 0, f.education !== 'none', f.required.length > 0, f.nice.length > 0, f.keywords.length > 0, !!f.description.trim()].filter(Boolean).length;
}

/** A post's own screening criteria as a filter (HR's "use this post's criteria"). */
export function filterFromJob(job: Job): CandidateFilter {
  return { minExperience: job.minExperience || 0, education: EDU_OPTIONS.find((o) => EDU_LEVEL[o.value] === EDU_LEVEL[job.education])?.value ?? 'none', required: [...job.required], nice: [...job.nice], keywords: [...job.keywords], description: job.description || '' };
}

/** The description terms a CV must mention (at least half of them). */
export function descriptionNeed(description: string): { terms: string[]; need: number } {
  const terms = description.trim() ? descriptionTerms(description) : [];
  return { terms, need: Math.ceil(terms.length / 2) };
}

const indexCache = new WeakMap<Candidate, TextIndex>();
/** A candidate's searchable text (CV, skills, certifications, degree subject), built once per candidate. */
export function candidateIndex(c: Candidate): TextIndex {
  let idx = indexCache.get(c);
  if (!idx) {
    idx = buildIndex([c.cvText, c.parsed.skills.join(', '), c.parsed.certifications.join(', '), c.parsed.education.field].join('\n'));
    indexCache.set(c, idx);
  }
  return idx;
}

export function matchesFilter(c: Candidate, f: CandidateFilter): boolean {
  if (c.parsed.experienceYears < f.minExperience) return false;
  if (c.parsed.education.level < EDU_LEVEL[f.education]) return false;
  if (!f.required.length && !f.nice.length && !f.keywords.length && !f.description.trim()) return true;
  const idx = candidateIndex(c);
  const has = (skill: string) => matchSkill(idx, skill).kind === 'exact';
  if (!f.required.every(has)) return false;
  if (f.nice.length && !f.nice.some(has)) return false;
  if (!f.keywords.every((k) => termInText(idx, k))) return false;
  const { terms, need } = descriptionNeed(f.description);
  if (need && terms.filter((t) => termInText(idx, t)).length < need) return false;
  return true;
}
