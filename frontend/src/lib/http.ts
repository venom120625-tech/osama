// Small authenticated fetch wrapper for the TalentLens backend (/api/*).
const TOKEN_KEY = 'talentlens_token';

export const getToken = (): string | null => {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
};
export const setToken = (t: string) => { try { localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } };
export const clearToken = () => { try { localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function messageFrom(body: any, status: number): string {
  const d = body?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d) && d.length) {
    const first = d[0];
    const field = Array.isArray(first.loc) ? first.loc[first.loc.length - 1] : '';
    return `${field ? field + ': ' : ''}${first.msg || 'Invalid input'}`;
  }
  return `Request failed (${status})`;
}

export async function http<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token && opts.auth !== false) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(path, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Make sure the backend is running.');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON */ }
  if (!res.ok) {
    if (res.status === 401 && opts.auth !== false && !path.startsWith('/api/auth/login')) window.dispatchEvent(new Event('tl-unauthorized'));
    throw new ApiError(res.status, messageFrom(data, res.status));
  }
  return data as T;
}

/** Best-effort status push to the applicant portal; never throws. */
export async function pushApplicationStatus(appId: number, status: string) {
  try { await http(`/api/portal/applications/${appId}/status`, { method: 'PUT', body: { status } }); } catch { /* offline is fine */ }
}
