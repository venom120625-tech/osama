// Parser v2.2 — fully client-side resume parsing (PDF via pdf.js, DOCX via mammoth, TXT).
import { extractSkills } from './skills';
import type { EducationInfo, JobEntry, ParsedCV } from './types';

export const PARSER_VERSION = '2.4';

// ---------------------------------------------------------------- text normalisation

export function normalizeText(t: string): string {
  return t
    .replace(/\r/g, '')
    .replace(/(\w)-\n(\w)/g, '$1$2')
    .replace(/[‐-―−]/g, '-')
    .replace(/[•●▪◦‣⁃■]/g, '•')
    .replace(/ /g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------------------------------------------------------------- sections

type Section = 'experience' | 'education' | 'certifications' | 'projects' | 'languages' | 'skills' | 'other';

const HEADINGS: [Section, RegExp][] = [
  ['experience', /^(work|professional|employment|relevant|career)?\s*(experience|history)|^employment|^work history|^career (summary|history)/i],
  ['education', /^(academic|educational)?\s*(qualifications?|background|education)|^education|^academics/i],
  ['certifications', /^(certifications?|certificates?|licen[sc]es?|courses|trainings?|professional development)/i],
  ['projects', /^(academic |key |personal |selected )?projects?/i],
  ['languages', /^languages?\b/i],
  ['skills', /^(technical |key |core )?(skills?|competenc(y|ies)|expertise|technologies)/i],
  ['other', /^(summary|profile|objective|about|references?|interests?|hobbies|personal (details|information|profile)|declaration|achievements?|awards?|publications?)/i],
];

export function splitSections(text: string): Record<Section, string[]> {
  const out: Record<Section, string[]> = { experience: [], education: [], certifications: [], projects: [], languages: [], skills: [], other: [] };
  let cur: Section | null = null;
  for (const line of text.split('\n')) {
    const t = line.trim();
    if (!t) continue;
    const head = t.replace(/:$/, '');
    if (t.length <= 45 && !/[.;,]$/.test(t) && !t.startsWith('•')) {
      const hit = HEADINGS.find(([, re]) => re.test(head) && head.split(/\s+/).length <= 5);
      if (hit) {
        cur = hit[0];
        continue;
      }
    }
    if (cur) out[cur].push(t);
  }
  return out;
}

// ---------------------------------------------------------------- contact + personal

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';
const monthIdx = (m: string) => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3).toLowerCase());

function parseName(text: string, fileName: string): string {
  const lines = text.split('\n').slice(0, 8);
  const bad = /resume|curriculum|vitae|\bcv\b|profile|summary|objective|contact|address|email|phone|experience|education|skills|engineer|manager|developer|analyst|officer/i;
  for (const l of lines) {
    const t = l.trim().replace(/[,|].*$/, '').trim();
    const w = t.split(/\s+/);
    if (w.length < 2 || w.length > 4 || /[\d@:/]/.test(t) || bad.test(t)) continue;
    if (w.every((x) => /^[A-Z][a-zA-Z.'-]*$/.test(x) || /^[A-Z.'-]+$/.test(x))) {
      return w.map((x) => (x === x.toUpperCase() && x.length > 2 ? x[0] + x.slice(1).toLowerCase() : x)).join(' ');
    }
  }
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[-_.]+/g, ' ').replace(/\b(cv|resume|curriculum vitae)\b/gi, '').replace(/\s+/g, ' ').trim();
  return base ? base.replace(/\b\w/g, (c) => c.toUpperCase()) : 'Unknown Candidate';
}

function parsePhone(text: string): string {
  const cands = text.match(/(?:\+|00)?\d[\d\s\-().]{8,17}\d/g) || [];
  for (const c of cands) {
    if (/^\d{5}-\d{7}-\d$/.test(c.trim())) continue;
    const d = c.replace(/\D/g, '');
    if (d.length >= 10 && d.length <= 14 && !/^(19|20)\d{2}/.test(d)) return c.trim();
  }
  return '';
}

function parseDob(text: string): { dob: string; age: number | null } {
  const m = text.match(/(?:date of birth|d\.?o\.?b\.?|born)\s*[:\-]?\s*([^\n]{6,30})/i);
  if (!m) return { dob: '', age: null };
  const s = m[1];
  let y = 0, mo = 0, d = 1;
  let r = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s/.-]+(\w{3,9})[\s/.,-]+(\d{4})/);
  if (r) {
    d = +r[1];
    mo = /^\d+$/.test(r[2]) ? +r[2] - 1 : monthIdx(r[2]);
    y = +r[3];
  } else if ((r = s.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) {
    d = +r[1]; mo = +r[2] - 1; y = +r[3]; // day-first
  } else if ((r = s.match(/(\w{3,9})\s+(\d{1,2}),?\s+(\d{4})/))) {
    mo = monthIdx(r[1]); d = +r[2]; y = +r[3];
  } else return { dob: '', age: null };
  if (mo < 0 || y < 1940 || y > new Date().getFullYear() - 14) return { dob: '', age: null };
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() < mo || (now.getMonth() === mo && now.getDate() < d)) age--;
  return { dob: `${String(d).padStart(2, '0')}/${String(mo + 1).padStart(2, '0')}/${y}`, age };
}

function parsePersonal(text: string) {
  const father = text.match(/(?:father'?s?\s*name|s\/o|son of|d\/o|daughter of)\s*[:\-]?\s*([A-Z][A-Za-z.' ]{2,40})/i);
  const cnic = text.match(/\b\d{5}-\d{7}-\d\b/);
  const dom = text.match(/domicile\s*[:\-]?\s*([A-Za-z ]{3,30})/i);
  const addr = text.match(/(?:mailing address|postal address|current address|address)\s*[:\-]?\s*([^\n]{8,120})/i);
  return {
    fatherName: father ? father[1].trim().replace(/\s{2,}.*/, '') : '',
    cnic: cnic ? cnic[0] : '',
    domicile: dom ? dom[1].trim() : '',
    address: addr ? addr[1].trim() : '',
    ...parseDob(text),
  };
}

// ---------------------------------------------------------------- work history

const NOW = () => new Date().getFullYear() * 12 + new Date().getMonth();
const DATE_PART = `(?:(?:${MONTHS})[a-z]*\\.?,?\\s*\\d{4}|\\d{1,2}\\s*[/.-]\\s*\\d{4}|\\d{4})`;
const RANGE_RE = new RegExp(`(${DATE_PART})\\s*(?:-|–|—|to|until|till)\\s*(${DATE_PART}|present|current|till date|to date|now|ongoing|date)`, 'i');
const DEGREE_LINE = /\b(b\.?sc?|b\.?e\.?|b\.?tech|bachelor|master|m\.?sc?|m\.?phil|mba|ph\.?d|intermediate|matric|f\.?sc|hssc|ssc|a-?level|o-?level|diploma|degree|university|college|school|cgpa|gpa)\b/i;

function toMonth(s: string, isEnd: boolean): number {
  let m = s.match(new RegExp(`(${MONTHS})[a-z]*\\.?,?\\s*(\\d{4})`, 'i'));
  if (m) return +m[2] * 12 + monthIdx(m[1]);
  m = s.match(/(\d{1,2})\s*[/.-]\s*(\d{4})/);
  if (m) return +m[2] * 12 + Math.min(11, Math.max(0, +m[1] - 1));
  m = s.match(/(\d{4})/);
  if (m) return +m[1] * 12 + (isEnd ? 11 : 0);
  return NOW();
}

function splitTitleCompany(s: string): { title: string; company: string } {
  const clean = s.replace(/[|•(),:-]+$/g, '').replace(/^[|•\s,:-]+/, '').trim();
  let m = clean.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (m) return { title: m[1].trim(), company: m[2].trim() };
  m = clean.match(/^(.+?)\s*[|]\s*(.+)$/) || clean.match(/^(.+?)\s+[-–—]\s+(.+)$/) || clean.match(/^(.+?),\s+(.+)$/);
  if (m) return { title: m[1].trim(), company: m[2].trim() };
  return { title: clean, company: '' };
}

const TITLE_WORDS = /(engineer|manager|developer|analyst|officer|lead|director|consultant|specialist|coordinator|assistant|executive|architect|designer|administrator|scientist|researcher|lecturer|teacher|accountant|supervisor|head|associate|programmer|technician|representative|trainer)/i;

export function unionMonths(jobs: { start: number; end: number }[]): number {
  const iv = jobs.map((j) => [j.start, j.end] as [number, number]).sort((a, b) => a[0] - b[0]);
  let total = 0, cs = -1, ce = -1;
  for (const [s, e] of iv) {
    if (cs < 0) { cs = s; ce = e; }
    else if (s <= ce) ce = Math.max(ce, e);
    else { total += ce - cs; cs = s; ce = e; }
  }
  if (cs >= 0) total += ce - cs;
  return total;
}

function parseJobs(text: string, sec: ReturnType<typeof splitSections>): JobEntry[] {
  const src = sec.experience.length ? sec.experience : text.split('\n').filter((l) => !sec.education.includes(l.trim()));
  const jobs: JobEntry[] = [];
  const now = NOW();
  for (let i = 0; i < src.length; i++) {
    const line = src[i];
    const m = line.match(RANGE_RE);
    if (!m) continue;
    const idx = m.index ?? 0;
    // the applicant portal writes one job per line, "Title | Organization | Duties | Jan 2016 – Dec 2023": the dates
    // come last, after duties of any length, so the "buried mid-sentence" rule must not drop these lines
    const parts = line.split(' | ');
    const portal = parts.length >= 2 && idx >= line.lastIndexOf(' | ');
    if (!portal && line.length > 140 && idx > 60) continue; // range buried mid-sentence
    if (!portal && DEGREE_LINE.test(line) && !TITLE_WORDS.test(line)) continue;
    const start = toMonth(m[1], false);
    const cur = /present|current|till date|to date|now|ongoing|date/i.test(m[2]);
    let end = cur ? now : toMonth(m[2], true);
    if (end > now) end = now;
    if (end < start || start / 12 < 1970 || start > now) continue;
    const rest = (line.slice(0, idx) + ' ' + line.slice(idx + m[0].length)).trim();
    let head = portal ? parts[0] : rest;
    if (head.replace(/[^A-Za-z]/g, '').length < 3) head = i > 0 ? src[i - 1] : '';
    if (DEGREE_LINE.test(head) && !TITLE_WORDS.test(head)) continue;
    const { title, company } = portal ? { title: parts[0].trim(), company: parts.length >= 3 ? parts[1].trim() : '' } : splitTitleCompany(head);
    if (!title || title.length > 90) continue;
    const desc: string[] = portal && parts.length > 3 ? [parts.slice(2, -1).join(' | ')] : [];
    for (let k = i + 1; k < src.length && desc.length < 3; k++) {
      if (RANGE_RE.test(src[k])) break;
      if (src[k].startsWith('•')) desc.push(src[k].replace(/^•\s*/, ''));
      else if (!TITLE_WORDS.test(src[k]) || src[k].length > 60) desc.push(src[k]);
      else break;
    }
    if (/\b(intern|internship|trainee)\b/i.test(title)) continue;
    jobs.push({ title, company, start, end, current: cur, months: Math.max(1, end - start), text: desc.join(' ') });
  }
  const seen = new Set<string>();
  return jobs
    .filter((j) => { const k = `${j.title.toLowerCase()}|${j.start}|${j.end}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => b.end - a.end || b.start - a.start);
}

// ---------------------------------------------------------------- education

const FIELD_WORDS = 'computer|software|electrical|electronics?|mechanical|civil|telecom\\w*|information|data|artificial|geo\\w*|remote|environmental|business|management|finance|accounting|economics|physics|mathematics|statistics|engineering|science|arts|commerce|law|medicine|hr|human|marketing|design|network\\w*|cyber\\w*|mechatronics|aerospace|chemical|industrial|public|urban|disaster';

export function parseEducation(text: string, sec?: ReturnType<typeof splitSections>): EducationInfo {
  const eduSec = !!(sec && sec.education.length);
  const src = eduSec ? sec!.education.join('\n') : text;
  const lines = src.split('\n');
  let best: EducationInfo = { level: 0, label: '', field: '', institution: '', year: null };
  const F = `(?:${FIELD_WORDS})`;
  const tests: [number, string, RegExp][] = [
    [4, 'PhD', /\b(ph\.?\s?d\.?|doctorate|doctor of philosophy)\b/i],
    [3, 'Master', /\b(master'?s?|m\.?sc\.?|m\.?phil|m\.?tech|m\.?eng|mba|m\.?b\.?a\.?|ms\s*\(?\s*(?:in\s+)?computer|18\s*years?\s*(?:of\s*)?education)\b/i],
    [3, 'Master', new RegExp(`\\b(?:ms|m\\.s\\.?|me|m\\.e\\.?)\\s*(?:\\(|in\\b|-|:)\\s*${F}`, 'i')],
    [2, 'Bachelor', /\b(bachelor'?s?|b\.?sc\.?|b\.?tech|b\.?eng|bba|b\.?com|mbbs|16\s*years?\s*(?:of\s*)?education)\b/i],
    [2, 'Bachelor', new RegExp(`\\b(?:bs|b\\.s\\.?|be|b\\.e\\.?)\\s*(?:\\(|in\\b|-|:|\\s)\\s*${F}`, 'i')],
    // Bare "BA", "FA" and "ICS" only in the education section: elsewhere they are often Business Analyst, Industrial Control Systems…
    [2, 'Bachelor', eduSec ? /\bB\.?\s?A\b/ : /\bB\.\s?A\b|\bBA\b(?=\s*(?:\(|in\b|-|–|:|,|\/|\d|Hons|$))/m],
    [1, 'Intermediate', /\b(intermediate|f\.?sc|a-?levels?|hssc)\b/i],
    [1, 'Intermediate', eduSec ? /\b(?:F\.?\s?A|ICS|I\.?\s?Com)\b/ : /\bF\.\s?A\b|\bI\.\s?Com\b/],
    [1, 'Diploma', /\b(diploma|dae|associate degree)\b/i],
  ];
  let bestLine = '';
  for (const l of lines) {
    for (const [lvl, label, re] of tests) {
      if (re.test(l) && lvl > best.level) {
        best = { ...best, level: lvl, label };
        bestLine = l;
      }
    }
  }
  if (!best.level) return best;
  const ctx = [bestLine, lines[lines.indexOf(bestLine) + 1] || ''].join(' ');
  const fmIn = ctx.match(/\bin\s+([A-Z][A-Za-z&]*(?:\s+[A-Za-z&]+){0,4})/);
  const fm2 = ctx.match(new RegExp(`\\b(${F}[A-Za-z ]{0,30}?)(?=\\s*(?:[,(|\\-]|from|at|\\d{4}|$))`, 'i'));
  const fmOf = ctx.match(/\bof\s+([A-Z][A-Za-z&]*(?:\s+[A-Za-z&]+){0,4})/);
  best.field = (fmIn?.[1] || fm2?.[1] || fmOf?.[1] || '').replace(/\s+(from|at|university|college|institute)\b.*$/i, '').replace(/[,\s]+$/, '').trim();
  const im = (ctx + ' ' + lines.join(' ')).match(/((?:[A-Z][A-Za-z&.]+\s+){0,4}(?:University|Institute|College|Academy)(?:\s+of\s+[A-Z][A-Za-z&]+(?:\s+[A-Z][A-Za-z&]+){0,3})?|\b(?:NUST|FAST|COMSATS|LUMS|UET|GIKI|PIEAS|NED|IBA|SZABIST|IIUI|QAU|PU|BZU)\b)/);
  best.institution = im ? im[1].trim() : '';
  const years = (t: string) => (t.match(/\b(?:19[8-9]\d|20[0-3]\d)\b/g) || []).map(Number);
  const ys = years(bestLine).length ? years(bestLine) : years(ctx);
  best.year = ys.length ? ys[ys.length - 1] : null;
  return best;
}

// ---------------------------------------------------------------- other lists

const IMPACT_VERB = /(led|managed|built|developed|designed|implemented|reduced|improved|increased|delivered|deployed|launched|optimi[sz]ed|automated|achieved|saved|generated|scaled|migrated|created|established)/i;
const METRIC = /(\d+\s*%|\$\s*\d|rs\.?\s*\d|pkr\s*\d|\d+\s*(?:k|m|million|billion)\b|\bteam of \d+|\d+\+?\s*(?:users|clients|members|engineers|projects|people|sites|stations))/i;
const INLINE_CERTS = /\b(AWS Certified[\w \-]{0,40}|Azure (?:Fundamentals|Administrator|Developer)[\w \-]{0,20}|PMP|PRINCE2|CCNA|CCNP|CISSP|CEH|ArcGIS Certified[\w \-]{0,30}|Google (?:Data|Cloud)[\w \-]{0,30}Certificate|Certified Scrum Master|CSM|ITIL[\w \-]{0,10}|CompTIA[\w+ \-]{0,15}|TensorFlow Developer Certificate|ACCA|CPA|CFA)\b/g;
const LANGS = ['english', 'urdu', 'punjabi', 'sindhi', 'pashto', 'balochi', 'arabic', 'hindi', 'french', 'german', 'chinese', 'turkish', 'persian', 'spanish'];

function bullets(lines: string[], max: number): string[] {
  return lines.map((l) => l.replace(/^•\s*/, '').trim()).filter((l) => l.length > 3 && l.length < 200).slice(0, max);
}

// ---------------------------------------------------------------- main

export function parseText(text: string, fileName = ''): ParsedCV {
  const sec = splitSections(text);
  const jobs = parseJobs(text, sec);
  let years = Math.round((unionMonths(jobs) / 12) * 10) / 10;
  if (!jobs.length) {
    const m = text.match(/(\d{1,2}(?:\.\d)?)\+?\s*(?:years?|yrs?)(?:\s+of)?\s+(?:relevant\s+|professional\s+|work\s+|industry\s+)?experience/i);
    if (m && !/education/i.test(m[0])) years = +m[1];
  }
  const email = (text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [''])[0];
  const linkedin = (text.match(/(?:https?:\/\/)?(?:www\.)?linkedin\.com\/[^\s,)]+/i) || [''])[0];
  const github = (text.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s,)]+/i) || [''])[0];
  const portfolio = (text.match(/https?:\/\/(?!(?:www\.)?(?:linkedin|github)\.com)[^\s,)]+/i) || [''])[0];

  const certs = new Set<string>(bullets(sec.certifications, 12));
  for (const m of text.matchAll(INLINE_CERTS)) certs.add(m[0].trim());

  const langLines = sec.languages.join(' ').toLowerCase() + ' ' + (text.match(/languages?\s*[:\-]\s*([^\n]+)/i)?.[1] || '').toLowerCase();
  const languages = LANGS.filter((l) => new RegExp(`\\b${l}\\b`).test(langLines)).map((l) => l[0].toUpperCase() + l.slice(1));

  const kpis = text.split('\n').map((l) => l.replace(/^•\s*/, '').trim()).filter((l) => l.length > 15 && l.length < 220 && IMPACT_VERB.test(l) && METRIC.test(l)).slice(0, 8);

  return {
    parserVersion: PARSER_VERSION,
    name: parseName(text, fileName),
    email,
    phone: parsePhone(text),
    linkedin,
    github,
    portfolio,
    ...parsePersonal(text),
    jobs,
    experienceYears: years,
    latestRole: jobs[0]?.title || '',
    education: parseEducation(text, sec),
    certifications: [...certs].slice(0, 12),
    projects: bullets(sec.projects, 8),
    languages,
    skills: extractSkills(text),
    kpis,
  };
}

export const Parser = { parseText, PARSER_VERSION };
