export type Stage = 'new' | 'shortlisted' | 'interview' | 'offer' | 'hired' | 'hold' | 'rejected';

export const STAGES: Stage[] = ['new', 'shortlisted', 'interview', 'offer', 'hired', 'hold', 'rejected'];
export const SHORTLIST_STAGES: Stage[] = ['shortlisted', 'interview', 'offer', 'hired'];

export type EduReq = 'none' | 'fsc' | 'fa' | 'dae' | 'bsc' | 'ba' | 'bachelor' | 'master' | 'phd';

/** A post's education requirement is a minimum level: F.Sc, FA and DAE are intermediate (12-year), B.Sc and BA bachelor.
 * The candidate profile has one "Intermediate (FA, FSc, ICS)" choice, so F.Sc and FA are not told apart. */
export const EDU_LEVEL: Record<EduReq, number> = { none: 0, fsc: 1, fa: 1, dae: 1, bsc: 2, ba: 2, bachelor: 2, master: 3, phd: 4 };
export const EDU_LABEL: Record<EduReq, string> = { none: 'None', fsc: 'F.Sc', fa: 'FA', dae: 'DAE', bsc: 'B.Sc', ba: 'BA', bachelor: 'BS', master: 'Master', phd: 'PhD' };
/** "The post asks for …" */
export const EDU_NEED_TEXT: Record<EduReq, string> = { none: 'no degree', fsc: 'F.Sc (or equivalent)', fa: 'FA (or equivalent)', dae: 'a DAE diploma', bsc: 'a B.Sc degree', ba: 'a BA degree', bachelor: 'a BS degree', master: "a Master's degree", phd: 'a PhD' };
export const EDU_REQS = Object.keys(EDU_LEVEL) as EduReq[];
export const isEduReq = (v: unknown): v is EduReq => typeof v === 'string' && v in EDU_LEVEL;

export interface UniversityCriteria {
  international?: string[];
  national?: string[];
  /** Older post criteria used one un-tiered list; retained for saved posts. */
  universities?: string[];
  weight: number;
}

export type UniversityTier = 'international' | 'top_national' | 'recognized' | 'unlisted' | 'not_detected' | 'legacy_selected';

export interface JobEntry {
  title: string;
  company: string;
  start: number; // month index (year*12+month)
  end: number;
  current: boolean;
  months: number;
  text: string;
}

export interface EducationInfo {
  level: number; // 0 none, 1 diploma, 2 bachelor, 3 master, 4 phd
  label: string;
  field: string;
  institution: string;
  year: number | null;
}

export interface ParsedCV {
  parserVersion: string;
  name: string;
  email: string;
  phone: string;
  linkedin: string;
  github: string;
  portfolio: string;
  fatherName: string;
  cnic: string;
  dob: string;
  age: number | null;
  domicile: string;
  address: string;
  jobs: JobEntry[];
  experienceYears: number;
  latestRole: string;
  education: EducationInfo;
  certifications: string[];
  projects: string[];
  languages: string[];
  skills: string[];
  kpis: string[];
}

export interface Job {
  id: string;
  title: string;
  minExperience: number;
  required: string[];
  nice: string[];
  education: EduReq;
  keywords: string[];
  description: string;
  closingDate?: string | null;
  createdAt: number;
  candidates: Candidate[];
  // set when the job mirrors a post of a job advertisement on the server (id === String(postId))
  postId?: number;
  advertisementId?: number;
  adTitle?: string;
  packageEquivalent?: string;
  vacancies?: number;
  isActive?: boolean;
  serverUpdatedAt?: string;
  /** Scoring weightage HR set for every applicant of this post (Candidates page → Criteria); none: the default for its title. */
  weights?: Record<ScoreKey, number> | null;
  /** Institution tiers add a capped preference bonus to the regular six-axis score. */
  universityCriteria?: UniversityCriteria | null;
}

export interface Note {
  id: string;
  text: string;
  at: number;
}

export type ScoreKey = 'required' | 'experience' | 'nice' | 'education' | 'credentials' | 'keywords';

export interface ScorePart {
  pct: number;
  weight: number;
  label: string;
  excluded?: boolean; // not scored for this post (experience for Assistant Manager): weightage and score stay 0
}

/** HR's manual weightage / score edits per criterion; kept when the CV is re-scored. */
export type ScoreOverrides = Partial<Record<ScoreKey, { weight?: number; pct?: number }>>;

export interface ScoreResult {
  total: number;
  grade: 'Excellent' | 'Good' | 'Partial' | 'Weak';
  parts: Record<ScoreKey, ScorePart>;
  university: ScorePart & { tier: UniversityTier };
  matchedRequired: string[];
  relatedRequired: { skill: string; via: string }[];
  missingRequired: string[];
  criticalMissing: string[];
  matchedNice: string[];
  matchedKeywords: string[];
  totalKeywords: number;
  experienceYears: number;
  minExperience: number;
  expRelevance: number;
  educationLabel: string;
  relevantCerts: string[];
  relevantProjects: string[];
  strengths: string[];
  weaknesses: string[];
}

export type Verdict = 'strong_yes' | 'yes' | 'maybe' | 'no';
export type EvidenceCheck = 'verified' | 'paraphrased' | 'unverified' | 'none';

/** LLM deep evaluation (POST /api/assistant/evaluate); every quote is checked against the CV server-side. */
export interface AiEvaluation {
  verdict: Verdict;
  confidence: number;
  summary: string;
  requirements: { requirement: string; status: 'met' | 'partial' | 'not_met'; evidence: string; evidence_check: EvidenceCheck }[];
  strengths: string[];
  concerns: string[];
  questions: { question: string; purpose: string; listen_for: string }[];
  groundedness: number; // % of cited quotes found verbatim in the CV
  model: string;
  generated_at: number;
  jobSig: string; // job requirements fingerprint at evaluation time, to detect stale results
}

export interface RatingRow { id: string; label: string; score: number } // score 0-5 (0 = not rated)

import type { ApplicantForm } from './applicantForm';

export interface Candidate {
  id: string;
  fileName: string;
  addedAt: number;
  stage: Stage;
  referredBy: string;
  rating: { technical: number; communication: number; culture: number };
  ratings?: RatingRow[]; // editable interview criteria; the first three mirror `rating` for older views
  notes: Note[];
  cvText: string;
  parsed: ParsedCV;
  result: ScoreResult;
  manual?: ScoreOverrides; // applied on top of every automatic re-score
  summary: string;
  dbId?: number;
  appId?: number; // linked applicant-portal application
  form?: ApplicantForm; // application form submitted by the applicant
  photo?: string; // passport-size photograph (JPEG data URL)
  aiEval?: AiEvaluation;
}

export interface Store {
  jobs: Job[];
  activeJobId: string | null;
}
