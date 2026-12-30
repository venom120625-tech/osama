import React, { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ApplyDialog, type ApplyJob } from '../../components/ApplyDialog';
import { DocumentUploads, InterviewBooking } from '../../components/PortalApplicationTools';
import { Brand } from '../../components/Brand';
import { Toaster } from '../../components/Toaster';
import { Briefcase, ClipboardList, Mail, Settings, UserRound } from 'lucide-react';
import { Ads, DOC_LABELS, fmtIsoDay, type Advertisement, type Post } from '../../lib/ads';
import { Engage, fmtDateTime, type Notification } from '../../lib/engage';
import { useAuth } from '../../lib/auth';
import { http } from '../../lib/http';
import { daysLeft, JOBS_SEEN_EVENT, markJobsSeen, NEW_JOB_DAYS, seenJobs } from '../../lib/portal';
import { PROFILE_EVENT, ProfileApi } from '../../lib/profile';
import { pushToast } from '../../lib/store';

const UNREAD_EVENT = 'tl-portal-unread';

/** A post counts as "new" for a few days after its advertisement is announced, until the candidate opens it. */
function isNewPost(ad: Advertisement, p: Post, seen: Set<string>): boolean {
  if (p.applied || seen.has(String(p.id))) return false;
  const [y, m, d] = ad.announcement_date.split('-').map(Number);
  return Date.now() - new Date(y, m - 1, d).getTime() < NEW_JOB_DAYS * 86400000;
}

/** Blinking "NEW" tag for vacancies announced in the last few days that the candidate has not opened yet. */
const NewBadge: React.FC = () => (
  <span className="blink inline-flex items-center gap-1 text-[10px] font-extrabold tracking-wider px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.6)]">NEW</span>
);

/** Green "● Open" status with a glowing live dot. */
const OpenPill: React.FC<{ closingSoon?: boolean }> = ({ closingSoon }) => (
  <span className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${closingSoon ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'}`}>
    <span className={`live-dot w-2 h-2 rounded-full ${closingSoon ? 'bg-amber-400' : 'bg-emerald-400'}`} />
    {closingSoon ? 'Closing soon' : 'Open'}
  </span>
);

/** null while loading; false when the profile still needs work. */
function useProfileComplete(): boolean | null {
  const [done, setDone] = useState<boolean | null>(null);
  useEffect(() => {
    const load = () => ProfileApi.get().then((p) => setDone(p.completed)).catch(() => undefined);
    load();
    window.addEventListener(PROFILE_EVENT, load);
    return () => window.removeEventListener(PROFILE_EVENT, load);
  }, []);
  return done;
}

export const CandidateLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const loc = useLocation();
  const profileDone = useProfileComplete();
  const [unread, setUnread] = useState(0);
  const [newJobs, setNewJobs] = useState(0);
  // sign up -> create the profile first: a candidate without one starts on My Profile
  useEffect(() => {
    ProfileApi.get().then((p) => { if (!p.exists && loc.pathname === '/portal') navigate('/portal/profile', { replace: true }); }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    const poll = () => Engage.myNotifications().then((n) => setUnread(n.filter((m) => !m.is_read).length)).catch(() => undefined);
    const pollJobs = () => Ads.open().then((ads) => {
      const seen = seenJobs(user?.id);
      setNewJobs(ads.reduce((n, a) => n + a.posts.filter((p) => isNewPost(a, p, seen)).length, 0));
    }).catch(() => undefined);
    const both = () => { poll(); pollJobs(); };
    both();
    const t = setInterval(both, 60000);
    window.addEventListener(UNREAD_EVENT, poll);
    window.addEventListener(JOBS_SEEN_EVENT, pollJobs);
    window.addEventListener('focus', both);
    return () => { clearInterval(t); window.removeEventListener(UNREAD_EVENT, poll); window.removeEventListener(JOBS_SEEN_EVENT, pollJobs); window.removeEventListener('focus', both); };
  }, [user?.id]);
  // one list for both menus: the top bar (tablet and desktop) and the bottom tab bar (phones)
  const items: { to: string; end?: boolean; label: string; short: string; icon: React.ElementType; badge?: React.ReactNode; dot?: boolean }[] = [
    { to: '/portal/profile', label: 'My Profile', short: 'Profile', icon: UserRound, dot: profileDone === false },
    { to: '/portal', end: true, label: 'Job Posts', short: 'Jobs', icon: Briefcase, badge: newJobs > 0 ? `${newJobs} NEW` : null },
    { to: '/portal/applications', label: 'My Applications', short: 'Applied', icon: ClipboardList },
    { to: '/portal/messages', label: 'Messages', short: 'Messages', icon: Mail, badge: unread > 0 ? unread : null },
    { to: '/portal/account', label: 'Account', short: 'Account', icon: Settings },
  ];
  const link = ({ isActive }: { isActive: boolean }) => `px-3 py-2 rounded-lg text-sm font-medium whitespace-nowrap ${isActive ? 'bg-brand-500/20 text-brand-300' : 'text-slate-400 hover:text-slate-200'}`;
  const tab = ({ isActive }: { isActive: boolean }) => `relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${isActive ? 'text-brand-300' : 'text-slate-400'}`;
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="glass-panel border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 h-14 md:h-16 flex items-center gap-3 md:gap-4">
          <Brand size={40} nameClass="text-base md:text-lg lg:block md:hidden" className="md:shrink-0" />
          <nav className="hidden md:flex gap-1 flex-1 min-w-0">
            {items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end} className={link}>
                {it.label}
                {it.dot && <span title="Profile incomplete" className="ml-1.5 inline-block w-2 h-2 rounded-full bg-amber-400 align-middle" />}
                {it.badge != null && <span className={`ml-1.5 text-[10px] px-1.5 py-0.5 font-extrabold ${typeof it.badge === 'number' ? 'rounded-full bg-rose-500 text-white' : 'blink rounded-md bg-amber-400 text-slate-950'}`}>{it.badge}</span>}
              </NavLink>
            ))}
          </nav>
          <span className="ml-auto md:ml-0 hidden sm:block md:hidden lg:block text-xs text-slate-400 truncate max-w-[180px] shrink-0">{user?.full_name}</span>
          <button onClick={logout} className="ml-auto sm:ml-0 md:ml-auto lg:ml-0 shrink-0 text-xs px-3 py-2 rounded-lg bg-slate-800 border border-slate-700">Sign out</button>
        </div>
      </header>
      {/* room at the bottom on phones so the tab bar never covers the last buttons */}
      <main className="max-w-5xl mx-auto px-4 py-5 md:py-8 pb-24 md:pb-8 break-words"><Outlet /></main>
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 glass-panel border-t border-slate-800 flex pb-[env(safe-area-inset-bottom)]" aria-label="Main">
        {items.map((it) => {
          const Icon = it.icon;
          return (
            <NavLink key={it.to} to={it.to} end={it.end} className={tab}>
              <span className="relative">
                <Icon className="w-5 h-5" />
                {it.dot && <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-amber-400" />}
                {it.badge != null && <span className={`absolute -top-1.5 left-3 text-[9px] leading-none px-1 py-0.5 font-extrabold whitespace-nowrap ${typeof it.badge === 'number' ? 'rounded-full bg-rose-500 text-white' : 'rounded bg-amber-400 text-slate-950'}`}>{typeof it.badge === 'number' ? it.badge : `${newJobs}`}</span>}
              </span>
              <span className="truncate max-w-full">{it.short}</span>
            </NavLink>
          );
        })}
      </nav>
      <Toaster />
    </div>
  );
};

const EDU: Record<string, string> = { none: 'Any', bachelor: "Bachelor's", master: "Master's", phd: 'PhD' };

export const OpenJobsPage: React.FC = () => {
  const { user } = useAuth();
  const profileDone = useProfileComplete();
  const [ads, setAds] = useState<Advertisement[] | null>(null);
  const [error, setError] = useState('');
  const [applying, setApplying] = useState<ApplyJob | null>(null);
  const [seen, setSeen] = useState<Set<string>>(() => seenJobs(user?.id));
  const [q, setQ] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);

  const load = useCallback(async () => {
    try { setAds(await Ads.open()); setError(''); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const markSeen = (ids: number[]) => {
    const fresh = ids.map(String).filter((id) => !seen.has(id));
    if (!fresh.length) return;
    markJobsSeen(user?.id, fresh);
    setSeen(seenJobs(user?.id));
  };

  const all = (ads || []).flatMap((a) => a.posts.map((p) => ({ ad: a, p })));
  const newIds = all.filter(({ ad, p }) => isNewPost(ad, p, seen)).map(({ p }) => p.id);
  const term = q.trim().toLowerCase();
  const matches = (ad: Advertisement, p: Post) => (!onlyNew || newIds.includes(p.id))
    && (!term || `${ad.title} ${p.post_name} ${p.package_equivalent} ${p.criteria.required.join(' ')} ${p.criteria.description}`.toLowerCase().includes(term));
  const shownAds = (ads || []).map((a) => ({ ...a, posts: a.posts.filter((p) => matches(a, p)) })).filter((a) => a.posts.length);

  const apply = (ad: Advertisement, p: Post) => {
    markSeen([p.id]);
    setApplying({
      id: String(p.id), title: p.post_name, adTitle: ad.title, packageEquivalent: p.package_equivalent, requiredDocuments: p.required_documents,
      required: p.criteria.required, nice: p.criteria.nice, minExperience: p.criteria.minExperience, education: p.criteria.education,
    });
  };

  return (
    <div className="space-y-6">
      <div><h1 className="text-2xl font-extrabold">Job Posts</h1><p className="text-sm text-slate-400">Choose a post from an open advertisement and press Apply Now — your application is made from your profile after an eligibility check. You can apply to more than one post, and track every application under “My Applications”.</p></div>

      {profileDone === false && (
        <div className="rounded-2xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center gap-3">
          <UserRound className="w-5 h-5 text-amber-300" />
          <div className="flex-1 min-w-[200px]">
            <div className="font-bold text-amber-200">Complete your profile to apply</div>
            <div className="text-xs text-amber-100/70">Personal information, education, experience, skills and documents — filled in once, used for every application.</div>
          </div>
          <Link to="/portal/profile" className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold">Complete my profile</Link>
        </div>
      )}

      {newIds.length > 0 && (
        <div className="new-card rounded-2xl border border-amber-500/50 bg-gradient-to-r from-amber-500/15 via-amber-500/5 to-transparent px-4 py-3 flex flex-wrap items-center gap-3">
          <span className="relative flex w-3 h-3"><span className="absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75 animate-ping" /><span className="relative inline-flex w-3 h-3 rounded-full bg-amber-400" /></span>
          <div className="flex-1 min-w-[200px]">
            <div className="font-bold text-amber-200">{newIds.length === 1 ? 'A new vacancy has been announced' : `${newIds.length} new vacancies have been announced`}</div>
            <div className="text-xs text-amber-100/70">Marked <span className="font-bold">NEW</span> below — apply before the closing date.</div>
          </div>
          <button onClick={() => setOnlyNew((v) => !v)} className="text-xs px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold">{onlyNew ? 'Show all jobs' : 'Show new only'}</button>
          <button onClick={() => { markSeen(newIds); setOnlyNew(false); }} className="text-xs px-3 py-1.5 rounded-lg border border-amber-500/40 text-amber-200 hover:bg-amber-500/10">Mark all as seen</button>
        </div>
      )}

      {all.length > 3 && (
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="🔍 Search posts by title or skill…" className="w-full rounded-xl bg-slate-900/80 border border-slate-700 px-4 py-2.5 text-sm" />
      )}
      {error && <div className="glass-card rounded-xl p-4 text-rose-300 text-sm">{error}</div>}
      {ads && !ads.length && <div className="glass-card rounded-2xl p-10 text-center text-slate-400">There are no open advertisements right now. Please check back soon.</div>}
      {ads && ads.length > 0 && !shownAds.length && <div className="glass-card rounded-2xl p-8 text-center text-slate-400">No posts match your search.</div>}

      {shownAds.map((ad) => {
        const left = daysLeft(ad.closing_date);
        const soon = left !== null && left <= 3;
        return (
          <section key={ad.id} className="space-y-3">
            <div className="glass-panel rounded-2xl px-5 py-4 flex flex-wrap items-start gap-4">
              <div className="flex-1 min-w-0 basis-56">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-brand-300">Job advertisement{ad.reference_no ? ` · Ref. ${ad.reference_no}` : ''}</div>
                <h2 className="text-lg font-extrabold">{ad.title}</h2>
                {ad.description && <p className="text-sm text-slate-300 whitespace-pre-line mt-1 line-clamp-4">{ad.description}</p>}
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] w-full sm:w-auto sm:min-w-[260px]">
                <div className="rounded-lg bg-slate-800/50 px-3 py-2">
                  <div className="uppercase tracking-wider font-bold text-slate-500">Announced</div>
                  <div className="text-slate-200 font-semibold">{fmtIsoDay(ad.announcement_date)}</div>
                </div>
                <div className={`rounded-lg px-3 py-2 ${soon ? 'bg-amber-500/10' : 'bg-slate-800/50'}`}>
                  <div className="uppercase tracking-wider font-bold text-slate-500">Closing date</div>
                  <div className={`font-semibold ${soon ? 'text-amber-300' : 'text-slate-200'}`}>{fmtIsoDay(ad.closing_date)} <span className="font-normal opacity-80">· {left === 0 ? 'last day' : `${left} day${left === 1 ? '' : 's'} left`}</span></div>
                </div>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              {ad.posts.map((p) => {
                const isNew = newIds.includes(p.id);
                const c = p.criteria;
                return (
                  <div key={p.id} className={`glass-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3 ${isNew ? 'new-card border border-amber-500/50' : ''}`}>
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-bold text-base sm:text-lg leading-snug min-w-0">{p.post_name}</h3>
                      <div className="flex items-center gap-1.5 shrink-0">{isNew && <NewBadge />}<OpenPill closingSoon={soon} /></div>
                    </div>
                    <div className="grid grid-cols-2 min-[400px]:grid-cols-3 gap-2 text-[11px]">
                      <div className="rounded-lg bg-slate-800/50 px-3 py-2"><div className="uppercase tracking-wider font-bold text-slate-500">Package</div><div className="text-slate-200 font-semibold">{p.package_equivalent || '—'}</div></div>
                      <div className="rounded-lg bg-slate-800/50 px-3 py-2"><div className="uppercase tracking-wider font-bold text-slate-500">Vacancies</div><div className="text-slate-200 font-semibold">{p.number_of_vacancies}</div></div>
                      <div className="rounded-lg bg-slate-800/50 px-3 py-2"><div className="uppercase tracking-wider font-bold text-slate-500">Education</div><div className="text-slate-200 font-semibold">{EDU[c.education] || c.education}</div></div>
                    </div>
                    <div className="text-xs text-slate-400">{c.minExperience ? `${c.minExperience}+ years experience` : 'No minimum experience'}</div>
                    {c.required.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Required skills</div>
                        <div className="flex flex-wrap gap-1.5">{c.required.map((s) => <span key={s} className="text-[11px] px-2 py-0.5 rounded-md bg-slate-800/70 border border-slate-700">{s}</span>)}</div>
                      </div>
                    )}
                    {c.description && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Job description</div>
                        <p className="text-sm text-slate-300 whitespace-pre-line">{c.description}</p>
                      </div>
                    )}
                    {c.nice.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Preferred skills</div>
                        <div className="flex flex-wrap gap-1.5">{c.nice.map((s) => <span key={s} className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">{s}</span>)}</div>
                      </div>
                    )}
                    {p.required_documents.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold tracking-wider text-slate-400 uppercase">Documents to attach</div>
                        <div className="text-xs text-slate-300">{p.required_documents.map((d) => DOC_LABELS[d] || d).join(' · ')}</div>
                      </div>
                    )}
                    <div className="mt-auto pt-2">
                      {p.applied ? <span className="text-xs px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 font-semibold">✓ Applied</span>
                        : <button onClick={() => apply(ad, p)} className="btn-primary w-full sm:w-auto px-4 py-2.5 rounded-xl text-sm font-semibold">Apply now</button>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      {applying && <ApplyDialog job={applying} onClose={() => setApplying(null)} onDone={() => { setApplying(null); load(); }} />}
    </div>
  );
};

interface MyApp { id: number; post_id: number; title: string; ad_title: string; file_name: string; status: string; created_at: string; updated_at: string; interview_at: string | null; can_book: boolean; closed: boolean }

const statusStyle: Record<string, string> = {
  Received: 'bg-slate-700/60 text-slate-200',
  Shortlisted: 'bg-emerald-500/15 text-emerald-300',
  'Interview stage': 'bg-sky-500/15 text-sky-300',
  'Offer extended': 'bg-purple-500/15 text-purple-300',
  Hired: 'bg-emerald-500/25 text-emerald-200',
  'Under review': 'bg-amber-500/15 text-amber-300',
  'Not selected': 'bg-rose-500/15 text-rose-300',
};

export const MyApplicationsPage: React.FC = () => {
  const [apps, setApps] = useState<MyApp[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try { setApps(await http<MyApp[]>('/api/portal/applications/mine')); setError(''); } catch (e: any) { setError(e.message); }
  }, []);
  useEffect(() => { load(); }, [load]);
  const fmt = (s: string) => new Date(s.replace(' ', 'T') + 'Z').toLocaleDateString();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const toggle = (id: number) => setExpanded((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // open the application that needs action (interview booking) automatically
  useEffect(() => { if (apps) setExpanded((s) => (s.size ? s : new Set(apps.filter((a) => a.can_book && !a.interview_at).map((a) => a.id)))); }, [apps]);

  return (
    <div className="space-y-5 max-w-3xl">
      <h1 className="text-2xl font-extrabold">My Applications</h1>
      {error && <div className="glass-card rounded-xl p-4 text-rose-300 text-sm">{error}</div>}
      {apps && !apps.length && <div className="glass-card rounded-2xl p-10 text-center text-slate-400">You haven’t applied to any jobs yet.</div>}
      {apps?.map((a) => (
        <div key={a.id} className="glass-card rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1 basis-60">
            <div className="font-bold">{a.title}</div>
            <div className="text-xs text-brand-300">{a.ad_title}</div>
            <div className="text-xs text-slate-400 [overflow-wrap:anywhere]">Applied {fmt(a.created_at)} · Updated {fmt(a.updated_at)} · {a.file_name}</div>
            {a.interview_at && <div className="text-xs text-sky-300 mt-1">🗓 Interview: {fmtDateTime(a.interview_at)}</div>}
            {a.can_book && !a.interview_at && <div className="text-xs text-amber-300 mt-1 font-semibold">Action needed: book your interview time</div>}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <span className={`text-xs px-3 py-1 rounded-full font-semibold ${statusStyle[a.status] || statusStyle.Received}`}>{a.status}</span>
            <button onClick={() => toggle(a.id)} className="text-xs px-3 py-2 rounded-lg bg-slate-800 border border-slate-700">{expanded.has(a.id) ? 'Hide ▲' : 'Documents & interview ▼'}</button>
            <button onClick={async () => { if (!confirm('Withdraw this application?')) return; try { await http(`/api/portal/applications/mine/${a.id}`, { method: 'DELETE' }); pushToast('Application withdrawn'); load(); } catch (e: any) { pushToast(e.message, 'err'); } }} className="ml-auto sm:ml-0 text-xs px-2 py-2 text-slate-400 hover:text-rose-300">Withdraw</button>
          </div>
        </div>
        {expanded.has(a.id) && (
          <div className="grid gap-3 grid-cols-1 [&>*]:min-w-0">
            <InterviewBooking appId={a.id} onChanged={load} />
            <DocumentUploads appId={a.id} closed={a.closed} />
          </div>
        )}
        </div>
      ))}
    </div>
  );
};

export const MessagesPage: React.FC = () => {
  const [msgs, setMsgs] = useState<Notification[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    (async () => {
      try {
        const list = await Engage.myNotifications();
        setMsgs(list);
        setOpen(list.find((m) => !m.is_read)?.id ?? list[0]?.id ?? null);
        if (list.some((m) => !m.is_read)) { await Engage.markRead(); window.dispatchEvent(new Event(UNREAD_EVENT)); }
      } catch (e: any) { setError(e.message); }
    })();
  }, []);

  return (
    <div className="space-y-5 max-w-3xl">
      <div><h1 className="text-2xl font-extrabold">Messages</h1><p className="text-sm text-slate-400">Updates from the HR team about your applications. Messages are also sent to your email when available.</p></div>
      {error && <div className="glass-card rounded-xl p-4 text-rose-300 text-sm">{error}</div>}
      {msgs && !msgs.length && <div className="glass-card rounded-2xl p-10 text-center text-slate-400">No messages yet. You will be notified here when your application status changes.</div>}
      {msgs?.map((m) => (
        <div key={m.id} className={`glass-card rounded-2xl p-4 ${!m.is_read ? 'border-l-4 border-l-brand-400' : ''}`}>
          <button onClick={() => setOpen(open === m.id ? null : m.id)} className="w-full text-left flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="font-semibold flex items-center gap-2">{m.subject}{!m.is_read && <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-brand-500 text-white font-bold">NEW</span>}</div>
              <div className="text-xs text-slate-400">{m.job_title ? `${m.job_title} · ` : ''}{fmtDateTime(m.created_at)}</div>
            </div>
            <span className="text-slate-500 text-xs">{open === m.id ? '▲' : '▼'}</span>
          </button>
          {open === m.id && <pre className="mt-3 whitespace-pre-wrap font-sans text-sm text-slate-200 leading-relaxed border-t border-slate-800 pt-3">{m.body}</pre>}
        </div>
      ))}
    </div>
  );
};
