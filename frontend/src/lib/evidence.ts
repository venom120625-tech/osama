// "On what basis was this CV scored?" — finds, for every criterion of the screening score, the words of the CV it was
// based on, so they can be highlighted in the CV and listed beside the score. Read-only: nothing here changes a score.
// The matching mirrors the scorer (same skill list, same typo tolerance, same relevance rules), so what is highlighted
// is what was counted.
import { isRelevantJob, jobKeywords, score } from './scorer';
import { AMBIGUOUS, buildIndex, canonicalOf, displayName, editDistanceLE1, matchSkill, termInText, TAXONOMY, variantsOf } from './skills';
import { DEFAULT_UNIVERSITY_CRITERIA, PAKISTANI_UNIVERSITIES, UNIVERSITY_TIER_LABEL, universityNames } from './universities';
import { EDU_LEVEL, EDU_NEED_TEXT, type Candidate, type Job, type ScoreKey } from './types';

export type EvKey = ScoreKey | 'university' | 'ai';

/** Highest priority first: where two criteria mark the same words, the first one decides the colour. */
export const EV_ORDER: EvKey[] = ['required', 'nice', 'keywords', 'experience', 'university', 'education', 'credentials', 'ai'];
export const EV_COLOR: Record<EvKey, string> = {
  required: '#22c55e', nice: '#38bdf8', keywords: '#eab308', experience: '#f97316', education: '#a78bfa', credentials: '#f472b6', university: '#2dd4bf', ai: '#818cf8',
};
export const EV_LABEL: Record<EvKey, string> = {
  required: 'Required skills', nice: 'Nice-to-have skills', keywords: 'Keywords', experience: 'Experience',
  education: 'Education', credentials: 'Certifications & projects', university: 'Universities', ai: 'AI evidence',
};

/**
 * exact   — the words as written
 * related — counted, but not the wanted skill itself (an adjacent skill; a role that is not relevant to the post)
 * approx  — a similar word one letter away (typo tolerance): check it
 * quote   — a passage the AI cited
 */
export type RuleKind = 'exact' | 'related' | 'approx' | 'quote';

export interface Rule {
  key: EvKey;
  term: string;
  kind: RuleKind;
  /** Global regex; capture group 1 is the highlighted text. */
  re: RegExp;
  note?: string;
}

export type ItemStatus = 'found' | 'related' | 'approx' | 'missing' | 'info';
export interface EvItem {
  term: string;
  status: ItemStatus;
  /** how many times it is highlighted in the CV */
  count: number;
  /** the criterion the marks belong to, when not the one the item is listed under */
  key?: EvKey;
  detail?: string;
  /** the rule terms that mark this item in the CV (for "show in CV") */
  marks: string[];
}

export interface EvCriterion {
  key: ScoreKey;
  label: string;
  weight: number;
  pct: number;
  points: number;
  excluded: boolean;
  /** HR changed the weightage or score by hand; the explanation below is for the automatic score */
  edited: boolean;
  autoPct: number;
  /** one line: how the score was worked out */
  basis: string;
  layout: 'chips' | 'rows';
  items: EvItem[];
}

export interface Evidence {
  criteria: Record<ScoreKey, EvCriterion>;
  rules: Rule[];
  counts: Record<EvKey, number>;
}

export interface Piece { text: string; hits: Rule[] }

// ---------------------------------------------------------------------------------------------------------------- rules

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const DASH = '\\-\\u2010-\\u2015';
const SPACE = `[\\s\\u00a0${DASH}]+`;
const BEFORE = '(?:^|[^A-Za-z0-9+#])';
const AFTER = '(?![A-Za-z0-9+#])';

/** A term as whole words, ignoring case; spaces and hyphens inside it match each other ("help desk" = "help-desk"). */
const wordsBody = (term: string) => term.trim().split(/[\s\u00a0-]+/).filter(Boolean).map(esc).join(SPACE);

function mk(key: EvKey, term: string, kind: RuleKind, body: string, flags = 'gi', bounded = true, note?: string): Rule {
  return { key, term, kind, note, re: new RegExp(bounded ? `${BEFORE}(${body})${AFTER}` : `(${body})`, flags) };
}

/** A passage of the CV, however its spaces, line breaks and punctuation were read: only its words must follow each other. */
function passageBody(passage: string, minWords = 2): string | null {
  const words = passage.match(/[A-Za-z0-9]+/g);
  return words && words.length >= minWords ? words.map(esc).join('[^A-Za-z0-9]+') : null;
}

const hasExact = (text: string, rules: Rule[]) => rules.some((r) => countMatches(text, r) > 0);

/** Word-for-word matches of every part of the wanted term, with the scorer's one-letter typo tolerance as a fallback. */
function termRules(key: EvKey, term: string, text: string, kind: RuleKind = 'exact'): Rule[] {
  const canon = canonicalOf(term);
  const variants = TAXONOMY[canon] ? variantsOf(canon) : [term];
  const plain: string[] = [];
  const out: Rule[] = [];
  for (const v of variants) {
    const n = v.toLowerCase();
    if (n === 'c') out.push(mk(key, term, kind, 'C(?=\\s*[,/)]|\\s+(?:programming|language))', 'g'));
    else if (n === 'r') out.push(mk(key, term, kind, 'R(?=\\s+(?:programming|language|studio))', 'g'));
    else if (n === 'go') out.push(mk(key, term, kind, 'golang|go(?=\\s+(?:language|programming|lang)\\b)'));
    else plain.push(wordsBody(v));
  }
  if (plain.length) out.push(mk(key, term, kind, [...new Set(plain)].sort((a, b) => b.length - a.length).join('|')));
  if (kind === 'exact' && !hasExact(text, out)) out.push(...approxRules(key, term, variants, text));
  return out;
}

/** The scorer also counts a single word of 6+ letters that is one letter off: find those words in the CV. */
function approxRules(key: EvKey, term: string, variants: string[], text: string): Rule[] {
  const tokens = [...new Set(text.toLowerCase().split(/[^a-z0-9+#./]+/).filter(Boolean))];
  const found = new Map<string, string>();
  for (const v of variants) {
    const n = v.toLowerCase().replace(/\s+/g, ' ').trim();
    if (n.includes(' ') || n.length < 6 || AMBIGUOUS.has(n)) continue;
    for (const tok of tokens) if (tok !== n && Math.abs(tok.length - n.length) <= 1 && editDistanceLE1(tok, n)) found.set(tok, n);
  }
  return [...found].map(([tok, n]) => mk(key, term, 'approx', esc(tok), 'gi', true, `“${tok}” is one letter away from “${n}”`));
}

export function quoteRules(quote: string): Rule[] {
  return quote.split(/\.{3}|…/).map((f) => passageBody(f.trim())).filter((b): b is string => !!b)
    .map((b) => mk('ai', quote, 'quote', b, 'gi', false));
}

/** A line or phrase of the CV (a job title, a university, a certificate) found wherever it is written. */
function phraseRule(key: EvKey, term: string, kind: RuleKind = 'exact'): Rule[] {
  const body = passageBody(term, 1);
  return body ? [mk(key, term, kind, body, 'gi', true)] : [];
}

// Case-sensitive on purpose: "BE in" or "MS in" as a degree, never the English words "be in"
const DEGREE_WORDS = "[Dd]octorate|DOCTORATE|[Mm]asters?(?:\\W?s)?|MASTERS?|[Bb]achelors?(?:\\W?s)?|BACHELORS?|[Dd]iploma|DIPLOMA";
const DEGREE_ABBR = 'Ph\\.?\\s?D|PHD|M\\.?\\s?Phil|MPHIL|M\\.?\\s?B\\.?\\s?A|M\\.?\\s?Sc|MSC|M\\.?\\s?S|M\\.?\\s?A|B\\.?\\s?B\\.?\\s?A|B\\.?\\s?Sc|BSC|B\\.?\\s?Tech|B\\.?\\s?S|B\\.?\\s?E|B\\.?\\s?A|DAE';
const degreeRule = (): Rule => mk('education', 'Degree', 'exact', `(?:${DEGREE_WORDS}|${DEGREE_ABBR})(?=(?:\\s*\\([^)]*\\))?\\s*(?:in|of|[-:,/\\u2013])\\s+[A-Za-z])`, 'g');

/**
 * Every university the post's criteria name (international, top national) or the recognised national list contains, wherever
 * the CV writes it. Top national and international ones are drawn solid, recognised ones dashed. Only those the CV
 * actually mentions are returned.
 */
export function universityRules(job: Pick<Job, 'universityCriteria'>, text: string): Rule[] {
  const c = job.universityCriteria || DEFAULT_UNIVERSITY_CRITERIA;
  const tiers: [string[], string, RuleKind][] = [
    [c.international || [], 'International university', 'exact'],
    [c.national || [], 'Top national university', 'exact'],
    [c.universities || [], 'Selected university', 'exact'],
    [PAKISTANI_UNIVERSITIES, 'Recognized national university', 'related'],
  ];
  const seen = new Set<string>();
  const out: Rule[] = [];
  for (const [names, note, kind] of tiers) {
    for (const full of names) {
      if (seen.has(full)) continue;
      seen.add(full);
      const variants = [...new Set(universityNames(full).flatMap((n) => {
        const bare = n.replace(/\s*\([^)]*\)/g, '').trim(), inner = n.match(/\(([^)]+)\)/)?.[1];
        return [bare, inner || ''];
      }).filter((v) => v.length >= 3 && !AMBIGUOUS_UNIVERSITY.has(v.toLowerCase())))];
      // abbreviations (NUST, FAST-NUCES) only as capitals, so "fast" or "ist" in a sentence is never a university
      const caps = variants.filter((v) => v === v.toUpperCase() && /[A-Z]/.test(v));
      const words = variants.filter((v) => !caps.includes(v));
      const body = (list: string[]) => [...new Set(list.map((v) => v.split(/[\s\u00a0-]+/).map((w) => (w.toLowerCase() === 'and' || w === '&' ? '(?:and|&)' : esc(w))).join(SPACE)))].sort((a, b) => b.length - a.length).join('|');
      const made: Rule[] = [];
      if (words.length) made.push(mk('university', full, kind, body(words), 'gi', true, note));
      if (caps.length) made.push(mk('university', full, kind, body(caps), 'g', true, note));
      out.push(...made.filter((r) => countMatches(text, r) > 0));
    }
  }
  return out;
}
// single words that name a city or a common company as readily as a university
const AMBIGUOUS_UNIVERSITY = new Set(['oxford', 'cambridge', 'imperial college', 'punjab', 'sindh']);

export function countMatches(text: string, rule: Rule): number {
  const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g');
  let n = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) { n++; if (!m[0]) re.lastIndex++; }
  return n;
}

export function countRules(text: string, rules: Rule[]): Record<EvKey, number> {
  const out = Object.fromEntries(EV_ORDER.map((k) => [k, 0])) as Record<EvKey, number>;
  for (const r of rules) out[r.key] += countMatches(text, r);
  return out;
}

/** Split text into plain and highlighted pieces; where rules overlap, a piece lists every rule that covers it, most important first. */
export function segment(text: string, rules: Rule[], active?: ReadonlySet<EvKey>): Piece[] {
  const hits: { start: number; end: number; ri: number }[] = [];
  rules.forEach((rule, ri) => {
    if (active && !active.has(rule.key)) return;
    const re = new RegExp(rule.re.source, rule.re.flags.includes('g') ? rule.re.flags : rule.re.flags + 'g');
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!m[0]) { re.lastIndex++; continue; }
      const start = m.index + m[0].length - m[1].length;
      hits.push({ start, end: start + m[1].length, ri });
    }
  });
  if (!hits.length) return [{ text, hits: [] }];
  const cuts = [...new Set([0, text.length, ...hits.flatMap((h) => [h.start, h.end])])].sort((a, b) => a - b);
  const prio = (ri: number) => EV_ORDER.indexOf(rules[ri].key) * 1000 + ri;
  const pieces: Piece[] = [];
  let lastSig = '';
  let lastLead = -1;
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    const cover = [...new Set(hits.filter((h) => h.start <= a && h.end >= b).map((h) => h.ri))].sort((x, y) => prio(x) - prio(y));
    const sig = cover.join(',');
    // same cause (or same leading cause, e.g. "COMSATS" inside "COMSATS University Islamabad"): one mark, not two
    if (pieces.length && (sig === lastSig || (cover.length && cover[0] === lastLead))) {
      const last = pieces[pieces.length - 1];
      last.text += text.slice(a, b);
      cover.forEach((ri) => { if (!last.hits.includes(rules[ri])) last.hits.push(rules[ri]); });
    } else pieces.push({ text: text.slice(a, b), hits: cover.map((ri) => rules[ri]) });
    lastSig = sig;
    lastLead = cover.length ? cover[0] : -1;
  }
  return pieces;
}

// ------------------------------------------------------------------------------------------------------------ evidence

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: number) => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;
const yrs = (months: number) => `${(months / 12).toFixed(1).replace(/\.0$/, '')} yrs`;
const pctOf = (x: number) => `${Math.round(x * 100)}%`;
const skillName = (s: string) => (TAXONOMY[canonicalOf(s)] ? displayName(s) : s.trim());

export function buildEvidence(c: Pick<Candidate, 'cvText' | 'parsed' | 'result' | 'manual'>, job: Job): Evidence {
  const text = c.cvText;
  const p = c.parsed;
  const idx = buildIndex(text);
  const auto = score(text, p, job);
  const rules: Rule[] = [];
  const countOf = (rs: Rule[]) => rs.reduce((n, r) => n + countMatches(text, r), 0);
  const addRules = (rs: Rule[]) => { rules.push(...rs); return rs; };

  /** Skills and keywords: found as written, found as a similar word, adjacent skill, or not in the CV. */
  const skillItem = (key: EvKey, s: string, listed: boolean): EvItem => {
    const term = skillName(s);
    const m = matchSkill(idx, s);
    const own = addRules(termRules(key, term, text));
    const count = countOf(own);
    const approx = own.filter((r) => r.kind === 'approx');
    if (m.kind === 'exact') {
      const note = approx.length && !own.some((r) => r.kind === 'exact' && countMatches(text, r) > 0) ? approx.map((r) => r.note).join('; ') : undefined;
      return { term, status: note ? 'approx' : 'found', count, detail: note, marks: [term] };
    }
    if (m.kind === 'related') {
      const via = termRules(key, m.via || '', text, 'related');
      addRules(via);
      return { term, status: 'related', count: countOf(via), detail: `adjacent skill: ${m.via}${listed ? ' (counts half)' : ''}`, marks: [m.via || term] };
    }
    return { term, status: 'missing', count: 0, marks: [term] };
  };

  const crit = (key: ScoreKey, basis: string, layout: 'chips' | 'rows', items: EvItem[]): EvCriterion => {
    const part = c.result.parts[key];
    const m = c.manual?.[key];
    return {
      key, label: part.label, weight: part.weight, pct: part.pct, points: (part.weight * part.pct) / 100, excluded: !!part.excluded,
      edited: !!m && (m.weight !== undefined || m.pct !== undefined), autoPct: auto.parts[key].pct, basis, layout, items,
    };
  };

  // required skills
  const reqItems = job.required.map((s) => skillItem('required', s, true));
  const reqExact = reqItems.filter((i) => i.status === 'found' || i.status === 'approx').length;
  const reqRel = reqItems.filter((i) => i.status === 'related').length;
  const required = crit('required', job.required.length
    ? `${reqExact} of ${job.required.length} required skills found${reqRel ? `, ${reqRel} adjacent (counted as half)` : ''} → ${reqExact + reqRel / 2} ÷ ${job.required.length} = ${auto.parts.required.pct}%`
    : 'This post lists no required skills, so nothing is scored here.', 'chips', reqItems);

  // nice-to-have skills
  const niceItems = job.nice.map((s) => skillItem('nice', s, true));
  const niceExact = niceItems.filter((i) => i.status === 'found' || i.status === 'approx').length;
  const niceRel = niceItems.filter((i) => i.status === 'related').length;
  const nice = crit('nice', job.nice.length
    ? `${niceExact} of ${job.nice.length} nice-to-have skills found${niceRel ? `, ${niceRel} adjacent (counted as half)` : ''} → ${niceExact + niceRel / 2} ÷ ${job.nice.length} = ${auto.parts.nice.pct}%`
    : 'This post lists no nice-to-have skills, so nothing is scored here.', 'chips', niceItems);

  // keywords
  const kwItems = jobKeywords(job).map((k): EvItem => {
    const own = addRules(termRules('keywords', k, text));
    const found = termInText(idx, k);
    const exact = own.some((r) => r.kind === 'exact' && countMatches(text, r) > 0);
    const approx = own.filter((r) => r.kind === 'approx');
    return {
      term: k, status: !found ? 'missing' : exact ? 'found' : 'approx', count: countOf(own),
      detail: found && !exact ? approx.map((r) => r.note).join('; ') : undefined, marks: [k],
    };
  });
  const kwFound = kwItems.filter((i) => i.status !== 'missing').length;
  const keywords = crit('keywords', kwItems.length ? `${kwFound} of ${kwItems.length} job keywords appear in the CV = ${auto.parts.keywords.pct}%` : 'This post has no keywords, so nothing is scored here.', 'chips', kwItems);

  // experience
  const expItems: EvItem[] = [];
  const yearsPct = job.minExperience > 0 ? Math.min(1, p.experienceYears / job.minExperience) : 1;
  const expRelevance = auto.expRelevance;
  if (p.jobs.length) {
    for (const j of p.jobs) {
      const relevant = isRelevantJob(j, job);
      const kind: RuleKind = relevant ? 'exact' : 'related';
      const marks: string[] = [];
      [j.title, j.company].filter((x) => x && x.trim().length > 2).forEach((t) => { if (addRules(phraseRule('experience', t, kind)).length) marks.push(t); });
      expItems.push({
        term: j.title || 'Role', status: relevant ? 'found' : 'related', count: marks.reduce((n, t) => n + countOf(rules.filter((r) => r.key === 'experience' && r.term === t)), 0),
        detail: `${j.company ? `${j.company} · ` : ''}${monthLabel(j.start)} – ${j.current ? 'Present' : monthLabel(j.end)} (${yrs(j.months)}) · ${relevant ? 'relevant to this post' : 'not relevant to this post'}`, marks,
      });
    }
  }
  const experience = crit('experience', !auto.parts.experience.excluded
    ? `${p.experienceYears} yrs of ${job.minExperience > 0 ? `${job.minExperience} needed` : 'no minimum'} → ${pctOf(yearsPct)} (counts 70%) · ${p.jobs.length ? `${pctOf(expRelevance)} of the work history is relevant` : 'no dated work history could be read, so relevance is assumed at 60%'} (counts 30%) = ${auto.parts.experience.pct}%`
    : 'Experience is not scored for Assistant Manager posts.', 'rows', expItems);

  // education
  const e = p.education;
  const eduItems: EvItem[] = [];
  const eduMarks: string[] = [];
  [e.institution, e.field].filter((x) => x && x.trim().length > 2).forEach((t) => { if (addRules(phraseRule('education', t)).length) eduMarks.push(t); });
  const degree = degreeRule();
  if (e.level > 0) { rules.push(degree); eduMarks.push('Degree'); }
  const eduCount = countOf(rules.filter((r) => r.key === 'education'));
  eduItems.push({ term: e.level ? `${e.label}${e.field ? ` in ${e.field}` : ''}` : 'No degree detected', status: e.level ? 'found' : 'missing', count: eduCount, detail: [e.institution, e.year].filter(Boolean).join(' · ') || undefined, marks: eduMarks });
  const uniRules = universityRules(job, text);
  rules.push(...uniRules);
  const uniFound = [...new Set(uniRules.map((r) => r.term))];
  const bonus = Math.round((Math.max(0, auto.university.pct - 50) / 50) * auto.university.weight * 10) / 10;
  eduItems.push({
    term: `University: ${UNIVERSITY_TIER_LABEL[auto.university.tier]}`, status: 'info', count: countOf(uniRules), key: 'university',
    detail: `adds ${bonus} bonus point${bonus === 1 ? '' : 's'} (up to ${auto.university.weight}), on top of the criteria total${uniFound.length ? ` · named in the CV: ${uniFound.join('; ')}` : ''}`, marks: uniFound,
  });
  const needLabel = EDU_NEED_TEXT[job.education];
  const education = crit('education', job.education === 'none'
    ? 'This post asks for no particular degree → full marks.'
    : e.level >= EDU_LEVEL[job.education]
      ? `The post asks for ${needLabel}; the CV shows a ${e.label || 'degree'}${e.field ? ` in ${e.field}` : ''} → ${auto.parts.education.pct === 90 ? 'level met, but the field does not match the post (90%)' : 'level met and the field fits (100%)'}`
      : `The post asks for ${needLabel}; the highest degree found is ${e.label || 'none'} → below the level, scored in proportion (at most 60%) = ${auto.parts.education.pct}%`, 'rows', eduItems);

  // certifications & projects
  const credItems: EvItem[] = [];
  const credLine = (t: string, relevant: boolean, what: string) => {
    const rs = addRules(phraseRule('credentials', t, relevant ? 'exact' : 'related'));
    credItems.push({ term: t, status: relevant ? 'found' : 'related', count: countOf(rs), detail: `${what} · ${relevant ? 'relevant to this post' : 'listed, not related to this post'}`, marks: rs.length ? [t] : [] });
  };
  p.certifications.forEach((t) => credLine(t, auto.relevantCerts.includes(t), 'certification'));
  p.projects.forEach((t) => credLine(t, auto.relevantProjects.includes(t), 'project'));
  const credentials = crit('credentials', `${auto.relevantCerts.length} relevant certification(s) × 35% + ${auto.relevantProjects.length} relevant project(s) × 20%${p.certifications.length ? ' + 10% for listing certifications' : ''}${p.projects.length ? ' + 10% for listing projects' : ''}, up to 100% = ${auto.parts.credentials.pct}%`, 'rows', credItems);

  const criteria = { required, experience, nice, education, credentials, keywords } as Record<ScoreKey, EvCriterion>;
  return { criteria, rules, counts: countRules(text, rules) };
}
