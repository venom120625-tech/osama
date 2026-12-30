// Job advertisements and their posts (server is the source of truth: nothing about posts or dates is hard-coded).
import { getToken, http } from './http';
import type { EduReq, ScoreKey, UniversityCriteria } from './types';

export type AdStatus = 'draft' | 'active' | 'closed';
/** What candidates experience: drafts are hidden, 'scheduled' opens on the announcement date, past the closing date it is 'closed'. */
export type EffectiveStatus = 'draft' | 'scheduled' | 'open' | 'closed';

export interface PostCriteria {
  minExperience: number;
  required: string[];
  nice: string[];
  education: EduReq;
  keywords: string[];
  /** accepted degree subjects; empty: any subject. Applicants with none of them cannot apply */
  degreeSubjects?: string[];
  description: string;
  /** set from the Candidates page → Criteria; none: the default weightage for the post's title */
  weights?: Record<ScoreKey, number> | null;
  universityCriteria?: UniversityCriteria | null;
}

export interface Post {
  id: number;
  advertisement_id: number;
  post_name: string;
  package_equivalent: string;
  number_of_vacancies: number;
  is_active: boolean;
  criteria: PostCriteria;
  required_documents: string[];
  wing_id: number | null; // the wing whose Executive Director reviews this post
  created_at: string;
  updated_at: string;
  applications?: number; // HR listing
  applied?: boolean; // candidate listing
}

export interface Advertisement {
  id: number;
  title: string;
  reference_no: string;
  announcement_date: string; // yyyy-mm-dd
  closing_date: string;
  description: string;
  status: AdStatus;
  effective_status: EffectiveStatus;
  created_at: string;
  updated_at: string;
  posts: Post[];
}

export type AdInput = Pick<Advertisement, 'title' | 'reference_no' | 'announcement_date' | 'closing_date' | 'description' | 'status'>;
export type PostInput = Pick<Post, 'post_name' | 'package_equivalent' | 'number_of_vacancies' | 'is_active' | 'criteria' | 'required_documents'> & { wing_id?: number | null };

export interface PostStats {
  advertisement_id: number;
  ad_title: string;
  post_id: number;
  post_name: string;
  vacancies: number;
  total: number;
  shortlisted: number;
  unscored: number;
  by_status: Record<string, number>;
  avg_score: number | null;
  max_score: number | null;
}

export const DOC_LABELS: Record<string, string> = {
  photo: 'Passport-size photograph',
  cnic: 'CNIC copy',
  degree: 'Degree / certificate',
  transcript: 'Transcript',
  experience: 'Experience letter',
  domicile: 'Domicile',
  other: 'Other',
};
export const DEFAULT_REQUIRED_DOCS = ['photo'];

export const emptyCriteria = (): PostCriteria => ({ minExperience: 0, required: [], nice: [], education: 'none', keywords: [], degreeSubjects: [], description: '' });

export const Ads = {
  list: () => http<Advertisement[]>('/api/advertisements'),
  create: (body: AdInput) => http<Advertisement>('/api/advertisements', { method: 'POST', body }),
  update: (id: number, body: AdInput) => http<Advertisement>(`/api/advertisements/${id}`, { method: 'PUT', body }),
  remove: (id: number) => http(`/api/advertisements/${id}`, { method: 'DELETE' }),
  addPost: (adId: number, body: PostInput) => http<Post>(`/api/advertisements/${adId}/posts`, { method: 'POST', body }),
  updatePost: (id: number, body: PostInput) => http<Post>(`/api/posts/${id}`, { method: 'PUT', body }),
  setPostActive: (id: number, is_active: boolean) => http(`/api/posts/${id}/active`, { method: 'PUT', body: { is_active } }),
  removePost: (id: number) => http(`/api/posts/${id}`, { method: 'DELETE' }),
  stats: () => http<{ posts: PostStats[]; total: number; shortlisted: number }>('/api/portal/stats'),
  /** Candidates: advertisements open right now, with their active posts. */
  open: () => http<Advertisement[]>('/api/portal/advertisements'),
};

export const STATUS_STYLE: Record<EffectiveStatus, string> = {
  draft: 'bg-slate-700/60 text-slate-200',
  scheduled: 'bg-sky-500/15 text-sky-300',
  open: 'bg-emerald-500/15 text-emerald-300',
  closed: 'bg-rose-500/15 text-rose-300',
};
export const STATUS_LABEL: Record<EffectiveStatus, string> = { draft: 'Draft', scheduled: 'Scheduled', open: 'Open', closed: 'Closed' };

/** Download an authenticated file (e.g. the Excel export) and hand it to the browser. */
export async function downloadFile(path: string, fallbackName: string) {
  const token = getToken();
  const res = await fetch(path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try { msg = (await res.json()).detail || msg; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const exportShortlisted = (q: { advertisement_id?: number; post_id?: number; all_stages?: boolean } = {}) => {
  const qs = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => [k, String(v)])).toString();
  return downloadFile(`/api/portal/export/shortlisted.xlsx${qs ? `?${qs}` : ''}`, 'shortlisted_candidates.xlsx');
};

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** yyyy-mm-dd -> "22 Sep 2026" */
export const fmtIsoDay = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return y && m && d ? `${String(d).padStart(2, '0')} ${MON[m - 1]} ${y}` : iso;
};
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
