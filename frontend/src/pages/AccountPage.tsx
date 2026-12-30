import React, { useState } from 'react';
import { ROLE_LABEL, useAuth } from '../lib/auth';
import { http } from '../lib/http';
import { pushToast } from '../lib/store';

const field = 'w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm';

export const AccountPage: React.FC = () => {
  const { user } = useAuth();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== confirm) return pushToast('New passwords do not match', 'warn');
    setBusy(true);
    try {
      await http('/api/auth/change-password', { method: 'POST', body: { current_password: cur, new_password: next } });
      pushToast('Password changed');
      setCur(''); setNext(''); setConfirm('');
    } catch (err: any) { pushToast(err.message, 'err'); }
    setBusy(false);
  };

  return (
    <div className="space-y-5 max-w-xl">
      <h1 className="text-2xl font-extrabold">My Account</h1>
      <section className="glass-card rounded-2xl p-5 space-y-1 text-sm">
        <div className="text-lg font-bold">{user.full_name}</div>
        <div className="text-slate-400 [overflow-wrap:anywhere]">{user.email}</div>
        <div className="text-xs text-brand-300 font-semibold">{ROLE_LABEL[user.role]}</div>
        <div className="text-xs text-slate-500">Member since {new Date(user.created_at + 'Z').toLocaleDateString()}</div>
      </section>
      <form onSubmit={submit} className="glass-card rounded-2xl p-5 space-y-3">
        <h2 className="font-bold text-sm">Change password</h2>
        <input type="password" required placeholder="Current password" value={cur} onChange={(e) => setCur(e.target.value)} className={field} autoComplete="current-password" />
        <input type="password" required placeholder="New password (8+ chars, letters & numbers)" value={next} onChange={(e) => setNext(e.target.value)} className={field} autoComplete="new-password" />
        <input type="password" required placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className={field} autoComplete="new-password" />
        <button disabled={busy} className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">{busy ? 'Saving…' : 'Update password'}</button>
      </form>
    </div>
  );
};
