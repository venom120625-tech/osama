// Candidates page → Criteria: one scoring weightage for every candidate of a post.
import assert from 'node:assert/strict';
import { parseText } from '../src/lib/parser.ts';
import { MAX_UNIVERSITY_WEIGHT, PART_KEYS, postWeights, scaleWeights, score, weightsFor } from '../src/lib/scorer.ts';
import type { Job } from '../src/lib/types.ts';

const cv = `Ayesha Khan
ayesha.khan@example.com
EDUCATION
MS / MPhil in Remote Sensing and GIS, NUST (2016)

EXPERIENCE
GIS Analyst | SUPARCO | Flood mapping with ArcGIS and Python. | Jan 2016 – Dec 2023

SKILLS
ArcGIS, Python, Remote Sensing`;
const parsed = parseText(cv, 'a.pdf');
const base = { id: 'p7', createdAt: 0, candidates: [], minExperience: 2, required: ['GIS', 'Python', 'Hydrology'], nice: ['Power BI'], education: 'master', keywords: ['flood'], description: '', postId: 7 } as unknown as Job;
const dm: Job = { ...base, title: 'Deputy Manager GIS' };
const am: Job = { ...base, id: 'p8', postId: 8, title: 'Assistant Manager GIS' };
const custom = { required: 60, experience: 10, nice: 5, education: 5, credentials: 10, keywords: 10 };

// the post's weightage: custom when set, else the default for its title; experience stays 0 where it is not scored
assert.deepEqual(postWeights(dm), weightsFor(dm.title));
assert.deepEqual(postWeights({ ...dm, weights: custom }), custom);
assert.equal(postWeights({ ...am, weights: custom }).experience, 0);
const r = score(cv, parsed, { ...dm, weights: custom });
assert.deepEqual(Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, v.weight])), custom);
const baseTotal = Object.values(r.parts).reduce((a, p) => a + (p.pct * p.weight) / 100, 0);
const universityBonus = Math.max(0, r.university.pct - 50) / 50 * r.university.weight;
assert.equal(r.total, Math.min(100, Math.round(baseTotal + universityBonus)), 'total adds the university preference bonus');
assert.notEqual(r.total, score(cv, parsed, dm).total, 'a different weightage gives a different total');

const scoreInstitution = (institution: string, job: Job = dm) =>
  score(cv, { ...parsed, education: { ...parsed.education, institution } }, job);
assert.equal(scoreInstitution('NUST').university.pct, 80, 'top national institutions receive the middle preference tier');
assert.equal(scoreInstitution('Government College University Lahore').university.pct, 60, 'other recognized Pakistani institutions receive a lower tier');
assert.equal(scoreInstitution('MIT').university.pct, 100, 'international institution aliases are recognized');
assert.equal(scoreInstitution('Example University').university.pct, 50, 'unlisted institutions are neutral rather than penalized');
assert.equal(scoreInstitution('').university.pct, 50, 'undetected institutions are neutral');
assert.equal(scoreInstitution('NUST').university.weight, 10, 'the university factor has a modest default weight');
assert.equal(scoreInstitution('NUST', { ...dm, universityCriteria: { international: [], national: ['NUST'], weight: 100 } }).university.weight, MAX_UNIVERSITY_WEIGHT, 'the university factor is capped');
assert.ok(scoreInstitution('MIT').total > scoreInstitution('NUST').total, 'international institutions earn a higher preference than top national ones');
assert.equal(
  scoreInstitution('Example University').total,
  scoreInstitution('Example University', { ...dm, universityCriteria: { international: [], national: [], weight: 0 } }).total,
  'an unlisted institution receives no bonus or penalty',
);

// weightages typed in any total are scaled to 100, keeping their proportions, in whole numbers that add up exactly
const w = (required: number, experience: number, nice: number, education: number, credentials: number, keywords: number) => ({ required, experience, nice, education, credentials, keywords });
assert.deepEqual(scaleWeights(w(45, 0, 10, 15, 15, 9)), w(48, 0, 11, 16, 16, 9), '94% (the Assistant Manager screenshot)');
assert.deepEqual(scaleWeights(w(60, 20, 10, 10, 10, 10)), w(50, 17, 9, 8, 8, 8), '120%');
assert.deepEqual(scaleWeights(w(30, 0, 0, 0, 0, 0)), w(100, 0, 0, 0, 0, 0), 'one criterion');
assert.deepEqual(scaleWeights(w(40, 20, 10, 10, 10, 10)), w(40, 20, 10, 10, 10, 10), '100% stays as typed');
assert.deepEqual(scaleWeights(w(0, 0, 0, 0, 0, 0)), w(0, 0, 0, 0, 0, 0), 'all zero: nothing to scale');
for (let i = 0; i < 2000; i++) {
  const typed = w(...(PART_KEYS.map(() => (Math.random() < 0.25 ? 0 : Math.floor(Math.random() * 101))) as [number, number, number, number, number, number]));
  const sum = PART_KEYS.reduce((a, k) => a + typed[k], 0);
  if (!sum) continue;
  const s = scaleWeights(typed);
  assert.equal(PART_KEYS.reduce((a, k) => a + s[k], 0), 100, JSON.stringify(typed));
  for (const k of PART_KEYS) {
    assert.ok(Number.isInteger(s[k]) && Math.abs(s[k] - (typed[k] * 100) / sum) < 1, `${k} in ${JSON.stringify(typed)}`);
    if (!typed[k]) assert.equal(s[k], 0, 'a 0% criterion stays 0%');
  }
}

// the store: apply to all candidates, saved on the server, hand-edited weightages give way, hand-edited scores stay
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) } });
(globalThis as any).window = { dispatchEvent() { return true; }, addEventListener() {}, removeEventListener() {} };
(globalThis as any).CustomEvent = class { constructor(public type: string, public detail?: unknown) {} };
const puts: { url: string; body: any }[] = [];
let fail = false;
(globalThis as any).fetch = async (url: string, opts: any = {}) => {
  if (opts.method === 'PUT') puts.push({ url, body: JSON.parse(opts.body) });
  if (fail) return { ok: false, status: 503, text: async () => '{"detail":"down"}' };
  return { ok: true, status: 200, text: async () => JSON.stringify({ updated_at: '2026-10-08 11:00:00' }) };
};
const cand = (id: string) => ({ id, fileName: `${id}.pdf`, addedAt: 0, stage: 'new', referredBy: '', rating: { technical: 0, communication: 0, culture: 0 }, notes: [], cvText: cv, parsed, result: score(cv, parsed, dm), summary: '' });
mem.set('talentlens_pro_v1', JSON.stringify({ jobs: [{ ...dm, candidates: [cand('c1'), cand('c2'), cand('c3')] }], activeJobId: 'p7' }));
const store = await import('../src/lib/store.ts');
await store.storeReady;
const job = () => store.getState().jobs[0];
store.editScores('p7', ['c1'], { key: 'required', field: 'weight', value: 90 }); // a hand-edited weightage
store.editScores('p7', ['c2'], { key: 'education', field: 'pct', value: 33 }); // a hand-edited score

assert.equal(await store.setPostWeights('p7', custom), true);
assert.deepEqual(job().weights, custom);
for (const c of job().candidates) assert.deepEqual(Object.fromEntries(Object.entries(c.result.parts).map(([k, v]) => [k, v.weight])), custom, `${c.id} scored with the post weightage`);
assert.equal(job().candidates[0].manual, undefined, 'the hand-edited weightage gave way');
assert.equal(job().candidates[1].result.parts.education.pct, 33, 'the hand-edited score stayed');
assert.deepEqual(puts.at(-1), { url: '/api/posts/7/weights', body: { weights: custom } }, 'saved on the server for the post');
assert.equal(job().serverUpdatedAt, '2026-10-08 11:00:00');

// another HR user's weightage arrives with the post list: every candidate is re-scored with it
const other = { required: 40, experience: 30, nice: 10, education: 10, credentials: 5, keywords: 5 };
store.editScores('p7', ['c3'], { key: 'keywords', field: 'weight', value: 50 });
store.syncServerPosts([{ id: 'p7', post_id: 7, advertisement_id: 1, ad_title: 'Ad', title: dm.title, package_equivalent: '', number_of_vacancies: 1, is_active: true, closing_date: '2026-12-01',
  updated_at: '2026-10-08 12:00:00', minExperience: 2, required: base.required, nice: base.nice, education: 'master', keywords: base.keywords, description: '', weights: other }]);
for (const c of job().candidates) assert.equal(c.result.parts.experience.weight, 30, `${c.id} follows the weightage from the server`);
assert.equal(job().candidates[2].manual, undefined);

// back to the default; when the server is unreachable it still applies here and says so
fail = true;
assert.equal(await store.setPostWeights('p7', null), false);
assert.equal(job().weights, null);
assert.deepEqual(job().candidates[0].result.parts.required.weight, weightsFor(dm.title).required);
console.log('criteria checks passed');
