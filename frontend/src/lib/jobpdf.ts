// JobPDF: detect the posts in a vacancy announcement and turn each into a job preset.
// PDFs with ruled tables (NDMA notices: a summary table of posts, then a Designation | Qualification & Experience |
// Job Descriptions | Age table) are read cell by cell from the page layout; anything else falls back to plain text.
import type { JobPreset } from './jobData';
import type { PageLayout, Rule, TextPiece } from './pdflayout';
import { autoKeywords } from './scorer';
import { extractSkills } from './skills';
import type { EduReq } from './types';

/** A detected post: the scoring preset plus what the announcement says about pay scale, vacancies and age. */
export interface DetectedJob extends JobPreset {
  packageEquivalent: string; // e.g. "PPS-08"; '' when not stated
  vacancies: number;
  ageLimit: string; // e.g. "22-30 years"; '' when not stated
}

const ROLE_WORDS = /\b(manager|engineer|officer|analyst|developer|specialist|coordinator|director|consultant|scientist|architect|administrator|assistant|executive|supervisor|lead|head|programmer|designer|technician|accountant|researcher|advisor|adviser|inspector|auditor|controller|expert|instructor|lecturer|secretary|clerk|operator)\b/i;
const SMALL = new Set(['of', 'and', 'in', 'for', 'the', 'to', 'on', 'with', 'at', 'a', 'an', '&', '/', 'or', 'vs']);
const BAD_LINE = /^(page\b|apply\b|last date|how to|note\b|eligibility|terms\b|instructions|application\b|advertisement|no\.|dated|government of|national disaster|prime minister|sr\.?\s*no|s\.?\s*no|total\b|post\s*name|name of|qualification|experience|age limit|the candidates|candidates (should|must)|interested|please|kindly|all\b|for further|website|email|e-mail|contact)/i;
const SENTENCE_WORDS = /\b(is|are|will|shall|should|must|may|has|have|can|be|been|being|was|were|who|which|that|their|your|our|we)\b/i;
const PREFERRED = /\b(prefer(red|able|ably)?|desirable|advantage|added advantage|nice to have|plus)\b/i;
const MAX_DESCRIPTION = 7900; // the server accepts 8000

// generic notice wording that says nothing about the role
const NOISE = new Set('yrs exp his her day qualification qualifications master masters bachelor bachelors degree degrees education field fields related relevant recognized university universities candidate candidates minimum maximum age posts post contract basis apply application preferred required knowledge experience years year good strong ability skills'.split(' '));

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** A short Title Case line that contains a role word, e.g. "Assistant Manager IoT Systems". */
function titleFrom(line: string): string | null {
  let t = line.trim();
  t = t.replace(/^(?:post\s*\d*\s*[:\-.)]?\s*|\d+\s*[.)\-:]\s*|[•\-*]\s*)/i, ''); // numbering / bullets
  t = t.replace(/\s*[\(\[]?\b(PPS|BPS|BS|Rs|PKR)\b.*$/i, ''); // scale / salary tail
  t = t.replace(/\s+\d+\s*(posts?|vacanc\w+)?\s*$/i, ''); // trailing post count
  t = t.replace(/[\s:,\-–—]+$/, '').trim();
  if (t.length < 8 || t.length > 110) return null;
  if (/[.;]$/.test(t) || BAD_LINE.test(t)) return null;
  const words = t.split(/\s+/);
  if (words.length < 2 || words.length > 13) return null;
  if (!ROLE_WORDS.test(t)) return null;
  if (words.filter((w) => SENTENCE_WORDS.test(w) && !/^[A-Z]/.test(w)).length > 0) return null;
  // Title Case: every significant word starts with an uppercase letter/digit/bracket
  const ok = words.every((w) => SMALL.has(w.toLowerCase()) || /^[A-Z0-9(\[&\/]/.test(w));
  return ok ? t : null;
}

/** Years of experience required, from the qualification statements (one per item). A range ("10 - 12 years") needs
 *  its lower bound; alternative routes ("BS with 6 yrs and MS with 4 yrs") need the larger figure a bachelor must have. */
export function experienceFrom(items: string[]): number {
  let best = 0;
  for (const raw of items) {
    const s = raw
      .replace(/\d{1,2}\s*(?:years?|yrs?)\s*(?:of\s*)?(?:formal\s*)?(?:education|schooling|degree|program)/gi, ' ')
      .replace(/\d{1,2}\s*[-–]?\s*years?\s+(?:bs|bachelor'?s?|degree|program)\b/gi, ' ');
    if (!/\bexp(?:erience[ds]?|\.)?\b|\bminimum\b|\bat least\b|\bwith\s+(?:minimum\s+|at least\s+)?\d/i.test(s)) continue;
    for (const m of s.matchAll(/(\d{1,2})(?:\s*(?:[-–—]|to)\s*\d{1,2})?\s*\+?\s*(?:years?|yrs?)(?![a-z])/gi)) {
      if (/\bage\b[^.;]{0,15}$/i.test(s.slice(0, m.index))) continue;
      const n = +m[1];
      if (n > 0 && n <= 40) best = Math.max(best, n);
    }
  }
  return Math.min(30, best);
}

/** The lowest degree the post accepts ("MS/ BS" -> bachelor); preferred extras do not raise it. */
export function educationFrom(items: string[]): EduReq {
  const use = items
    .filter((s) => !PREFERRED.test(s))
    .join(' ')
    .replace(/\bMS[- ]?(Office|Word|Excel|PowerPoint|Teams|Project|Access|Outlook)\b/gi, ' ')
    .replace(/\bafter\s+16\s*years?/gi, ' ');
  // Intermediate level (F.Sc / FA / DAE): the lowest the post accepts, so it is checked before the degrees; "Matric /
  // Intermediate" accepts Matric, which is below every option, so it stays 'none'.
  const fsc = /\bf\.\s?sc\b|\bfsc\b|\bpre-?(?:engineering|medical)\b/i.test(use);
  const fa = /\bF\.\s?A\b|\bFA\b/.test(use);
  const dae = /\bdae\b|\bdiploma of associate engineer/i.test(use);
  if (!/\bmatric(?:ulation)?\b|\bssc\b/i.test(use) && (fsc || fa || dae || /\bintermediate\s*(?:\/|\(|,|pass|certificate|education|or\s+equivalent|with\b|from\b)|\bhssc\b|\b12\s*years?\s*(?:of\s*)?(?:education|schooling)\b/i.test(use))) return fsc ? 'fsc' : fa ? 'fa' : dae ? 'dae' : 'fsc';
  if (/\bbachelor|\b16\s*years?\b|\bb\.\s?(?:sc|s|e|a|com|tech)\b/i.test(use) || /\b(?:BS|BSc|BSC|BE|BA|BCom|BBA|BCS|BSCS|BTech)\b/.test(use)) return 'bachelor';
  if (/\bmaster|\b18\s*years?\b|\bm\.\s?(?:sc|s|a|phil)\b|\bmphil\b/i.test(use) || /\b(?:MS|MSc|MSC|MA|MBA|MCS|MPhil)\b/.test(use)) return 'master';
  if (/\b(ph\.?d|doctorate)\b/i.test(use)) return 'phd';
  return 'none';
}

function makePreset(title: string, body: string): JobPreset {
  const sentences = body.split(/(?<=[.;:])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const preferred = sentences.filter((s) => PREFERRED.test(s)).join(' ');
  const main = sentences.filter((s) => !PREFERRED.test(s)).join(' ');

  const requiredAll = extractSkills(main + ' ' + title);
  const required = requiredAll.slice(0, 10);
  const nice = extractSkills(preferred).filter((s) => !required.includes(s)).slice(0, 8);

  const description = body.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, MAX_DESCRIPTION);
  const keywords = autoKeywords(body + ' ' + body, [...required, ...nice]).filter((k) => !NOISE.has(k)).slice(0, 6);

  return { title, minExperience: experienceFrom(sentences), required, nice, education: educationFrom(sentences), keywords, description };
}

const pps = (scale: string) => (/^\d{1,2}$/.test(scale) ? `PPS-${scale.padStart(2, '0')}` : '');

// ---------------------------------------------------------------- ruled tables (PDF page layout)

type Item = { text: string; sub: boolean; bullet: boolean };
interface Band { cells: Item[][]; bounds: number[]; top: number }

const BULLETS = /^[-•●▪◦‣⁃■□➢➤►▸✓✔✗❖]/;
const SUB_BULLETS = /^[◦‣➢➤►▸✓✔✗❖]/;
const letters = (s: string) => (s.match(/[a-z]/gi) || []).length;

/** Join a wrapped line onto the text before it: a line ending in a hyphen ("HEC-" + "recognized") keeps it and adds no space. */
const joinWrapped = (a: string, b: string) => (!a ? b : !b ? a : /[A-Za-z0-9]-$/.test(a) ? a + b : `${a} ${b}`);

/** The lines of one cell, as bullet items (or one paragraph). Fragments of a word ("P" + "ost") are joined without a space. */
function cellItems(pieces: TextPiece[]): Item[] {
  const sorted = [...pieces].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: TextPiece[][] = [];
  for (const p of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last[0].y - p.y) <= Math.max(2, (p.h || 10) * 0.45)) last.push(p);
    else lines.push([p]);
  }
  const items: Item[] = [];
  for (const line of lines) {
    line.sort((a, b) => a.x - b.x);
    let text = '';
    let end = -Infinity;
    let space = false;
    for (const p of line) {
      if (!p.s.trim()) { space = true; continue; }
      const gap = p.x - end;
      if (text && (space || gap > Math.max(0.8, (p.h || 10) * 0.12) || /\s$/.test(text) || /^\s/.test(p.s))) text += ' ';
      text += p.s;
      end = p.x + p.w;
      space = false;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const bullet = BULLETS.test(text) && (text.length === 1 || /^.\s/u.test(text) || /^[-]/.test(text));
    if (bullet) {
      const sub = SUB_BULLETS.test(text);
      const rest = text.slice(1).trim();
      items.push({ text: rest, sub, bullet: true });
    } else if (items.length) items[items.length - 1].text = joinWrapped(items[items.length - 1].text, text);
    else items.push({ text, sub: false, bullet: false });
  }
  return items.filter((i) => i.text);
}

/** Group a page's ruled lines into table rows ("bands"): the horizontal borders that meet vertical ones, split into
 *  cells by the vertical borders crossing each row. */
function pageBands(page: PageLayout): Band[] {
  const near = (a: number, b: number, d: number) => Math.abs(a - b) <= d;
  // vertical borders, clustered by x, with the y-ranges they cover
  const vx: { x: number; spans: Rule[] }[] = [];
  for (const r of [...page.vRules].sort((a, b) => a.x1 - b.x1)) {
    const c = vx.find((v) => near(v.x, r.x1, 3));
    if (c) c.spans.push(r); else vx.push({ x: r.x1, spans: [r] });
  }
  const touches = (x: number, y: number) => vx.some((v) => near(v.x, x, 3) && v.spans.some((s) => s.y1 - 3 <= y && y <= s.y2 + 3));
  // horizontal borders: segments at the same height merged; underlines inside a cell meet no vertical border
  const hy: { y: number; x1: number; x2: number }[] = [];
  for (const r of [...page.hRules].sort((a, b) => b.y1 - a.y1)) {
    const c = hy.find((h) => near(h.y, r.y1, 1.5));
    if (c) { c.x1 = Math.min(c.x1, r.x1); c.x2 = Math.max(c.x2, r.x2); } else hy.push({ y: r.y1, x1: r.x1, x2: r.x2 });
  }
  const borders = hy.filter((h) => vx.filter((v) => v.x >= h.x1 - 3 && v.x <= h.x2 + 3 && touches(v.x, h.y)).length >= 2);

  const bands: (Band & { bottom: number; left: number; right: number })[] = [];
  for (let i = 0; i + 1 < borders.length; i++) {
    const top = borders[i].y;
    const bottom = borders[i + 1].y;
    if (top - bottom < 3) continue;
    const height = top - bottom;
    const bounds = vx
      .filter((v) => v.spans.reduce((n, s) => n + Math.max(0, Math.min(s.y2, top) - Math.max(s.y1, bottom)), 0) >= height * 0.5)
      .map((v) => v.x)
      .sort((a, b) => a - b);
    if (bounds.length < 2) continue;
    bands.push({ top, bottom, left: bounds[0], right: bounds[bounds.length - 1], bounds, cells: [] });
  }
  // the application form at the end of a notice has tables of its own: nothing from its heading down is read
  const form = page.pieces.filter((p) => /application\s+form/i.test(p.s)).map((p) => p.y);
  const formTop = form.length ? Math.max(...form) : -Infinity;
  const buckets = bands.map((b) => b.bounds.slice(1).map(() => [] as TextPiece[]));
  for (const p of page.pieces) {
    const cy = p.y + (p.h || 10) * 0.3;
    const x = p.x + Math.min(1, p.w / 2);
    const bi = bands.findIndex((b) => cy < b.top && cy > b.bottom && x >= b.left - 1 && x <= b.right + 1);
    if (bi < 0) continue;
    const col = Math.max(0, bands[bi].bounds.findIndex((bx, k) => x >= bx - 1 && x < (bands[bi].bounds[k + 1] ?? Infinity)));
    buckets[bi][Math.min(col, buckets[bi].length - 1)].push(p);
  }
  bands.forEach((b, i) => { b.cells = buckets[i].map(cellItems); });
  return bands.filter((b) => b.top > formTop);
}

const cellText = (items: Item[]) => items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim();
const sameColumns = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 15);
const findCol = (heads: string[], re: RegExp, not?: RegExp) => heads.findIndex((h) => re.test(h) && !(not && not.test(h)));

interface SummaryRow { title: string; scale: string; vacancies: number }
interface DetailRow { designation: string; qualification: Item[]; duties: Item[]; age: string }

/** The summary table ("Ser | Name of Post | Package | Vacancies") and the detail table, read from the ruled rows. */
function readTables(pages: PageLayout[]): { summary: SummaryRow[]; details: DetailRow[] } {
  const summary: SummaryRow[] = [];
  const details: DetailRow[] = [];
  let mode: 'none' | 'summary' | 'detail' = 'none';
  let sCols = { name: -1, scale: -1, vac: -1, bounds: [] as number[] };
  let dCols = { desig: -1, qual: -1, duties: -1, age: -1, bounds: [] as number[] };
  for (const page of pages) {
    for (const band of pageBands(page)) {
      const heads = band.cells.map((c) => cellText(c).toLowerCase());
      const all = heads.join(' | ');
      if (band.cells.length >= 3 && /designation|name of (the )?post|post name/.test(all) && /qualification|job description|duties|responsibilit/.test(all)) {
        mode = 'detail';
        dCols = {
          desig: findCol(heads, /designation|name of|post/),
          qual: findCol(heads, /qualification|eligibility|experience/),
          duties: findCol(heads, /job description|duties|responsibilit|description/, /qualification/),
          age: findCol(heads, /\bage\b/),
          bounds: band.bounds,
        };
        continue;
      }
      if (band.cells.length >= 3 && /name of (the )?post|post name|designation/.test(all) && /vacanc|no\.? of posts|number of posts/.test(all)) {
        mode = 'summary';
        sCols = { name: findCol(heads, /name of|post name|designation/), scale: findCol(heads, /package|pps|bps|scale|grade|pay/), vac: findCol(heads, /vacanc|no\.? of|number/), bounds: band.bounds };
        continue;
      }
      if (mode === 'summary' && sameColumns(band.bounds, sCols.bounds)) {
        const name = cellText(band.cells[sCols.name] || []);
        if (!name || /^total\b/i.test(heads[0]) || /^total\b/i.test(name) || letters(name) < 3) continue;
        const num = (k: number) => (cellText(band.cells[k] || []).match(/\d{1,4}/) || [''])[0];
        summary.push({ title: name, scale: sCols.scale >= 0 ? num(sCols.scale) : '', vacancies: +(sCols.vac >= 0 ? num(sCols.vac) : '') || 1 });
        continue;
      }
      if (mode === 'detail' && sameColumns(band.bounds, dCols.bounds)) {
        const designation = cellText(band.cells[dCols.desig] || []);
        const row: DetailRow = {
          designation,
          qualification: band.cells[dCols.qual] || [],
          duties: dCols.duties >= 0 ? band.cells[dCols.duties] || [] : [],
          age: dCols.age >= 0 ? cellText(band.cells[dCols.age] || []) : '',
        };
        const prev = details[details.length - 1];
        // a row continued from the previous page: its designation cell is empty or a fragment ("7" of "PPS-7")
        if (prev && letters(designation) < 3) {
          prev.designation = joinWrapped(prev.designation.replace(/\s+$/, ''), designation);
          for (const k of ['qualification', 'duties'] as const) {
            const [first, ...rest] = row[k];
            // text that continues the last item of the previous page has no bullet of its own
            if (first && !first.bullet && prev[k].length) prev[k][prev[k].length - 1] = { ...prev[k][prev[k].length - 1], text: joinWrapped(prev[k][prev[k].length - 1].text, first.text) };
            else if (first) prev[k].push(first);
            prev[k].push(...rest);
          }
          prev.age ||= row.age;
        } else if (letters(designation) >= 3) details.push(row);
      }
    }
  }
  return { summary, details };
}

/** "General Manager NGT/ Management)" -> "General Manager NGT/ Management": tidy spacing and unbalanced brackets. */
function cleanTitle(s: string): string {
  const t = s.replace(/\s+/g, ' ').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/([–—])\(/g, '$1 (').trim();
  let depth = 0;
  let out = '';
  for (const ch of t) {
    if (ch === '(') depth++;
    if (ch === ')') { if (!depth) continue; depth--; }
    out += ch;
  }
  return (out + ')'.repeat(depth)).replace(/\s+([,.;:])/g, '$1').replace(/[\s/,:–—-]+$/, '').trim();
}

const SCALE_IN = /\b(?:PPS|BPS)\s*[-–]?\s*(\d{1,2})\b/i;
const COUNT_IN = /\b(\d{1,3})\s*x\s*posts?\b/i;
/** A designation cell ("Assistant Manager (AI/ML) – PPS 07 3 x Posts") without its pay scale and post count. */
const titleOfDesignation = (d: string) => cleanTitle(d.replace(COUNT_IN, ' ').replace(/[/–—,-]?\s*\(?\s*(?:PPS|BPS)\s*[-–]?\s*\d{1,2}\s*\)?/gi, ' '));

const STOP = new Set(['pps', 'bps', 'post', 'posts', 'x', 'of', 'and', 'the', 'for', 'in']);
const tokens = (s: string) => new Set(s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w)));
function similarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  let n = 0;
  A.forEach((w) => { if (B.has(w)) n++; });
  return A.size + B.size ? (2 * n) / (A.size + B.size) : 0;
}

const itemLines = (items: Item[]) => items.map((i) => `${i.sub ? '   – ' : i.bullet ? '• ' : ''}${i.text}`).join('\n');
const tidyAge = (s: string) => {
  const m = s.match(/(\d{2})\s*[-–—]\s*(\d{2})/);
  return m ? `${m[1]}-${m[2]} years` : s.replace(/\s+/g, ' ').trim();
};

function jobFromDetail(title: string, scale: string, vacancies: number, d: DetailRow | null): DetectedJob {
  const packageEquivalent = pps(scale);
  const ageLimit = d ? tidyAge(d.age) : '';
  const facts = [packageEquivalent && `Pay scale: ${packageEquivalent}`, `Vacancies: ${vacancies}`, ageLimit && `Age limit: ${ageLimit}`].filter(Boolean).join(' · ');
  if (!d) {
    const preset = makePreset(title, title);
    return { ...preset, description: facts, packageEquivalent, vacancies, ageLimit };
  }
  // one bullet can hold a requirement and a preference ("MS/ BS in HRM. Candidates with MPhil will be preferred.")
  const qual = d.qualification.flatMap((i) => i.text.split(/(?<=[.;])\s+(?=[A-Z])/));
  const duties = d.duties.map((i) => i.text);
  const preferred = qual.filter((s) => PREFERRED.test(s)).join(' ');
  const main = [...qual.filter((s) => !PREFERRED.test(s)), ...duties].join(' ');
  const required = extractSkills(`${main} ${title}`).slice(0, 12);
  const nice = extractSkills(preferred).filter((s) => !required.includes(s)).slice(0, 8);
  const body = [qual.join('\n'), duties.join('\n')].join('\n');
  const keywords = autoKeywords(`${body} ${body}`, [...required, ...nice]).filter((k) => !NOISE.has(k)).slice(0, 6);
  const description = [facts, d.qualification.length && `Qualification & Experience\n${itemLines(d.qualification)}`, d.duties.length && `Job Description\n${itemLines(d.duties)}`]
    .filter(Boolean).join('\n\n').slice(0, MAX_DESCRIPTION);
  return { title, minExperience: experienceFrom(qual), required, nice, education: educationFrom(qual), keywords, description, packageEquivalent, vacancies, ageLimit };
}

/** Posts of an announcement whose tables are ruled: titles, pay scales and vacancies from the summary table, each post's
 *  qualification, experience, duties and age limit from its own row of the detail table. Empty when there are no such tables. */
export function detectJobsInLayout(pages: PageLayout[]): DetectedJob[] {
  const { summary, details } = readTables(pages);
  if (!details.length) return [];
  if (!summary.length) {
    return details.map((d) => jobFromDetail(titleOfDesignation(d.designation), (d.designation.match(SCALE_IN) || ['', ''])[1], +(d.designation.match(COUNT_IN) || ['', '1'])[1] || 1, d));
  }
  // detail rows follow the summary's order; match each to the most similar of the next few summary rows
  const matched = new Map<number, DetailRow>();
  const extra: DetailRow[] = [];
  let next = 0;
  for (const d of details) {
    let best = -1;
    let score = 0;
    for (let k = next; k < Math.min(summary.length, next + 4); k++) {
      const s = similarity(summary[k].title, d.designation);
      if (s > score + 0.05) { best = k; score = s; }
    }
    if (best >= 0 && score >= 0.4) { matched.set(best, d); next = best + 1; } else extra.push(d);
  }
  return [
    ...summary.map((s, i) => jobFromDetail(titleOfDesignation(s.title), s.scale, s.vacancies, matched.get(i) || null)),
    ...extra.map((d) => jobFromDetail(titleOfDesignation(d.designation), (d.designation.match(SCALE_IN) || ['', ''])[1], +(d.designation.match(COUNT_IN) || ['', '1'])[1] || 1, d)),
  ];
}

// ---------------------------------------------------------------- table-style announcements as plain text
// Government notices usually list the posts in a numbered summary table ("1. Deputy Manager (HR) 08 1" = serial,
// post, pay scale, vacancies) and describe them in a multi-column table whose cells come out of the PDF interleaved.

interface TextSummaryRow { idx: number; title: string; scale: string; vacancies: number }

const SUMMARY_ROW = /^\s*(\d{1,2})\s*[.)]\s+(.+?)\s+(\d{1,2})\s+(\d{1,3})\s*$/;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, ''); // PDF text often splits words ("Store M an")

function summaryRows(lines: string[]): TextSummaryRow[] {
  const rows: TextSummaryRow[] = [];
  lines.forEach((line, idx) => {
    const m = line.match(SUMMARY_ROW);
    if (!m) return;
    const title = m[2].replace(/\s+/g, ' ').trim();
    const words = title.split(' ');
    if (!/[a-z]{3}/i.test(title) || words.length > 10 || title.length > 80 || /[.;]$/.test(title)) return;
    rows.push({ idx, title, scale: m[3], vacancies: +m[4] });
  });
  // keep the longest run of consecutive serial numbers 1, 2, 3, ...
  let best: TextSummaryRow[] = [];
  let run: TextSummaryRow[] = [];
  for (const r of rows) {
    const serial = +lines[r.idx].match(SUMMARY_ROW)![1];
    if (serial === run.length + 1 && (!run.length || r.idx - run[run.length - 1].idx <= 3)) run.push(r);
    else run = serial === 1 ? [r] : [];
    if (run.length > best.length) best = [...run];
  }
  return best.length >= 2 ? best : [];
}

/** Longest prefix of `key` found anywhere in `line` (both squashed). */
function prefixHit(key: string, line: string): number {
  let n = 0;
  while (n < key.length && line.includes(key.slice(0, n + 1))) n++;
  return n;
}

/** Locate each post's designation cell in the detail section, in order. Returns line indexes (or -1). */
function anchorPosts(posts: TextSummaryRow[], lines: string[], from: number): number[] {
  const squashed = lines.map(squash);
  const anchors: number[] = [];
  let start = from;
  for (const p of posts) {
    const key = squash(p.title);
    const need = Math.min(key.length, 8);
    let best = 0;
    const hits: { i: number; n: number }[] = [];
    for (let i = start; i < lines.length; i++) {
      const n = prefixHit(key, squashed[i]);
      if (n >= need) { hits.push({ i, n }); best = Math.max(best, n); }
    }
    // earliest line that matches nearly as well as the best one (later posts can share a prefix, e.g. two Deputy Managers)
    const hit = hits.find((h) => h.n >= best * 0.8);
    anchors.push(hit ? hit.i : -1);
    if (hit) start = hit.i + 1;
  }
  return anchors;
}

function detectFromTable(lines: string[]): DetectedJob[] {
  const posts = summaryRows(lines);
  if (!posts.length) return [];
  const tableEnd = posts[posts.length - 1].idx + 1;
  const header = lines.findIndex((l, i) => i >= tableEnd && /^\s*(job descriptions?|terms\s*(?:&|and)\s*conditions|designation)\b/i.test(l));
  const anchors = anchorPosts(posts, lines, header >= 0 ? header + 1 : tableEnd);
  const found = anchors.map((a, i) => ({ a, i })).filter((x) => x.a >= 0);
  const stop = (from: number) => {
    const k = lines.findIndex((l, i) => i > from && /^(government of pakistan|application form|applied for the post)/i.test(l.trim()));
    return k < 0 ? lines.length : k;
  };

  // The designation text sits mid-row, so each row spans roughly halfway to its neighbours' designations.
  const bodies = new Map<number, string>();
  const cores = new Map<number, string>(); // middle of the row, free of neighbour bleed: used for skills
  found.forEach(({ a, i }, k) => {
    const prev = found[k - 1]?.a;
    const next = found[k + 1]?.a;
    let s = prev !== undefined ? Math.floor((prev + a) / 2) + 1 : header >= 0 ? header + 1 : a - Math.ceil(((next ?? a + 20) - a) / 2);
    let e = next !== undefined ? Math.floor((a + next) / 2) + 1 : Math.min(stop(a), a + Math.max(12, a - s + 6));
    s = Math.max(s, tableEnd);
    e = Math.min(e, stop(s));
    const take = (from: number, to: number) => lines.slice(from, to).map((l) => l.trim()).filter(Boolean).join('\n');
    const trim = Math.floor((e - s) * 0.2);
    bodies.set(i, take(s, e));
    cores.set(i, take(s + trim, e - trim));
  });

  return posts.map((p, i) => {
    const body = bodies.get(i) || '';
    const preset = makePreset(p.title, body || p.title);
    const core = makePreset(p.title, cores.get(i) || p.title);
    const packageEquivalent = pps(p.scale);
    const facts = `Pay scale: ${packageEquivalent} · Vacancies: ${p.vacancies}`;
    return {
      ...preset, required: core.required, nice: core.nice, keywords: core.keywords,
      description: `${facts}\n\n${preset.description}`.slice(0, MAX_DESCRIPTION), packageEquivalent, vacancies: p.vacancies, ageLimit: '',
    };
  });
}

const fromPreset = (p: JobPreset): DetectedJob => ({ ...p, packageEquivalent: '', vacancies: 1, ageLimit: '' });

/** Find every post in the announcement's plain text (DOCX, TXT, or a PDF without ruled tables).
 *  Duplicate titles (summary table + detail section) are merged. */
export function detectJobs(text: string): DetectedJob[] {
  const lines = text.replace(/\r/g, '').split('\n');
  const fromTable = detectFromTable(lines);
  if (fromTable.length) return fromTable;
  const marks: { idx: number; title: string }[] = [];
  lines.forEach((line, idx) => {
    const t = titleFrom(line);
    if (t) marks.push({ idx, title: t });
  });

  const merged = new Map<string, { title: string; body: string[] }>();
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : lines.length;
    const body = lines.slice(m.idx + 1, end).map((l) => l.trim()).filter(Boolean);
    const key = norm(m.title);
    const cur = merged.get(key);
    if (cur) cur.body.push(...body);
    else merged.set(key, { title: m.title, body });
  });

  const jobs = [...merged.values()]
    .map((j) => ({ ...j, text: j.body.join('\n') }))
    // a real post has some content under it (a bare title in a summary table is merged into its detail block)
    .filter((j) => j.text.length >= 40)
    .map((j) => fromPreset(makePreset(j.title, j.text)));

  if (jobs.length) return jobs;

  // No recognisable post headings: treat the whole document as one job
  const first = lines.map((l) => l.trim()).find((l) => l.length > 5 && l.length < 100) || 'Imported Job';
  return text.trim().length > 60 ? [fromPreset(makePreset(first.replace(/[:.]$/, ''), text))] : [];
}
