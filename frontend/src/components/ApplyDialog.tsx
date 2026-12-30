import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, UserRound, X, XCircle } from 'lucide-react';
import { ProfileApi, type Eligibility } from '../lib/profile';
import { pushToast } from '../lib/store';

export interface ApplyJob {
  id: string; // the post id
  title: string;
  adTitle?: string;
  packageEquivalent?: string;
  requiredDocuments?: string[];
  required?: string[];
  nice?: string[];
  minExperience?: number;
  education?: string;
}

/**
 * Apply Now: the eligibility check (profile complete, the post's experience / education / documents) and the
 * duplicate check run first; the application is then created from the candidate's profile.
 */
export const ApplyDialog: React.FC<{ job: ApplyJob; onClose: () => void; onDone: () => void }> = ({ job, onClose, onDone }) => {
  const navigate = useNavigate();
  const [elig, setElig] = useState<Eligibility | null>(null);
  const [error, setError] = useState('');
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState<number | null>(null);

  useEffect(() => {
    ProfileApi.eligibility(job.id).then(setElig).catch((e) => setError(e.message));
  }, [job.id]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !busy && (submitted ? onDone() : onClose());
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const submit = async () => {
    if (!agree) return pushToast('Please tick the declaration', 'warn');
    setBusy(true);
    try {
      setSubmitted((await ProfileApi.apply(job.id)).id);
    } catch (e: any) {
      pushToast(e.message, 'err');
      ProfileApi.eligibility(job.id).then(setElig).catch(() => undefined); // show what changed
    }
    setBusy(false);
  };

  const shell = (body: React.ReactNode) => (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && (submitted ? onDone() : onClose())}>
      <div className="glass-panel rounded-3xl max-w-lg w-full p-6 sm:p-7 space-y-5 max-h-[92vh] overflow-y-auto">{body}</div>
    </div>
  );

  if (submitted) {
    return shell(
      <div className="text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-500/40 grid place-items-center"><CheckCircle2 className="w-9 h-9 text-emerald-400" /></div>
        <div>
          <h2 className="text-2xl font-extrabold">Application submitted</h2>
          <p className="text-sm text-slate-400 mt-1">{job.title} · reference <b className="text-slate-200">#{String(submitted).padStart(5, '0')}</b></p>
        </div>
        <ol className="text-left text-sm space-y-2.5 rounded-2xl border border-slate-700 bg-slate-900/50 p-4">
          {[
            'Your NDMA application form, CV and documents were taken from your profile and attached to this application.',
            'The hiring team reviews it — follow its status under “My Applications”. Updates also arrive in your inbox and by email.',
            'If you are invited to interview, you book a time from “My Applications”.',
          ].map((t, i) => (
            <li key={i} className="flex gap-3"><span className="w-6 h-6 shrink-0 rounded-full bg-brand-500/20 text-brand-200 text-xs font-bold grid place-items-center">{i + 1}</span><span className="text-slate-300">{t}</span></li>
          ))}
        </ol>
        <div className="flex flex-col sm:flex-row gap-2 justify-center">
          <button onClick={() => { onDone(); navigate('/portal/applications'); }} className="btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold">View my applications</button>
          <button onClick={onDone} className="px-5 py-2.5 rounded-xl text-sm bg-slate-800 border border-slate-700">Browse more posts</button>
        </div>
      </div>,
    );
  }

  return shell(
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-300 truncate">{job.adTitle ? `Apply · ${job.adTitle}` : 'Apply'}</div>
          <h2 className="text-xl font-extrabold">{job.title}</h2>
          {job.packageEquivalent && <div className="text-xs text-slate-400">{job.packageEquivalent}</div>}
        </div>
        <button onClick={onClose} disabled={busy} className="w-9 h-9 shrink-0 rounded-full border border-slate-700 text-slate-300 hover:text-white grid place-items-center"><X className="w-4 h-4" /></button>
      </div>

      {error && <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-200 text-sm p-3">{error}</div>}
      {!elig && !error && <div className="py-8 text-center text-slate-400"><Loader2 className="w-6 h-6 mx-auto animate-spin" /><div className="text-xs mt-2">Checking your eligibility…</div></div>}

      {elig && !elig.profile_complete && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
          <div className="font-semibold text-amber-200 flex items-center gap-2"><UserRound className="w-4 h-4" />Complete your profile first</div>
          <p className="text-sm text-amber-100/90">Applications are made from your profile. Still missing: {elig.missing_profile.join(', ')}.</p>
          <Link to="/portal/profile" onClick={onClose} className="btn-primary inline-block px-4 py-2 rounded-xl text-sm font-semibold">Go to My Profile</Link>
        </div>
      )}

      {elig && elig.already_applied && (
        <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-200 text-sm p-3">You have already applied to this post. You can follow it under “My Applications”.</div>
      )}

      {elig && elig.profile_complete && !elig.already_applied && (
        <>
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Eligibility check</h3>
            {elig.checks.length === 0 && <div className="text-sm text-slate-300 flex items-center gap-2"><CheckCircle2 className="w-4 h-4 text-emerald-400" />This post has no minimum requirements.</div>}
            {elig.checks.map((c) => (
              <div key={c.label} className={`flex gap-3 rounded-xl border px-3 py-2.5 ${c.ok ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-rose-500/40 bg-rose-500/10'}`}>
                {c.ok ? <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" /> : <XCircle className="w-5 h-5 text-rose-400 shrink-0" />}
                <div className="min-w-0"><div className="text-sm font-semibold">{c.label}</div><div className="text-xs text-slate-400">{c.detail}</div></div>
              </div>
            ))}
          </section>

          {!elig.eligible ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-sm text-rose-100 flex gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>You don’t meet every requirement of this post, so you can’t apply. If your profile is out of date, <Link to="/portal/profile" onClick={onClose} className="underline font-semibold">update it</Link> and try again.</span>
            </div>
          ) : (
            <>
              <label className="flex items-start gap-3 text-sm cursor-pointer rounded-xl border border-slate-700 p-3 hover:bg-slate-800/40">
                <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-500" />
                <span className="text-slate-300">I confirm that the information in my profile is true, complete and supported by my documents. I understand that false or misleading details may cause my application to be rejected.</span>
              </label>
            </>
          )}
        </>
      )}

      <div className="flex justify-end gap-2">
        <button onClick={onClose} disabled={busy} className="px-4 py-2.5 rounded-xl text-sm bg-slate-800 border border-slate-700">Cancel</button>
        {elig?.eligible && (
          <button onClick={submit} disabled={busy || !agree} className="px-5 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 flex items-center gap-2">
            {busy ? <><Loader2 className="w-4 h-4 animate-spin" />Submitting…</> : <><CheckCircle2 className="w-4 h-4" />Submit application</>}
          </button>
        )}
      </div>
    </>,
  );
};
