import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApplications } from '../components/AppsProvider';
import { fmtIsoDay, STATUS_LABEL, STATUS_STYLE, todayIso, type EffectiveStatus } from '../lib/ads';
import { fmtDateTime, parseWhen } from '../lib/engage';
import { http } from '../lib/http';
import type { ServerPost } from '../lib/store';
import { SHORTLIST_STAGES, STAGES, type Stage } from '../lib/types';

// Everything here comes from the server (posts and applications the user may see), not from this browser's
// screening workspace, so every HR user sees the same, current figures.

type PostRow = ServerPost & { ad_status: EffectiveStatus };
type PostState = EffectiveStatus | 'paused';
type PostTally = { total: number; fresh: number; short: number; sum: number; scored: number; top: number | null };

const DAY = 86400000;
const STAGE_NAME: Record<Stage, string> = { new: 'New (not reviewed)', shortlisted: 'Shortlisted', interview: 'Interview', offer: 'Offer', hired: 'Hired', hold: 'On hold', rejected: 'Rejected' };
const STAGE_COLOR: Record<Stage, string> = { new: '#94a3b8', shortlisted: '#10b981', interview: '#38bdf8', offer: '#a855f7', hired: '#34d399', hold: '#f59e0b', rejected: '#f43f5e' };
const STATE_LABEL: Record<PostState, string> = { ...STATUS_LABEL, paused: 'Not accepting' };
const STATE_STYLE: Record<PostState, string> = { ...STATUS_STYLE, paused: 'bg-amber-500/15 text-amber-300' };
const STATE_ORDER: PostState[] = ['open', 'scheduled', 'paused', 'draft', 'closed'];
const BUCKETS = [['80–100', 80, 101, '#10b981'], ['60–79', 60, 80, '#6366f1'], ['40–59', 40, 60, '#f59e0b'], ['0–39', 0, 40, '#ef4444']] as const;

/** A post takes applications only while its advertisement is open and the post itself is switched on. */
const stateOf = (p: PostRow): PostState => (p.ad_status === 'open' && !p.is_active ? 'paused' : p.ad_status);
const daysLeft = (iso: string) => Math.round((new Date(`${iso}T00:00:00`).getTime() - new Date(`${todayIso()}T00:00:00`).getTime()) / DAY);

const Bar: React.FC<{ label: string; value: number; max: number; color?: string }> = ({ label, value, max, color = 'var(--primary)' }) => (
  <div className="flex items-center gap-3 text-xs">
    <span className="w-32 shrink-0 truncate">{label}</span>
    <div className="flex-1 h-2.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: (max ? (value / max) * 100 : 0) + '%', background: color }} /></div>
    <span className="w-12 text-right font-semibold">{value.toLocaleString()}</span>
  </div>
);

const Panel: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, action, children, className = '' }) => (
  <section className={`glass-card rounded-2xl p-5 space-y-3 ${className}`}>
    <div className="flex items-center justify-between gap-2"><h3 className="font-bold text-sm">{title}</h3>{action}</div>
    {children}
  </section>
);

const Stat: React.FC<{ label: string; value: number | string; note?: string; to?: string }> = ({ label, value, note, to }) => {
  const body = (
    <>
      <div className="text-3xl font-extrabold">{typeof value === 'number' ? value.toLocaleString() : value}</div>
      <div className="text-xs text-slate-300 mt-1 font-semibold">{label}</div>
      {note && <div className="text-[11px] text-slate-400 mt-0.5">{note}</div>}
    </>
  );
  return to ? <Link to={to} className="glass-card rounded-2xl p-5 block hover:border-emerald-400/40">{body}</Link> : <div className="glass-card rounded-2xl p-5">{body}</div>;
};

export const HiringDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { rows, loaded, offline } = useApplications();
  const [posts, setPosts] = useState<PostRow[] | null>(null);
  const [error, setError] = useState('');
  const [openOnly, setOpenOnly] = useState(true);

  const loadPosts = useCallback(() => {
    http<PostRow[]>('/api/portal/posts-all').then((p) => { setPosts(p); setError(''); }).catch((e) => setError(e?.message || 'Could not load the posts'));
  }, []);
  useEffect(() => {
    loadPosts();
    const t = setInterval(loadPosts, 60000);
    return () => clearInterval(t);
  }, [loadPosts]);

  const d = useMemo(() => {
    if (!posts) return null;
    const now = Date.now();
    const valid = (s: string): s is Stage => (STAGES as string[]).includes(s);
    const byStage = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<Stage, number>;
    rows.forEach((r) => { if (valid(r.status)) byStage[r.status]++; });

    const open = posts.filter((p) => stateOf(p) === 'open');
    const scored = rows.filter((r) => r.ai_score != null).map((r) => r.ai_score as number);

    const perPost = new Map<number, PostTally>();
    for (const r of rows) {
      const s: PostTally = perPost.get(r.post_id) || { total: 0, fresh: 0, short: 0, sum: 0, scored: 0, top: null };
      s.total++;
      if (r.status === 'new') s.fresh++;
      if (SHORTLIST_STAGES.includes(r.status as Stage)) s.short++;
      if (r.ai_score != null) { s.sum += r.ai_score; s.scored++; s.top = Math.max(s.top ?? 0, r.ai_score); }
      perPost.set(r.post_id, s);
    }

    // advertisements still taking applications that close within a week
    const closing = new Map<number, { title: string; closing: string; days: number; posts: number; apps: number }>();
    for (const p of open) {
      const days = p.closing_date ? daysLeft(p.closing_date) : NaN;
      if (!(days >= 0 && days <= 7)) continue;
      const c = closing.get(p.advertisement_id) || { title: p.ad_title, closing: p.closing_date, days, posts: 0, apps: 0 };
      c.posts++;
      c.apps += perPost.get(p.post_id)?.total || 0;
      closing.set(p.advertisement_id, c);
    }

    return {
      byStage,
      openPosts: open.length,
      openAds: new Set(open.map((p) => p.advertisement_id)).size,
      vacancies: open.reduce((n, p) => n + (p.number_of_vacancies || 0), 0),
      allVacancies: posts.reduce((n, p) => n + (p.number_of_vacancies || 0), 0),
      lastWeek: rows.filter((r) => now - parseWhen(r.created_at).getTime() < 7 * DAY).length,
      shortlisted: rows.filter((r) => SHORTLIST_STAGES.includes(r.status as Stage)).length,
      interviews: rows.filter((r) => r.interview_at && parseWhen(r.interview_at).getTime() > now).sort((a, b) => parseWhen(a.interview_at!).getTime() - parseWhen(b.interview_at!).getTime()),
      scored: scored.length,
      avg: scored.length ? Math.round(scored.reduce((a, b) => a + b, 0) / scored.length) : null,
      buckets: BUCKETS.map(([label, lo, hi, color]) => ({ label, color, n: scored.filter((s) => s >= lo && s < hi).length })),
      perPost,
      closing: [...closing.values()].sort((a, b) => a.days - b.days),
    };
  }, [posts, rows]);

  if (error && !posts) return <div className="glass-card rounded-2xl p-10 text-center text-rose-300">{error}</div>;
  if (!d || !loaded) return <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Loading…</div>;
  if (!posts!.length) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center">
        <h2 className="text-xl font-bold mb-2">Welcome to the NDMA HR Dashboard</h2>
        <p className="text-slate-400 mb-5">Create a job advertisement with its posts; applications then appear here.</p>
        <Link to="/advertisements" className="btn-primary inline-block px-5 py-2.5 rounded-xl text-sm font-semibold">Go to Advertisements</Link>
      </div>
    );
  }

  const total = rows.length;
  const table = posts!
    .filter((p) => !openOnly || stateOf(p) === 'open')
    .sort((a, b) => STATE_ORDER.indexOf(stateOf(a)) - STATE_ORDER.indexOf(stateOf(b)) || (d.perPost.get(b.post_id)?.total || 0) - (d.perPost.get(a.post_id)?.total || 0));
  const maxStage = Math.max(1, ...STAGES.map((s) => d.byStage[s]));
  const maxBucket = Math.max(1, ...d.buckets.map((b) => b.n));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold">Dashboard</h1>
          <p className="text-sm text-slate-400">Live from the applicant portal; applications refresh every 30 seconds.</p>
        </div>
        {offline && <span className="text-xs rounded-lg border border-amber-500/40 bg-amber-500/10 text-amber-200 px-3 py-1.5">Can't reach the server: showing the last figures received</span>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
        <Stat label="Open posts" value={d.openPosts} note={`in ${d.openAds} open advertisement${d.openAds === 1 ? '' : 's'} · ${posts!.length} in total`} to="/jobs" />
        <Stat label="Vacancies" value={d.vacancies} note={`in open posts · ${d.allVacancies.toLocaleString()} across all posts`} />
        <Stat label="Applications" value={total} note={`${d.lastWeek.toLocaleString()} in the last 7 days`} to="/applications" />
        <Stat label="Awaiting review" value={d.byStage.new} note="still at New" to="/applications" />
        <Stat label="Shortlist pipeline" value={d.shortlisted} note={`Shortlisted or later · ${d.interviews.length} upcoming interview${d.interviews.length === 1 ? '' : 's'}`} to="/shortlist" />
        <Stat label="Hired" value={d.byStage.hired} note={`${d.byStage.offer} offer${d.byStage.offer === 1 ? '' : 's'} pending`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Applications by status">
          {STAGES.map((s) => <Bar key={s} label={STAGE_NAME[s]} value={d.byStage[s]} max={maxStage} color={STAGE_COLOR[s]} />)}
          <p className="text-[11px] text-slate-400">Each application is counted once, at its current status.</p>
        </Panel>
        <Panel title="Screening scores">
          {d.scored ? (
            <>
              <div className="flex items-baseline gap-2"><span className="text-2xl font-extrabold">{d.avg}</span><span className="text-xs text-slate-400">average score of {d.scored.toLocaleString()} screened application{d.scored === 1 ? '' : 's'}</span></div>
              {d.buckets.map((b) => <Bar key={b.label} label={b.label} value={b.n} max={maxBucket} color={b.color} />)}
            </>
          ) : <p className="text-xs text-slate-400">No application has been screened yet.</p>}
          {total > d.scored && <p className="text-[11px] text-slate-400">{(total - d.scored).toLocaleString()} application{total - d.scored === 1 ? '' : 's'} not screened yet: open the post in Candidates to score them.</p>}
        </Panel>
        <Panel title="Upcoming interviews" action={<Link to="/communication" className="text-xs text-brand-300 hover:underline">Interviews & Messages →</Link>}>
          {d.interviews.length ? (
            <ul className="divide-y divide-slate-800">
              {d.interviews.slice(0, 6).map((r) => (
                <li key={r.id} className="py-2 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0"><div className="font-semibold truncate">{r.full_name}</div><div className="text-xs text-slate-400 truncate">{r.job_title}</div></div>
                  <div className="text-xs text-sky-300 shrink-0">{fmtDateTime(r.interview_at!)}</div>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-slate-400">No interviews booked.</p>}
          {d.interviews.length > 6 && <p className="text-[11px] text-slate-400">and {d.interviews.length - 6} more</p>}
        </Panel>
        <Panel title="Closing within 7 days" action={<Link to="/advertisements" className="text-xs text-brand-300 hover:underline">Advertisements →</Link>}>
          {d.closing.length ? (
            <ul className="divide-y divide-slate-800">
              {d.closing.map((c) => (
                <li key={c.title + c.closing} className="py-2 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0"><div className="font-semibold truncate">{c.title}</div><div className="text-xs text-slate-400">{c.posts} open post{c.posts === 1 ? '' : 's'} · {c.apps.toLocaleString()} application{c.apps === 1 ? '' : 's'}</div></div>
                  <div className={`text-xs shrink-0 ${c.days <= 2 ? 'text-amber-300 font-semibold' : 'text-slate-300'}`}>{c.days === 0 ? 'Closes today' : `${c.days} day${c.days === 1 ? '' : 's'} left`} · {fmtIsoDay(c.closing)}</div>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-slate-400">No open advertisement closes in the next 7 days.</p>}
        </Panel>
      </div>

      <Panel
        title={`Posts (${table.length})`}
        action={(
          <div className="flex text-xs rounded-lg border border-slate-700 overflow-hidden">
            {([[true, 'Open'], [false, 'All']] as const).map(([v, l]) => (
              <button key={l} onClick={() => setOpenOnly(v)} className={`px-3 py-1 ${openOnly === v ? 'bg-emerald-500/20 text-emerald-200' : 'text-slate-300 hover:bg-white/5'}`}>{l}</button>
            ))}
          </div>
        )}
      >
        {table.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-400 text-left">
                <tr>{['Post', 'Status', 'Vacancies', 'Applications', 'New', 'Shortlisted', 'Avg score', 'Top score'].map((h) => <th key={h} className="py-2 pr-4 font-semibold whitespace-nowrap">{h}</th>)}</tr>
              </thead>
              <tbody>
                {table.map((p) => {
                  const s = d.perPost.get(p.post_id);
                  const st = stateOf(p);
                  return (
                    <tr key={p.post_id} onClick={() => navigate(`/applications?post=${p.id}`)} title="Open this post's applications" className="cursor-pointer border-t border-slate-800 hover:bg-slate-800/40">
                      <td className="py-2 pr-4"><div className="font-medium">{p.title}</div><div className="text-[11px] text-slate-500">{p.ad_title}</div></td>
                      <td className="pr-4 whitespace-nowrap">
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${STATE_STYLE[st]}`}>{STATE_LABEL[st]}</span>
                        {st === 'open' && p.closing_date && <div className="text-[10px] text-slate-500 mt-0.5">until {fmtIsoDay(p.closing_date)}</div>}
                      </td>
                      <td className="pr-4">{p.number_of_vacancies}</td>
                      <td className="pr-4 font-semibold">{(s?.total || 0).toLocaleString()}</td>
                      <td className="pr-4">{(s?.fresh || 0).toLocaleString()}</td>
                      <td className="pr-4">{(s?.short || 0).toLocaleString()}</td>
                      <td className="pr-4">{s?.scored ? Math.round(s.sum / s.scored) : '—'}</td>
                      <td>{s?.top != null ? Math.round(s.top) : '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <p className="text-xs text-slate-400">No post is open for applications right now. <button onClick={() => setOpenOnly(false)} className="text-brand-300 underline">Show all posts</button></p>}
      </Panel>
    </div>
  );
};
