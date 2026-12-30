import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { AuthShell, Field, inputCls } from '../components/AuthShell';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { homeFor, useAuth } from '../lib/auth';

export const passwordChecks = (p: string): [string, boolean][] => [
  ['At least 8 characters', p.length >= 8],
  ['Contains a letter', /[A-Za-z]/.test(p)],
  ['Contains a number', /\d/.test(p)],
];

export const RegisterPage: React.FC = () => {
  const { user, register, sendSignupCode, loginWithGoogle } = useAuth();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  if (user) return <Navigate to={homeFor(user.role)} replace />;

  const strong = passwordChecks(password).every(([, ok]) => ok);
  const match = password === confirm;

  const sendCode = async () => {
    setBusy(true);
    try {
      const sent = await sendSignupCode(email.trim());
      setResendIn(sent.resendIn);
      setCodeSent(true);
      setCode('');
    } catch (err: any) {
      setError(err.message || 'Could not send the verification code');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!codeSent) {
      if (!strong) return setError('Please choose a stronger password.');
      if (!match) return setError('Passwords do not match.');
      return sendCode();
    }
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from the email.');
    setBusy(true);
    try {
      const u = await register(name.trim(), email.trim(), password, code);
      navigate(homeFor(u.role), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Registration failed');
    } finally {
      setBusy(false);
    }
  };

  const google = async (credential: string) => {
    setError('');
    setBusy(true);
    try {
      const u = await loginWithGoogle(credential, 'candidate');
      navigate(homeFor(u.role), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Google sign-up failed');
    } finally {
      setBusy(false);
    }
  };

  if (codeSent) {
    return (
      <AuthShell title="Verify your email" subtitle={`We sent a 6-digit code to ${email.trim()}`}>
        <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-100">
          If you don’t see the email in your inbox, please check your <b>Spam</b> or <b>Junk</b> folder.
        </div>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Verification code">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputCls} tracking-[0.5em] text-center text-lg`} inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="••••••" />
          </Field>
          {error && <div role="alert" className="text-sm rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 px-3 py-2">{error}</div>}
          <button disabled={busy || code.length !== 6} className="w-full btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'Verifying…' : 'Verify & create account'}</button>
        </form>
        <div className="flex justify-between text-sm text-slate-400 mt-6">
          <button type="button" onClick={() => { setCodeSent(false); setError(''); }} className="hover:text-white">← Change email</button>
          <button type="button" disabled={busy || resendIn > 0} onClick={() => { setError(''); sendCode(); }} className="text-brand-300 font-semibold hover:underline disabled:opacity-50 disabled:no-underline">
            {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
          </button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title="Apply for Opportunities" subtitle="Create your candidate account to apply for NDMA job posts and track your applications.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Full name"><input required value={name} onChange={(e) => setName(e.target.value)} className={inputCls} autoComplete="name" /></Field>
        <Field label="Email"><input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" /></Field>
        <Field label="Password">
          <div className="relative">
            <input type={showPassword ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} className={`${inputCls} pr-12`} autoComplete="new-password" />
            <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} className="absolute inset-y-0 right-0 px-4 text-slate-400 hover:text-white">
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </Field>
        {password && (
          <ul className="text-xs space-y-0.5">{passwordChecks(password).map(([l, ok]) => <li key={l} className={ok ? 'text-emerald-400' : 'text-slate-500'}>{ok ? '✓' : '○'} {l}</li>)}</ul>
        )}
        <Field label="Confirm password">
          <div className="relative">
            <input type={showConfirm ? 'text' : 'password'} required value={confirm} onChange={(e) => setConfirm(e.target.value)} className={`${inputCls} pr-12`} autoComplete="new-password" />
            <button type="button" onClick={() => setShowConfirm((visible) => !visible)} aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'} aria-pressed={showConfirm} className="absolute inset-y-0 right-0 px-4 text-slate-400 hover:text-white">
              {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </Field>
        {confirm && !match && <p className="text-xs text-rose-400">Passwords do not match.</p>}
        {error && <div role="alert" className="text-sm rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 px-3 py-2">{error}</div>}
        <button disabled={busy || !name || !email || !password} className="w-full btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'Sending code…' : 'Continue'}</button>
      </form>
      {/* <div className="mt-4"><GoogleSignInButton text="signup_with" onCredential={google} onError={setError} /></div> */}
      <p className="text-sm text-slate-400 text-center mt-6">Already have an account? <Link to="/login" className="text-brand-300 font-semibold hover:underline">Sign in</Link></p>
    </AuthShell>
  );
};
