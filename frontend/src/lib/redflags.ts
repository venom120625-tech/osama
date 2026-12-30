// Deterministic CV red-flag checks and the client for the LLM deep evaluation.
import { http } from './http';
import { unionMonths } from './parser';
import type { AiEvaluation, Candidate, Job, ParsedCV } from './types';

export type FlagSeverity = 'high' | 'medium' | 'low';
export interface RedFlag { kind: 'gap' | 'overlap' | 'hopping' | 'claim' | 'contact' | 'thin'; severity: FlagSeverity; detail: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (m: number) => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;
const dur = (m: number) => (m >= 12 ? `${(m / 12).toFixed(1).replace(/\.0$/, '')} yrs` : `${m} months`);
const nowMonth = () => new Date().getFullYear() * 12 + new Date().getMonth();

const GAP_MONTHS = 6;
const SHORT_STINT = 12;

/** Rule-based checks on the parsed work history and contact details. Works offline and never calls the AI. */
export function detectRedFlags(p: ParsedCV, cvText: string, now = nowMonth()): RedFlag[] {
  const flags: RedFlag[] = [];
  const jobs = [...p.jobs].sort((a, b) => a.start - b.start);

  // employment gaps between the covered periods (overlapping roles are merged first)
  let coveredTo = -1;
  for (const j of jobs) {
    if (coveredTo >= 0 && j.start - coveredTo > GAP_MONTHS) {
      const gap = j.start - coveredTo;
      flags.push({ kind: 'gap', severity: gap > 18 ? 'high' : 'medium', detail: `${dur(gap)} employment gap (${label(coveredTo)} – ${label(j.start)})` });
    }
    coveredTo = Math.max(coveredTo, j.end);
  }
  if (jobs.length && !jobs.some((j) => j.current) && now - coveredTo > GAP_MONTHS) {
    flags.push({ kind: 'gap', severity: now - coveredTo > 18 ? 'high' : 'medium', detail: `Not working for ${dur(now - coveredTo)} (last role ended ${label(coveredTo)})` });
  }

  // concurrent full roles
  for (let i = 0; i < jobs.length; i++) {
    for (let k = i + 1; k < jobs.length; k++) {
      const overlap = Math.min(jobs[i].end, jobs[k].end) - jobs[k].start;
      if (overlap > 3) flags.push({ kind: 'overlap', severity: 'low', detail: `"${jobs[i].title}" and "${jobs[k].title}" overlap by ${dur(overlap)} — confirm whether one was part-time` });
    }
  }

  // job-hopping
  const short = jobs.filter((j) => !j.current && j.months < SHORT_STINT);
  if (short.length >= 3 || (jobs.length >= 3 && short.length / jobs.length >= 0.6)) {
    const avg = Math.round(jobs.reduce((a, j) => a + j.months, 0) / jobs.length);
    flags.push({ kind: 'hopping', severity: 'medium', detail: `${short.length} of ${jobs.length} roles lasted under a year (average tenure ${dur(avg)})` });
  }

  // stated experience vs what the dates support
  const claim = cvText.match(/(\d{1,2})\s*\+?\s*(?:years?|yrs?)\s+(?:of\s+)?(?:professional\s+|work\s+|industry\s+|relevant\s+)?experience/i);
  if (claim && jobs.length) {
    const claimed = +claim[1];
    const actual = unionMonths(jobs) / 12;
    if (claimed - actual >= 2) flags.push({ kind: 'claim', severity: claimed - actual >= 4 ? 'high' : 'medium', detail: `States ${claim[0].includes('+') ? claimed + '+' : claimed} years of experience, but the dated roles cover about ${actual.toFixed(1)} years` });
  }

  if (!p.email && !p.phone) flags.push({ kind: 'contact', severity: 'medium', detail: 'No email or phone number found' });
  if (!jobs.length && cvText.length > 400) flags.push({ kind: 'thin', severity: 'low', detail: 'No dated work history could be read — verify experience in the interview' });

  const rank = { high: 0, medium: 1, low: 2 };
  return flags.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

/** Fingerprint of the job fields the evaluation depends on; a mismatch means the result is stale. */
export const jobSig = (j: Job) => [j.title, j.minExperience, j.education, j.required.join('|'), j.nice.join('|'), j.description.length].join('~');

export async function runAiEvaluation(job: Job, c: Candidate): Promise<AiEvaluation> {
  const flags = detectRedFlags(c.parsed, c.cvText).map((f) => f.detail);
  const res = await http<Omit<AiEvaluation, 'jobSig'>>('/api/assistant/evaluate', {
    method: 'POST',
    body: {
      job: { title: job.title, minExperience: job.minExperience, required: job.required, nice: job.nice, education: job.education, description: job.description.slice(0, 8000) },
      name: c.parsed.name,
      cv_text: c.cvText,
      score: c.result.total,
      red_flags: flags,
    },
  });
  return { ...res, jobSig: jobSig(job) };
}
