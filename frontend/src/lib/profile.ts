// The candidate profile (filled in once, reused for every application) and the eligibility check before applying.
import { useEffect, useState } from 'react';
import type { ApplicantForm } from './applicantForm';
import { getToken, http } from './http';

export interface ProfileDoc { id: number; doc_type: string; label: string; file_name: string; mime: string; size: number; uploaded_at: string }

/**
 * Limits on this candidate's uploads; they depend on when the candidate signed up. max_bytes: any one file (CV or
 * document); max_docs: supporting documents per profile or application, or null when no count is shown.
 */
/** max_bytes: the CV; doc_max_bytes: each supporting document; max_total_bytes: all supporting documents together (null: no limit). */
export interface UploadLimits { max_bytes: number; max_docs: number | null; doc_max_bytes?: number; max_total_bytes?: number | null }

export interface Profile {
  exists: boolean;
  form: ApplicantForm;
  completed: boolean;
  missing: string[];
  experience_years: number;
  has_cv_text: boolean;
  updated_at: string | null;
  documents: ProfileDoc[];
}

export interface Eligibility {
  profile_complete: boolean;
  missing_profile: string[];
  checks: { label: string; ok: boolean; detail: string }[];
  already_applied: boolean;
  eligible: boolean;
}

export const PROFILE_EVENT = 'tl-profile-changed';
const changed = <T,>(p: Promise<T>) => p.then((r) => { window.dispatchEvent(new Event(PROFILE_EVENT)); return r; });

export const ProfileApi = {
  get: () => http<Profile>('/api/profile'),
  save: (form: ApplicantForm) => changed(http<Profile>('/api/profile', { method: 'PUT', body: { form } })),
  upload: (doc_type: string, file_name: string, data: string, cv_text?: string) =>
    changed(http<{ id: number }>('/api/profile/documents', { method: 'POST', body: { doc_type, file_name, data, ...(cv_text !== undefined ? { cv_text } : {}) } })),
  file: (id: number) => http<{ file_name: string; file_data: string }>(`/api/profile/documents/${id}`),
  remove: (id: number) => changed(http(`/api/profile/documents/${id}`, { method: 'DELETE' })),
  eligibility: (postId: string | number) => http<Eligibility>(`/api/portal/posts/${postId}/eligibility`),
  apply: (postId: string | number) =>
    http<{ id: number }>('/api/portal/applications', { method: 'POST', body: { post_id: Number(postId), declaration: true } }),
  limits: () => http<UploadLimits>('/api/profile/upload-limits'),
};

const limitsBySession = new Map<string, Promise<UploadLimits>>(); // by sign-in token: the limits belong to the candidate

/** This candidate's upload limits, or null while they load (the server checks every upload either way). */
export function useUploadLimits(): UploadLimits | null {
  const [limits, setLimits] = useState<UploadLimits | null>(null);
  useEffect(() => {
    const key = getToken() || '';
    let req = limitsBySession.get(key);
    if (!req) {
      req = ProfileApi.limits();
      limitsBySession.set(key, req);
      req.catch(() => limitsBySession.delete(key));
    }
    let live = true;
    req.then((l) => { if (live) setLimits(l); }, () => { /* no limits shown; uploads are still checked */ });
    return () => { live = false; };
  }, []);
  return limits;
}
