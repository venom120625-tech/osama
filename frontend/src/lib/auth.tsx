import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { clearToken, getToken, http, setToken } from './http';
import { limitToListedPosts } from './store';

/** ed: Executive Director, who works only with the posts of their own wing. */
export type Role = 'admin' | 'hr' | 'ed' | 'candidate';

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  role: Role;
  is_active: boolean;
  created_at: string;
  last_login: string | null;
  wing_id: number | null;
  designation: string;
}

interface AuthCtx {
  user: AuthUser | null;
  loading: boolean;
  /** portal: which sign-in page is used; the server refuses accounts that belong on the other one. */
  login: (email: string, password: string, portal?: Portal) => Promise<AuthUser>;
  /** Emails a 6-digit sign-up code; resolves with the seconds until another can be requested and who the email is from. */
  sendSignupCode: (email: string) => Promise<{ resendIn: number; senderName: string; sender: string }>;
  register: (full_name: string, email: string, password: string, code: string) => Promise<AuthUser>;
  /** Forgotten password: emails a 6-digit reset code to a candidate account; resolves with the seconds until another can be requested. */
  sendResetCode: (email: string) => Promise<{ resendIn: number }>;
  /** Sets a new password using the emailed reset code, then signs the candidate in. */
  resetPassword: (email: string, code: string, new_password: string) => Promise<AuthUser>;
  /** Signs in (or signs up as a candidate) with a Google Identity Services ID token. */
  loginWithGoogle: (credential: string, portal?: Portal) => Promise<AuthUser>;
  logout: () => void;
}

const Ctx = createContext<AuthCtx | null>(null);

/** Candidates sign in at /login; HR and administrators at the separate staff page. */
export type Portal = 'candidate' | 'staff';
export const STAFF_LOGIN = '/admin/login';

export const homeFor = (role: Role) => (role === 'candidate' ? '/portal' : '/hiring');
export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrator', hr: 'HR Officer', ed: 'Executive Director', candidate: 'Candidate' };
export const STAFF_ROLES: Role[] = ['admin', 'hr', 'ed'];

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUserState] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(!!getToken());
  // before any page renders for this user, so an Executive Director never sees other wings' posts kept on this browser
  const setUser = useCallback((u: AuthUser | null) => { limitToListedPosts(u?.role === 'ed'); setUserState(u); }, []);

  const logout = useCallback(() => { clearToken(); setUser(null); }, [setUser]);

  useEffect(() => {
    if (!getToken()) return;
    http<AuthUser>('/api/auth/me')
      .then(setUser)
      .catch(() => clearToken())
      .finally(() => setLoading(false));
  }, [setUser]);

  useEffect(() => {
    window.addEventListener('tl-unauthorized', logout);
    return () => window.removeEventListener('tl-unauthorized', logout);
  }, [logout]);

  const finish = (r: { token: string; user: AuthUser }) => { setToken(r.token); setUser(r.user); return r.user; };

  const value: AuthCtx = {
    user,
    loading,
    logout,
    login: async (email, password, portal) => finish(await http('/api/auth/login', { method: 'POST', body: { email, password, portal }, auth: false })),
    loginWithGoogle: async (credential, portal) => finish(await http('/api/auth/google', { method: 'POST', body: { credential, portal }, auth: false })),
    sendSignupCode: async (email) => {
      const r = await http<{ resend_in: number; sender_name?: string; sender?: string }>('/api/auth/register/send-code', { method: 'POST', body: { email }, auth: false });
      return { resendIn: r.resend_in, senderName: r.sender_name || 'NDMA', sender: r.sender || '' };
    },
    register: async (full_name, email, password, code) => finish(await http('/api/auth/register', { method: 'POST', body: { full_name, email, password, code }, auth: false })),
    sendResetCode: async (email) => {
      const r = await http<{ resend_in: number }>('/api/auth/password-reset/send-code', { method: 'POST', body: { email }, auth: false });
      return { resendIn: r.resend_in };
    },
    resetPassword: async (email, code, new_password) => finish(await http('/api/auth/password-reset', { method: 'POST', body: { email, code, new_password }, auth: false })),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
};

export const useAuth = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside AuthProvider');
  return c;
};
