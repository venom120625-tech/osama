import React, { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { AuthShell, Field, inputCls } from '../components/AuthShell';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { AuthUser, homeFor, STAFF_LOGIN, useAuth, type Portal } from '../lib/auth';

/** Email + password sign-in; the server refuses accounts that belong on the other portal's page. */
const SignInForm: React.FC<{ portal: Portal; onError: (msg: string) => void; finish: (signIn: () => Promise<AuthUser>) => Promise<void>; busy: boolean; error: string }> = ({ portal, onError, finish, busy, error }) => {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    onError('');
    await finish(() => login(email, password, portal));
  };
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <Field label="Email">
        <input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} placeholder={portal === 'staff' ? 'name@ndma.gov.pk' : 'you@example.com'} />
      </Field>
      <Field label="Password">
        <div className="relative">
          <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-12`} placeholder="Enter your password" />
          <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute inset-y-0 right-0 px-4 text-slate-400 hover:text-white">
            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        </div>
      </Field>
      {portal === 'candidate' && (
        <div className="-mt-2 text-right">
          <Link to="/forgot-password" state={{ email }} className="text-xs text-brand-300 font-semibold hover:underline">Forgot password?</Link>
        </div>
      )}
      {error && <div role="alert" className="text-sm rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 px-3 py-2">{error}</div>}
      <button disabled={busy || !email || !password} className="w-full btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
};

function useSignIn(home: string) {
  const navigate = useNavigate();
  const loc = useLocation();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const finish = async (signIn: () => Promise<AuthUser>) => {
    setBusy(true);
    try {
      const u = await signIn();
      const from = (loc.state as any)?.from as string | undefined;
      navigate(from && from !== home ? from : homeFor(u.role), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setBusy(false);
    }
  };
  return { error, setError, busy, finish };
}

/** Candidates: the public sign-in page. */
export const LoginPage: React.FC = () => {
  const { user, loginWithGoogle } = useAuth();
  const loc = useLocation();
  const { error, setError, busy, finish } = useSignIn('/login');
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  return (
    <AuthShell
      title="Candidate Application Portal"
      subtitle="Sign in to apply for NDMA job opportunities and track your applications."
      background="/ndma-background.jpg"
    >
      <SignInForm portal="candidate" onError={setError} finish={finish} busy={busy} error={error} />
      {/* <div className="mt-4">
        <GoogleSignInButton text="signin_with" onCredential={(cred) => { setError(''); finish(() => loginWithGoogle(cred, 'candidate')); }} onError={setError} />
      </div> */}
      <p className="text-sm text-slate-400 text-center mt-6">
        Looking for a job? <Link to="/register" className="text-brand-300 font-semibold hover:underline">Create a candidate account</Link>
      </p>
      {/* deliberately low-key: the staff sign-in is for NDMA HR officers and administrators only */}
      <p className="text-center mt-5">
        <Link to={STAFF_LOGIN} state={loc.state} aria-label="NDMA staff sign-in" className="inline-block px-3 py-1 text-sm leading-none text-slate-500 hover:text-slate-300">.</Link>
      </p>
    </AuthShell>
  );
};

/** HR officers and administrators: a separate page with no sign-up and no Google button. */
export const StaffLoginPage: React.FC = () => {
  const { user } = useAuth();
  const { error, setError, busy, finish } = useSignIn(STAFF_LOGIN);
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  return (
    <AuthShell
      title="Staff Sign-in"
      subtitle="For NDMA HR officers and administrators. Accounts are created by an administrator."
      background="/ndma-background.jpg"
      eyebrow={<div className="mb-3 inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-full px-2.5 py-1"><ShieldCheck className="w-3.5 h-3.5" />Authorised staff only</div>}
    >
      <SignInForm portal="staff" onError={setError} finish={finish} busy={busy} error={error} />
      <p className="text-center mt-6">
        <Link to="/login" className="text-xs text-slate-400 hover:text-slate-200 hover:underline">← Candidate sign-in</Link>
      </p>
    </AuthShell>
  );
};
