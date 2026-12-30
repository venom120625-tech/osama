// Scorer v2 — a 0-100 six-axis merit score with a capped university preference bonus.
import { buildIndex, displayName, hasCanonical, canonicalOf, matchSkill, termInText, TAXONOMY } from './skills';
import { DEFAULT_UNIVERSITY_CRITERIA, UNIVERSITY_TIER_SCORE, universityTier } from './universities';
import { EDU_LABEL, EDU_LEVEL, type Candidate, type Job, type JobEntry, type ParsedCV, type ScoreKey, type ScoreOverrides, type ScoreResult } from './types';

export type Weights = Record<ScoreKey, number>;

/** Weightage for every post above Assistant Manager (and any title without a rank). */
export const WEIGHTS = { required: 40, experience: 20, nice: 10, education: 10, credentials: 10, keywords: 10 } as const;
/** Assistant Manager posts are not scored on experience: its 20% moves to required skills (+10), education (+5) and certifications & projects (+5). */
export const ASSISTANT_MANAGER_WEIGHTS: Weights = { required: 50, experience: 0, nice: 10, education: 15, credentials: 15, keywords: 10 };
export const PART_KEYS = Object.keys(WEIGHTS) as ScoreKey[];
export const MAX_UNIVERSITY_WEIGHT = 15;

const ASSISTANT_MANAGER = /\b(?:assistant|asst\.?)[\s-]*manager\b/i;
/** Experience counts towards the score for every post except Assistant Manager. */
export const scoresExperience = (jobTitle: string) => !ASSISTANT_MANAGER.test(jobTitle);
/** The weightage a post is scored with, chosen by its title. */
export const weightsFor = (jobTitle: string): Weights => ({ ...(scoresExperience(jobTitle) ? WEIGHTS : ASSISTANT_MANAGER_WEIGHTS) });

export const PART_LABELS: Record<ScoreKey, string> = {
  required: 'Required Skills',
  experience: 'Experience',
  nice: 'Nice-to-have Skills',
  education: 'Education',
  credentials: 'Certifications & Projects',
  keywords: 'Keywords',
};

const EDU_NAME = ['None', 'Intermediate / Diploma', 'Bachelor', 'Master', 'PhD'];

const STOP = new Set('the and for with that this from have has are was were will their they them our you your not but all any can may must should would could about also into over such than then when where which while who whom whose been being both each more most other some only own same very per via use used using work working experience years year strong good excellent ability able knowledge skills skill including include related relevant required preferred candidate candidates position post office government pakistan national authority management manager assistant deputy'.split(' '));

const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !STOP.has(w));

export function autoKeywords(description: string, exclude: string[]): string[] {
  const freq = new Map<string, number>();
  for (const t of tokens(description)) freq.set(t, (freq.get(t) || 0) + 1);
  const skip = new Set(exclude.flatMap((e) => tokens(e)));
  return [...freq.entries()]
    .filter(([w, c]) => c >= 2 && !skip.has(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 15)
    .map(([w]) => w);
}

/** The main terms of a free-text description (most frequent first), e.g. for filtering CVs by a post description. */
export function descriptionTerms(description: string, max = 15): string[] {
  const freq = new Map<string, number>();
  for (const t of tokens(description)) freq.set(t, (freq.get(t) || 0) + 1);
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, max).map(([w]) => w);
}

/** Whether a work-history entry counts as relevant to the post: its title shares a word with the post title, or it uses a required skill. */
export function isRelevantJob(j: JobEntry, job: Pick<Job, 'title' | 'required'>): boolean {
  const jt = buildIndex(j.title + ' ' + j.text);
  return tokens(j.title).some((t) => tokens(job.title).includes(t)) || job.required.some((s) => hasCanonical(jt, canonicalOf(s)) || termInText(jt, s));
}

/** The keywords a CV is checked for: the post's own, plus frequent terms of its description that are not skills already listed. */
export function jobKeywords(job: Pick<Job, 'keywords' | 'description' | 'required' | 'nice'>): string[] {
  return [...new Set([...job.keywords, ...autoKeywords(job.description, [...job.required, ...job.nice, ...job.keywords])].map((k) => k.toLowerCase()))];
}

export function gradeOf(total: number): ScoreResult['grade'] {
  return total >= 80 ? 'Excellent' : total >= 60 ? 'Good' : total >= 40 ? 'Partial' : 'Weak';
}

/** The weightage a post scores with: the one HR set for it, else the default for its title (experience stays 0 where it is not scored). */
export function postWeights(job: Pick<Job, 'title' | 'weights'>): Weights {
  if (!job.weights) return weightsFor(job.title);
  return { ...job.weights, ...(scoresExperience(job.title) ? {} : { experience: 0 }) };
}

/**
 * Weightages scaled to add up to exactly 100, keeping their proportions (e.g. 45/10/15/15/9 = 94 → 48/11/16/16/9).
 * Whole numbers by largest remainder; a weightage of 0 stays 0. All zeros are returned unchanged.
 */
export function scaleWeights(w: Weights): Weights {
  const sum = PART_KEYS.reduce((a, k) => a + w[k], 0);
  if (sum <= 0 || sum === 100) return { ...w };
  const exact = PART_KEYS.map((k) => (w[k] * 100) / sum);
  const out = Object.fromEntries(PART_KEYS.map((k, i) => [k, Math.floor(exact[i])])) as Weights;
  const byRemainder = PART_KEYS.map((_, i) => i).sort((a, b) => (exact[b] % 1) - (exact[a] % 1) || a - b);
  for (let left = 100 - PART_KEYS.reduce((a, k) => a + out[k], 0), j = 0; left > 0; left--, j++) out[PART_KEYS[byRemainder[j]]]++;
  return out;
}

export function score(cvText: string, parsed: ParsedCV, job: Job): ScoreResult {
  const idx = buildIndex(cvText);
  const titleTokens = tokens(job.title);
  const expScored = scoresExperience(job.title);
  const weights = postWeights(job);

  // required skills
  const matchedRequired: string[] = [];
  const relatedRequired: { skill: string; via: string }[] = [];
  const missingRequired: string[] = [];
  let reqCredit = 0;
  for (const s of job.required) {
    const m = matchSkill(idx, s);
    if (m.kind === 'exact') { matchedRequired.push(displayName(s)); reqCredit += 1; }
    else if (m.kind === 'related') { relatedRequired.push({ skill: displayName(s), via: m.via || '' }); reqCredit += 0.5; }
    else missingRequired.push(displayName(s));
  }
  const reqPct = job.required.length ? reqCredit / job.required.length : 0;

  // nice-to-have
  const matchedNice: string[] = [];
  let niceCredit = 0;
  for (const s of job.nice) {
    const m = matchSkill(idx, s);
    if (m.kind === 'exact') { matchedNice.push(displayName(s)); niceCredit += 1; }
    else if (m.kind === 'related') niceCredit += 0.5;
  }
  const nicePct = job.nice.length ? niceCredit / job.nice.length : 0;

  // experience = 70% years vs minimum + 30% relevance
  const years = parsed.experienceYears;
  const yearsPct = job.minExperience > 0 ? Math.min(1, years / job.minExperience) : 1;
  let expRelevance = 0.6;
  if (parsed.jobs.length) {
    const total = parsed.jobs.reduce((a, j) => a + j.months, 0) || 1;
    let rel = 0;
    for (const j of parsed.jobs) {
      if (isRelevantJob(j, job)) rel += j.months;
    }
    expRelevance = rel / total;
  }
  const expPct = 0.7 * yearsPct + 0.3 * expRelevance;

  // education
  const have = parsed.education.level;
  const need = EDU_LEVEL[job.education];
  let eduPct: number;
  if (need === 0) eduPct = 1;
  else if (have >= need) {
    const fieldIdx = buildIndex(parsed.education.field);
    const jobText = job.title + ' ' + job.required.join(' ') + ' ' + job.description;
    const relevant = !parsed.education.field || tokens(parsed.education.field).some((t) => tokens(jobText).includes(t)) || job.required.some((s) => termInText(fieldIdx, s)) || /engineer|computer|information|technology|science|data|software/i.test(parsed.education.field) && /engineer|technology|data|software|ai|iot|gis|digital/i.test(jobText);
    eduPct = relevant ? 1 : 0.9;
  } else eduPct = (have / need) * 0.6;


  // certifications & projects
  const skillHit = (t: string) => {
    const ti = buildIndex(t);
    return [...job.required, ...job.nice].some((s) => hasCanonical(ti, canonicalOf(s)) || termInText(ti, s)) || titleTokens.some((w) => termInText(ti, w));
  };
  const relevantCerts = parsed.certifications.filter(skillHit);
  const relevantProjects = parsed.projects.filter(skillHit);
  const credPct = Math.min(1, relevantCerts.length * 0.35 + relevantProjects.length * 0.2 + (parsed.certifications.length ? 0.1 : 0) + (parsed.projects.length ? 0.1 : 0));

  // keywords
  const kws = jobKeywords(job);
  const matchedKeywords = kws.filter((k) => termInText(idx, k));
  const kwPct = kws.length ? matchedKeywords.length / kws.length : 0;

  const universityCriteria = job.universityCriteria || DEFAULT_UNIVERSITY_CRITERIA;
  const tier = universityTier(parsed.education.institution, universityCriteria);
  const universityWeight = Math.max(0, Math.min(MAX_UNIVERSITY_WEIGHT, universityCriteria.weight));
  const university: ScoreResult['university'] = { pct: UNIVERSITY_TIER_SCORE[tier], weight: universityWeight, label: 'University', tier };
  const pcts: Weights = { required: reqPct, experience: expScored ? expPct : 0, nice: nicePct, education: eduPct, credentials: credPct, keywords: kwPct };
  const parts = {} as ScoreResult['parts'];
  let total = 0;
  PART_KEYS.forEach((k) => {
    parts[k] = { pct: Math.round(pcts[k] * 100), weight: weights[k], label: PART_LABELS[k] };
    total += pcts[k] * weights[k];
  });
  if (!expScored) parts.experience.excluded = true;
  total = combineUniversity(total, university);

  const criticalMissing = missingRequired.slice(0, Math.max(0, Math.ceil(job.required.length * 0.5))).slice(0, 4);

  const strengths: string[] = [];
  const weaknesses: string[] = [];
  if (matchedRequired.length) strengths.push(`Matches ${matchedRequired.length}/${job.required.length} required skills (${matchedRequired.slice(0, 4).join(', ')})`);
  if (relatedRequired.length) strengths.push(`Adjacent skills: ${relatedRequired.slice(0, 3).map((r) => `${r.via} for ${r.skill}`).join(', ')}`);
  if (expScored && job.minExperience > 0 && years >= job.minExperience) strengths.push(`${years} yrs experience meets the ${job.minExperience}-yr minimum`);
  if (expScored && expRelevance >= 0.7 && parsed.jobs.length) strengths.push('Work history is closely relevant to the role');
  if (need > 0 && have >= need) strengths.push(`${parsed.education.label || EDU_NAME[have]} degree meets the education bar`);
  if (relevantCerts.length) strengths.push(`${relevantCerts.length} relevant certification(s)`);
  if (matchedNice.length) strengths.push(`Nice-to-have: ${matchedNice.slice(0, 3).join(', ')}`);
  if (parsed.kpis.length) strengths.push('Quantified achievements on the CV');
  if (missingRequired.length) weaknesses.push(`Missing required: ${missingRequired.slice(0, 4).join(', ')}`);
  if (expScored && job.minExperience > 0 && years < job.minExperience) weaknesses.push(`${years} yrs is below the ${job.minExperience}-yr minimum`);
  if (need > 0 && have < need) weaknesses.push(`Education below required ${EDU_LABEL[job.education] ?? job.education} level`);
  if (expScored && parsed.jobs.length && expRelevance < 0.4) weaknesses.push('Little of the work history is relevant to this role');
  if (!parsed.certifications.length) weaknesses.push('No certifications listed');
  if (kws.length && kwPct < 0.3) weaknesses.push('Few job keywords appear in the CV');
  if (!parsed.email && !parsed.phone) weaknesses.push('No contact details found');

  return {
    total,
    grade: gradeOf(total),
    parts,
    university,
    matchedRequired,
    relatedRequired,
    missingRequired,
    criticalMissing,
    matchedNice,
    matchedKeywords,
    totalKeywords: kws.length,
    experienceYears: years,
    minExperience: job.minExperience,
    expRelevance: Math.round(expRelevance * 100) / 100,
    educationLabel: parsed.education.label ? `${parsed.education.label}${parsed.education.field ? ' in ' + parsed.education.field : ''}` : 'Not detected',
    relevantCerts,
    relevantProjects,
    strengths: strengths.slice(0, 6),
    weaknesses: weaknesses.slice(0, 6),
  };
}

/** Each criterion's weightage × score, as entered (weightages that don't add up to 100 are not rescaled). */
const totalOf = (parts: ScoreResult['parts']) => PART_KEYS.reduce((a, k) => a + (parts[k].weight * parts[k].pct) / 100, 0);

function combineUniversity(baseTotal: number, university: ScoreResult['university']): number {
  const weight = Math.max(0, Math.min(MAX_UNIVERSITY_WEIGHT, university.weight));
  const bonus = (Math.max(0, university.pct - 50) / 50) * weight;
  return Math.min(100, Math.round(baseTotal + bonus));
}

/**
 * Put HR's manual weightage / score edits on top of a result and recalculate the total and grade.
 * A criterion the post does not score (experience for Assistant Manager) ignores edits and stays at 0.
 */
export function applyOverrides(base: ScoreResult, manual: ScoreOverrides | undefined): ScoreResult {
  if (!manual || !Object.keys(manual).length) return base;
  const parts = { ...base.parts };
  for (const k of PART_KEYS) {
    const m = manual[k];
    if (m && !parts[k].excluded) parts[k] = { ...parts[k], weight: m.weight ?? parts[k].weight, pct: m.pct ?? parts[k].pct };
  }
  const total = combineUniversity(totalOf(parts), base.university);
  return { ...base, parts, total, grade: gradeOf(total) };
}

export function summarize(c: Pick<Candidate, 'parsed'>, job: Job, r: ScoreResult): string {
  const p = c.parsed;
  const bits: string[] = [];
  bits.push(`${p.name} ${p.experienceYears ? `brings about ${p.experienceYears} year(s) of experience` : 'has no clearly stated work experience'}${p.latestRole ? `, most recently as ${p.latestRole}` : ''}.`);
  bits.push(`Against the ${job.title} requirements they cover ${r.matchedRequired.length} of ${job.required.length} required skills${r.relatedRequired.length ? ` and show ${r.relatedRequired.length} adjacent one(s)` : ''}.`);
  if (r.missingRequired.length) bits.push(`Gaps: ${r.missingRequired.slice(0, 3).join(', ')}.`);
  const rec = r.total >= 80 ? 'Strongly recommended for shortlisting.' : r.total >= 60 ? 'Recommended for a screening interview.' : r.total >= 40 ? 'Borderline — consider only if the pool is thin.' : 'Not recommended for this post.';
  return `${bits.join(' ')} Overall ${r.total}/100 (${r.grade}). ${rec}`;
}

export const Scorer = { score, summarize, gradeOf, autoKeywords, WEIGHTS };

// re-export for tests
export { TAXONOMY };
