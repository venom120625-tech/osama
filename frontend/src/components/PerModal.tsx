import React, { useEffect, useRef } from 'react';
import { exportWord, printElement } from '../lib/exportDoc';
import type { Candidate, Job } from '../lib/types';
import { UNIVERSITY_TIER_LABEL } from '../lib/universities';

// The report is built from tables and inline styles only, so it prints cleanly and also exports to Word.
const NAVY = '#14213d';
const INDIGO = '#4f46e5';
const INK = '#1f2937';
const MUTED = '#6b7280';
const LINE = '#e5e7eb';
const scoreColor = (n: number) => (n >= 80 ? '#059669' : n >= 60 ? '#4f46e5' : n >= 40 ? '#d97706' : '#dc2626');

const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
const monthLabel = (m: number) => `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m % 12]} ${Math.floor(m / 12)}`;

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div style={{ margin: '18px 0 0' }}>
    <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', color: INDIGO, borderBottom: `2px solid ${INDIGO}`, paddingBottom: 4, marginBottom: 8 }}>{title}</div>
    {children}
  </div>
);

const Bar: React.FC<{ pct: number }> = ({ pct }) => (
  <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody><tr>
    <td style={{ width: `${Math.max(pct, 1)}%`, height: 8, background: scoreColor(pct), padding: 0 }} />
    <td style={{ width: `${100 - Math.max(pct, 1)}%`, height: 8, background: LINE, padding: 0 }} />
  </tr></tbody></table>
);

const Chip: React.FC<{ text: string; tone: 'ok' | 'warn' | 'bad' | 'plain' }> = ({ text, tone }) => {
  const c = { ok: ['#ecfdf5', '#047857'], warn: ['#fffbeb', '#b45309'], bad: ['#fef2f2', '#b91c1c'], plain: ['#f3f4f6', INK] }[tone];
  return <span style={{ display: 'inline-block', background: c[0], color: c[1], border: `1px solid ${c[1]}33`, borderRadius: 999, padding: '2px 9px', fontSize: 11, margin: '2px 4px 2px 0' }}>{text}</span>;
};

export const PerModal: React.FC<{ job: Job; c: Candidate; onClose: () => void }> = ({ job, c, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const p = c.parsed;
  const r = c.result;
  const decision: [string, string, string, string] =
    r.total >= 70 ? ['APPROVED', '#047857', '#ecfdf5', 'Recommended for appointment, subject to verification of documents.']
    : r.total >= 45 ? ['RESERVE', '#b45309', '#fffbeb', 'Keep on the reserve list; consider if higher-ranked candidates decline.']
    : ['NOT RECOMMENDED', '#b91c1c', '#fef2f2', 'Does not meet the requirements for this post.'];
  const problem = Math.round((c.rating.technical + c.rating.communication) / 2);
  const stars = (n: number) => <span style={{ color: '#f59e0b', letterSpacing: 2, fontSize: 15 }}>{'★'.repeat(n)}<span style={{ color: '#d1d5db' }}>{'★'.repeat(5 - n)}</span></span>;
  const detail: Record<string, string> = {
    required: `Matched ${r.matchedRequired.length}${r.relatedRequired.length ? ` (+${r.relatedRequired.length} adjacent)` : ''} of ${job.required.length} required skills`,
    experience: r.parts.experience.excluded ? `Not scored for Assistant Manager posts (${r.experienceYears} yrs on the CV)` : `${r.experienceYears} yrs vs ${r.minExperience} required · ${Math.round(r.expRelevance * 100)}% relevant`,
    nice: `${r.matchedNice.length} of ${job.nice.length} nice-to-have skills`,
    education: r.educationLabel,
    university: `${p.education.institution || 'No university detected'} · ${UNIVERSITY_TIER_LABEL[r.university.tier]} · up to ${r.university.weight} university bonus points`,
    credentials: `${r.relevantCerts.length} relevant certification(s), ${r.relevantProjects.length} project(s)`,
    keywords: `${r.matchedKeywords.length} of ${r.totalKeywords} keywords found`,
  };
  const today = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  const td = { padding: '6px 8px', borderBottom: `1px solid ${LINE}`, fontSize: 12, verticalAlign: 'middle' } as const;

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-w-3xl mx-auto my-4">
        <div className="no-print flex gap-2 justify-end mb-3">
          <button onClick={() => printElement(ref.current)} className="btn-primary px-4 py-2 rounded-lg text-sm">🖨 Print / Save PDF</button>
          <button onClick={() => exportWord(ref.current?.innerHTML || '', `PER_${p.name}`)} className="px-4 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700">⬇ Word</button>
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700">Close</button>
        </div>

        <div ref={ref} className="print-area">
          <div className="print-page" style={{ background: '#fff', color: INK, fontFamily: 'Segoe UI, Arial, sans-serif', fontSize: 13, lineHeight: 1.5, borderRadius: 14, overflow: 'hidden', boxShadow: '0 20px 60px rgba(0,0,0,.4)' }}>
            {/* header band */}
            <table style={{ width: '100%', borderCollapse: 'collapse', background: NAVY }}><tbody><tr>
              <td style={{ padding: '22px 0 22px 28px', width: 78, verticalAlign: 'middle' }}>
                <img src="/ndma_logo.png" alt="NDMA" width={60} height={60} style={{ display: 'block', background: '#fff', borderRadius: 30, padding: 2 }} />
              </td>
              <td style={{ padding: '22px 16px', color: '#fff' }}>
                <div style={{ fontSize: 11, letterSpacing: 2.5, color: '#a5b4fc', fontWeight: 700 }}>EXECUTIVE HR SCREENING BOARD</div>
                <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>Performance Evaluation Report</div>
                <div style={{ fontSize: 12, color: '#c7d2fe', marginTop: 2 }}>{job.title}</div>
              </td>
              <td style={{ padding: '22px 28px', color: '#c7d2fe', textAlign: 'right', fontSize: 11, verticalAlign: 'top' }}>
                <div>{today}</div>
                <div style={{ marginTop: 2 }}>Ref: PER-{c.id.slice(-6).toUpperCase()}</div>
              </td>
            </tr></tbody></table>

            <div style={{ padding: '22px 28px 26px' }}>
              {/* candidate + score */}
              <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody><tr>
                <td style={{ width: 84, verticalAlign: 'top' }}>
                  {c.photo ? <img src={c.photo} alt={p.name} width={72} height={96} style={{ display: 'block', width: 72, height: 96, objectFit: 'cover', borderRadius: 8, border: `1px solid ${LINE}` }} /> : <div style={{ width: 72, height: 72, borderRadius: 16, background: `linear-gradient(135deg, ${INDIGO}, #7c3aed)`, color: '#fff', fontSize: 26, fontWeight: 800, textAlign: 'center', lineHeight: '72px' }}>{initials(p.name)}</div>}
                </td>
                <td style={{ verticalAlign: 'top', paddingLeft: 4 }}>
                  <div style={{ fontSize: 20, fontWeight: 800, color: NAVY }}>{p.name}</div>
                  <div style={{ color: MUTED, fontSize: 12, marginTop: 2 }}>{[p.email, p.phone].filter(Boolean).join('  ·  ') || 'No contact details'}</div>
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    {p.education.label && <Chip tone="plain" text={`${p.education.label}${p.education.field ? ' · ' + p.education.field : ''}`} />}
                    {p.education.institution && <Chip tone="plain" text={p.education.institution} />}
                    <Chip tone="plain" text={`${p.experienceYears} yrs experience`} />
                    {c.referredBy && <Chip tone="warn" text={`Referred by ${c.referredBy}`} />}
                  </div>
                </td>
                <td style={{ width: 130, verticalAlign: 'top' }}>
                  <div style={{ border: `2px solid ${scoreColor(r.total)}`, borderRadius: 14, textAlign: 'center', padding: '10px 6px', background: '#fafafa' }}>
                    <div style={{ fontSize: 34, fontWeight: 800, color: scoreColor(r.total), lineHeight: 1 }}>{r.total}</div>
                    <div style={{ fontSize: 10, color: MUTED }}>out of 100</div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: scoreColor(r.total), marginTop: 4 }}>{r.grade.toUpperCase()}</div>
                  </div>
                </td>
              </tr></tbody></table>

              <Section title="Score breakdown">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{['Factor', 'Weight / cap', 'Score', '', 'Details'].map((h) => <th key={h} style={{ ...td, textAlign: 'left', color: MUTED, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.8 }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {Object.entries(r.parts).map(([k, v]) => (
                      <tr key={k}>
                        <td style={{ ...td, fontWeight: 600 }}>{v.label}</td>
                        <td style={td}>{v.weight}%</td>
                        <td style={{ ...td, fontWeight: 700, color: scoreColor(v.pct) }}>{v.pct}%</td>
                        <td style={{ ...td, width: '22%' }}><Bar pct={v.pct} /></td>
                        <td style={{ ...td, color: MUTED, fontSize: 11 }}>{detail[k]}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ ...td, fontWeight: 600 }}>University preference bonus</td>
                      <td style={td}>+{r.university.weight} pts</td>
                      <td style={{ ...td, fontWeight: 700, color: scoreColor(r.university.pct) }}>{r.university.pct}%</td>
                      <td style={{ ...td, width: '22%' }}><Bar pct={r.university.pct} /></td>
                      <td style={{ ...td, color: MUTED, fontSize: 11 }}>{detail.university}</td>
                    </tr>
                  </tbody>
                </table>
                <div style={{ marginTop: 8 }}>
                  {r.matchedRequired.map((s) => <Chip key={s} tone="ok" text={`✓ ${s}`} />)}
                  {r.relatedRequired.map((s) => <Chip key={s.skill} tone="warn" text={`≈ ${s.skill}`} />)}
                  {r.missingRequired.map((s) => <Chip key={s} tone="bad" text={`✗ ${s}`} />)}
                </div>
              </Section>

              <Section title="Evaluator ratings">
                <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
                  {([['Technical & Domain', c.rating.technical], ['Communication', c.rating.communication], ['Problem Solving', problem], ['Cultural Fit & Leadership', c.rating.culture]] as [string, number][]).map(([l, n]) => (
                    <tr key={l}><td style={{ ...td, width: '55%' }}>{l}</td><td style={td}>{stars(n)}</td><td style={{ ...td, color: MUTED, textAlign: 'right' }}>{n ? `${n}/5` : 'Not rated'}</td></tr>
                  ))}
                </tbody></table>
              </Section>

              <Section title="AI summary">
                <div style={{ background: '#eef2ff', borderLeft: `4px solid ${INDIGO}`, borderRadius: 6, padding: '10px 14px', fontSize: 12.5 }}>{c.summary}</div>
                <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 8, marginTop: 4 }}><tbody><tr>
                  <td style={{ width: '50%', verticalAlign: 'top', background: '#f0fdf4', borderLeft: '4px solid #10b981', padding: '8px 12px', borderRadius: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#047857', marginBottom: 4 }}>STRENGTHS</div>
                    {r.strengths.length ? r.strengths.map((s) => <div key={s} style={{ fontSize: 12, margin: '2px 0' }}>• {s}</div>) : <div style={{ fontSize: 12, color: MUTED }}>—</div>}
                  </td>
                  <td style={{ width: '50%', verticalAlign: 'top', background: '#fff7ed', borderLeft: '4px solid #f97316', padding: '8px 12px', borderRadius: 6 }}>
                    <div style={{ fontSize: 11, fontWeight: 700, color: '#c2410c', marginBottom: 4 }}>WATCH-OUTS</div>
                    {r.weaknesses.length ? r.weaknesses.map((s) => <div key={s} style={{ fontSize: 12, margin: '2px 0' }}>• {s}</div>) : <div style={{ fontSize: 12, color: MUTED }}>—</div>}
                  </td>
                </tr></tbody></table>
              </Section>

              <Section title="Employment history">
                {p.jobs.length ? (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody>
                    {p.jobs.map((j, i) => (
                      <tr key={i}>
                        <td style={{ ...td, fontWeight: 600 }}>{j.title}{j.company && <span style={{ fontWeight: 400, color: MUTED }}> — {j.company}</span>}</td>
                        <td style={{ ...td, color: MUTED, textAlign: 'right', whiteSpace: 'nowrap' }}>{monthLabel(j.start)} – {j.current ? 'Present' : monthLabel(j.end)} ({(j.months / 12).toFixed(1)} yrs)</td>
                      </tr>
                    ))}
                  </tbody></table>
                ) : <div style={{ color: MUTED, fontSize: 12 }}>No structured work history detected.</div>}
              </Section>

              <Section title="Panel notes">
                {c.notes.length ? c.notes.map((n) => <div key={n.id} style={{ fontSize: 12, margin: '3px 0' }}>• {n.text}</div>) : <div style={{ color: MUTED, fontSize: 12 }}>No notes recorded.</div>}
              </Section>

              <Section title="Final decision">
                <div style={{ background: decision[2], border: `2px solid ${decision[1]}`, borderRadius: 12, padding: '14px 18px', textAlign: 'center' }}>
                  <div style={{ fontSize: 22, fontWeight: 800, color: decision[1], letterSpacing: 1 }}>{decision[0]}</div>
                  <div style={{ fontSize: 12, color: INK, marginTop: 2 }}>Score {r.total}/100 — {decision[3]}</div>
                </div>
                <table style={{ width: '100%', marginTop: 44, borderCollapse: 'collapse' }}><tbody><tr>
                  {['Chairperson', 'Member', 'Member'].map((s, i) => (
                    <td key={i} style={{ width: '33%', textAlign: 'center', padding: '0 14px' }}>
                      <div style={{ borderTop: `1px solid ${INK}`, paddingTop: 4, fontSize: 11, color: MUTED }}>{s}</div>
                    </td>
                  ))}
                </tr></tbody></table>
              </Section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

