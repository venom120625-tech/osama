import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { AuthShell, Field, inputCls } from '../components/AuthShell';
import { homeFor, useAuth } from '../lib/auth';
import { passwordChecks } from './RegisterPage';

const PasswordInput: React.FC<{ value: string; onChange: (v: string) => void; label: string }> = ({ value, onChange, label }) => {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input type={visible ? 'text' : 'password'} required value={value} onChange={(e) => onChange(e.target.value)} className={`${inputCls} pr-12`} autoComplete="new-password" />
      <button type="button" onClick={() => setVisible((v) => !v)} aria-label={`${visible ? 'Hide' : 'Show'} ${label}`} aria-pressed={visible} className="absolute inset-y-0 right-0 px-4 text-slate-400 hover:text-white">
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};

/** Candidates who forgot their password: an emailed 6-digit code proves they own the address, then they choose a new one. */
export const ForgotPasswordPage: React.FC = () => {
  const { user, sendResetCode, resetPassword } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState<string>((loc.state as any)?.email || '');
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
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
      const sent = await sendResetCode(email.trim());
      setResendIn(sent.resendIn);
      setCodeSent(true);
      setCode('');
    } catch (err: any) {
      setError(err.message || 'Could not send the reset code');
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!codeSent) return sendCode();
    if (!/^\d{6}$/.test(code)) return setError('Enter the 6-digit code from the email.');
    if (!strong) return setError('Please choose a stronger password.');
    if (!match) return setError('Passwords do not match.');
    setBusy(true);
    try {
      const u = await resetPassword(email.trim(), code, password);
      navigate(homeFor(u.role), { replace: true });
    } catch (err: any) {
      setError(err.message || 'Could not reset the password');
    } finally {
      setBusy(false);
    }
  };

  const errorBox = error && <div role="alert" className="text-sm rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-300 px-3 py-2">{error}</div>;

  if (codeSent) {
    return (
      <AuthShell title="Reset your password" subtitle={`We sent a 6-digit code to ${email.trim()}`}>
        <div className="mb-5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-xs text-amber-100">
          If you don’t see the email in your inbox, please check your <b>Spam</b> or <b>Junk</b> folder.
        </div>
        <form onSubmit={submit} className="space-y-4" noValidate>
          <Field label="Verification code">
            <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className={`${inputCls} tracking-[0.5em] text-center text-lg`} inputMode="numeric" autoComplete="one-time-code" autoFocus placeholder="••••••" />
          </Field>
          <Field label="New password"><PasswordInput value={password} onChange={setPassword} label="new password" /></Field>
          {password && (
            <ul className="text-xs space-y-0.5">{passwordChecks(password).map(([l, ok]) => <li key={l} className={ok ? 'text-emerald-400' : 'text-slate-500'}>{ok ? '✓' : '○'} {l}</li>)}</ul>
          )}
          <Field label="Confirm new password"><PasswordInput value={confirm} onChange={setConfirm} label="confirm new password" /></Field>
          {confirm && !match && <p className="text-xs text-rose-400">Passwords do not match.</p>}
          {errorBox}
          <button disabled={busy || code.length !== 6 || !password || !confirm} className="w-full btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Reset password & sign in'}</button>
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
    <AuthShell title="Forgot your password?" subtitle="Enter the email address of your candidate account and we’ll send you a 6-digit code to reset your password.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Email"><input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls} autoComplete="email" placeholder="you@example.com" /></Field>
        {errorBox}
        <button disabled={busy || !email.trim()} className="w-full btn-primary rounded-xl py-3 text-sm font-semibold disabled:opacity-50">{busy ? 'Sending code…' : 'Send code'}</button>
      </form>
      <p className="text-sm text-slate-400 text-center mt-6">Remembered it? <Link to="/login" className="text-brand-300 font-semibold hover:underline">Back to sign in</Link></p>
    </AuthShell>
  );
};
