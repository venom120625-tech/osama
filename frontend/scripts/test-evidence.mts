// Checks the CV evidence view: what is highlighted is what the scorer counted, and the highlights are honest.
import assert from 'node:assert/strict';
import { buildEvidence, countMatches, quoteRules, segment, type EvKey } from '../src/lib/evidence.ts';
import { parseText } from '../src/lib/parser.ts';
import { score } from '../src/lib/scorer.ts';
import type { Candidate, Job } from '../src/lib/types.ts';

const cvText = `Ayesha Khan
ayesha.khan@example.com
Gender: Female
Be in touch: MS Office user, will be in charge of teams.

EXPERIENCE
GIS Analyst | SUPARCO | Flood mapping and early warning dashboards using ArcGIS, Python and Google Earth Engine. | Jan 2016 – Dec 2023
Office Assistant | Local NGO | Data entry. | Jan 2014 – Dec 2015

EDUCATION
MS in Remote Sensing and GIS, NUST (2016)

CERTIFICATIONS
Esri ArcGIS Pro Certificate
GIS Fundamentals Certificate

SKILLS
ArcGIS, Python, Remote Sensing, Power BI

AFFILIATIONS
Visiting scholar, Harvard University and the University of the Punjab; guest lecturer at COMSATS University Islamabad. Worked fast in an Oxford Street office, in the FAST-NUCES alumni network.`;

const job: Job = {
  id: 'j', title: 'Deputy Manager GIS', minExperience: 5, required: ['GIS', 'Python', 'Remote Sensing', 'Tableau', 'Hydraulic modelling'], nice: ['Power BI', 'AutoCAD'],
  education: 'master', keywords: ['tender', 'flood', 'dashboards', 'procurement'], description: '', createdAt: 0, candidates: [],
};
const parsed = parseText(cvText, 'a.txt');
const auto = score(cvText, parsed, job);
const cand = { id: 'c', cvText, parsed, result: auto } as unknown as Candidate;
const ev = buildEvidence(cand, job);
const items = (k: keyof typeof ev.criteria) => Object.fromEntries(ev.criteria[k].items.map((i) => [i.term.toLowerCase(), i]));

// ---- the evidence agrees with the scorer
const req = items('required');
assert.equal(ev.criteria.required.items.filter((i) => i.status === 'found' || i.status === 'approx').length, auto.matchedRequired.length, 'required matched count');
assert.equal(req['gis'].status, 'found');
assert.ok(req['gis'].count >= 2, 'GIS appears several times');
assert.equal(req['tableau'].status, 'related', 'Tableau is adjacent to Power BI, which the CV lists');
assert.match(req['tableau'].detail || '', /Power BI/);
assert.equal(auto.relatedRequired.length, 1, 'the scorer counts the same adjacent skill');
assert.equal(req['hydraulic modelling'].status, 'missing');
assert.equal(req['hydraulic modelling'].count, 0);
assert.equal(items('nice')['power bi'].status, 'found');
assert.equal(items('nice')['autocad'].status, 'missing');
assert.equal(ev.criteria.keywords.items.filter((i) => i.status !== 'missing').length, auto.matchedKeywords.length, 'keywords matched count');
assert.match(ev.criteria.required.basis, /3 of 5 required skills found, 1 adjacent \(counted as half\) → 3\.5 ÷ 5 = 70%/);
assert.equal(ev.criteria.required.pct, auto.parts.required.pct);

// ---- a similar word is shown as such, not as a real match (tender → Gender)
const tender = items('keywords')['tender'];
assert.equal(tender.status, 'approx', 'tender is only found as a similar word');
assert.match(tender.detail || '', /gender/i);
assert.equal(items('keywords')['flood'].status, 'found');
assert.equal(items('keywords')['procurement'].status, 'missing');
const approxPiece = segment(cvText, ev.rules, new Set<EvKey>(['keywords'])).find((p) => p.hits.some((h) => h.kind === 'approx'));
assert.equal(approxPiece?.text, 'Gender');

// ---- overlapping rules: the more important criterion decides the colour, and every cause is listed
const gis = segment(cvText, ev.rules).filter((p) => p.hits.length && p.text.toLowerCase() === 'gis');
assert.ok(gis.length >= 2);
assert.ok(gis.every((p) => p.hits[0].key === 'required'), 'required beats other criteria');
assert.equal(segment(cvText, ev.rules, new Set<EvKey>(['nice'])).filter((p) => p.hits.length).map((p) => p.text).join('|'), 'Power BI');
assert.equal(segment(cvText, ev.rules, new Set<EvKey>()).length, 1, 'no active criterion: plain text');
assert.equal(segment(cvText, ev.rules).map((p) => p.text).join(''), cvText, 'pieces rebuild the text exactly');

// ---- degree words: "MS in" is a degree; "MS Office" and "be in" are not
const edu = segment(cvText, ev.rules, new Set<EvKey>(['education'])).filter((p) => p.hits.length).map((p) => p.text);
assert.ok(edu.includes('MS'), 'MS in Remote Sensing marked');
assert.ok(!edu.some((t) => /office/i.test(t)));
assert.equal(segment(cvText, ev.rules, new Set<EvKey>(['education'])).filter((p) => p.hits.some((h) => h.term === 'Degree') && /^(MS|be)$/i.test(p.text)).length, 1, 'only the degree is marked');
assert.ok(edu.some((t) => /NUST/.test(t)), 'university marked');

// ---- experience: the relevant role is solid, the other one dashed
const exp = ev.criteria.experience.items;
assert.equal(exp.length, parsed.jobs.length);
const rel = segment(cvText, ev.rules, new Set<EvKey>(['experience'])).filter((p) => p.hits.length);
assert.ok(rel.some((p) => p.text === 'GIS Analyst' && p.hits[0].kind === 'exact'));
assert.match(ev.criteria.experience.basis, /yrs of 5 needed/);

// ---- universities: named anywhere in the CV, solid when top-ranked, dashed when only recognised; common words never count
const unis = segment(cvText, ev.rules, new Set<EvKey>(['university'])).filter((p) => p.hits.length);
const uni = Object.fromEntries(unis.map((p) => [p.text, p.hits[0]]));
assert.equal(uni['NUST'].kind, 'exact'); assert.match(uni['NUST'].note || '', /Top national/);
assert.equal(uni['University of the Punjab'].kind, 'exact');
assert.equal(uni['Harvard University'].kind, 'exact'); assert.match(uni['Harvard University'].note || '', /International/);
assert.equal(uni['COMSATS University Islamabad'].kind, 'related', 'COMSATS inside its full name is one mark');
assert.match(uni['COMSATS University Islamabad'].note || '', /Recognized/);
assert.equal(uni['FAST-NUCES'].kind, 'exact', 'the capitalised abbreviation counts');
assert.ok(!unis.some((p) => /^(fast|oxford)$/i.test(p.text) || /oxford/i.test(p.text)), '"worked fast" and "Oxford Street" are not universities');
assert.equal(unis.filter((p) => p.text === 'NUST').length, 1);
assert.ok(segment(cvText, ev.rules, new Set<EvKey>(['education', 'university'])).filter((p) => p.text === 'NUST').every((p) => p.hits[0].key === 'university'), 'a university beats the plain education colour');
const uniItem = ev.criteria.education.items.find((i) => i.term.startsWith('University:'))!;
assert.equal(uniItem.key, 'university');
assert.ok(uniItem.count >= 5 && uniItem.marks.includes('Quaid-i-Azam University') === false && uniItem.marks.some((m) => /NUST/.test(m)), 'the education panel lists what the CV names');

// ---- certifications
const certs = Object.fromEntries(ev.criteria.credentials.items.map((i) => [i.term, i]));
assert.equal(certs['GIS Fundamentals Certificate'].status, 'found', 'relevant to the post: solid');
assert.equal(certs['Esri ArcGIS Pro Certificate'].status, 'related', 'listed but not relevant to the post: dashed');
assert.ok(Object.values(certs).every((i) => i.count === 1));
assert.deepEqual(ev.criteria.credentials.items.filter((i) => i.status === 'found').map((i) => i.term), auto.relevantCerts, 'same certificates the scorer counted');

// ---- AI quotes: found even when the CV's spaces and punctuation differ from the quote
const q1 = quoteRules('Flood mapping  and early-warning dashboards using ArcGIS, Python');
assert.equal(q1.length, 1);
assert.equal(countMatches(cvText, q1[0]), 1);
const q2 = quoteRules('Flood mapping … Google Earth Engine');
assert.equal(q2.length, 2, 'an ellipsis splits a quote in two');
assert.ok(q2.every((r) => countMatches(cvText, r) === 1));
assert.equal(quoteRules('Nonexistent wording of the AI').map((r) => countMatches(cvText, r)).join(), '0');
assert.equal(quoteRules('x').length, 0, 'a single word is not a quote');
const quoted = segment(cvText, [...ev.rules, ...q1], new Set<EvKey>(['ai'])).filter((p) => p.hits.length);
assert.equal(quoted.length, 1);
assert.equal(quoted[0].hits[0].kind, 'quote');

// ---- HR's manual edit is reported, and the explanation stays the automatic one
const edited = buildEvidence({ ...cand, manual: { required: { pct: 100 } }, result: { ...auto, parts: { ...auto.parts, required: { ...auto.parts.required, pct: 100 } } } } as Candidate, job);
assert.equal(edited.criteria.required.edited, true);
assert.equal(edited.criteria.required.pct, 100);
assert.equal(edited.criteria.required.autoPct, auto.parts.required.pct);

console.log(`evidence ok — ${ev.rules.length} rules; counts`, JSON.stringify(ev.counts));
