// "New vacancy" tracking and closing-date helpers for the candidate portal.

// ---------------------------------------------------------------- new vacancies (candidate side)

/** A vacancy counts as "new" for this many days after it is announced, until the candidate opens it. */
export const NEW_JOB_DAYS = 7;
export const JOBS_SEEN_EVENT = 'tl-jobs-seen';

const seenKey = (userId?: number) => `tl_seen_jobs_${userId ?? 'anon'}`;
export function seenJobs(userId?: number): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(seenKey(userId)) || '[]')); } catch { return new Set(); }
}
export function markJobsSeen(userId: number | undefined, ids: string[]) {
  const s = seenJobs(userId);
  ids.forEach((id) => s.add(id));
  try { localStorage.setItem(seenKey(userId), JSON.stringify([...s])); } catch { /* ignore */ }
  window.dispatchEvent(new Event(JOBS_SEEN_EVENT));
}

/** DB timestamps are UTC ('YYYY-MM-DD HH:MM:SS'). */
export const utcDate = (s: string) => new Date(s.includes('T') ? s : s.replace(' ', 'T') + 'Z');

export function isNewJob(j: { id: string; published_at?: string | null; applied?: boolean }, seen: Set<string>): boolean {
  if (!j.published_at || j.applied || seen.has(j.id)) return false;
  return Date.now() - utcDate(j.published_at).getTime() < NEW_JOB_DAYS * 86400000;
}

/** Whole days left to apply (closing date is inclusive); null when there is no closing date. */
export function daysLeft(closing?: string | null): number | null {
  if (!closing) return null;
  const [y, m, d] = closing.split('-').map(Number);
  const end = new Date(y, m - 1, d, 23, 59, 59).getTime();
  return Math.max(0, Math.ceil((end - Date.now()) / 86400000) - 1);
}
