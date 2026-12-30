import { ratingAverage } from './ratings';
import type { Candidate, Job } from './types';

const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

export function exportCsv(job: Job, cands: Candidate[], filename?: string) {
  const head = ['Rank', 'Name', 'Email', 'Phone', 'LinkedIn', 'GitHub', 'Score', 'Grade', 'Stage', 'Experience', 'Latest Role', 'Education', 'Field', 'Institution', 'University tier score', 'University bonus cap (points)', 'Grad Year', 'Certs', 'Languages', 'Rating', 'Matched Skills', 'Missing', 'Notes', 'File'];
  const ranked = [...cands].sort((a, b) => b.result.total - a.result.total);
  const rows = ranked.map((c, i) => {
    const p = c.parsed;
    const rating = ratingAverage(c);
    const avg = rating ? rating.toFixed(1) : '';
    return [i + 1, p.name, p.email, p.phone, p.linkedin, p.github, c.result.total, c.result.grade, c.stage, p.experienceYears, p.latestRole, p.education.label, p.education.field, p.education.institution, c.result.university.pct, c.result.university.weight, p.education.year ?? '', p.certifications.length, p.languages.join('; '), avg, c.result.matchedRequired.join('; '), c.result.missingRequired.join('; '), c.notes.map((n) => n.text).join(' | '), c.fileName].map(q).join(',');
  });
  const blob = new Blob(['﻿' + [head.map(q).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename || `${job.title.replace(/\W+/g, '_')}_candidates.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}
