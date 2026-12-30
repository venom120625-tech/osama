import assert from 'node:assert/strict';
import { SAMPLE_NDMA_POSTS as NDMA_PRESETS } from './fixtures/ndmaPosts.ts';
import { parseText } from '../src/lib/parser.ts';
import { applyOverrides, ASSISTANT_MANAGER_WEIGHTS, gradeOf, PART_KEYS, score, scoresExperience, weightsFor, WEIGHTS } from '../src/lib/scorer.ts';
import type { Job, ScoreResult } from '../src/lib/types.ts';

const sum = (w: Record<string, number>) => Object.values(w).reduce((a, b) => a + b, 0);
const totalOf = (r: ScoreResult) => Math.round(PART_KEYS.reduce((a, k) => a + (r.parts[k].weight * r.parts[k].pct) / 100, 0));

// ---- which posts score experience
for (const t of ['Assistant Manager AI & Machine Learning', 'Assistant Manager (IT Ops)', 'Asst. Manager HR', 'assistant-manager finance', 'Assistant Manager IT']) {
  assert.equal(scoresExperience(t), false, t);
  assert.equal(weightsFor(t).experience, 0, t);
}
for (const t of ['Deputy Manager HR', 'Manager AI & Data Intelligence', 'Senior Manager Operations', 'Assistant General Manager', 'HR Manager', 'Frontend Developer']) {
  assert.equal(scoresExperience(t), true, t);
  assert.equal(weightsFor(t).experience, WEIGHTS.experience, t);
}
assert.equal(sum(WEIGHTS), 100);
assert.equal(sum(ASSISTANT_MANAGER_WEIGHTS), 100);

// ---- scoring
const cv = `Ayesha Khan
ayesha.khan@example.com
+92 300 1234567

EXPERIENCE
Machine Learning Engineer at DataCorp | Jan 2016 - Present
Built deep learning models in Python with TensorFlow and Pandas for flood forecasting.

EDUCATION
BS Computer Science, NUST, 2015

SKILLS
Python, Machine Learning, TensorFlow, Deep Learning, Pandas, Docker, Statistics, Time Series

CERTIFICATIONS
TensorFlow Developer Certificate`;
const parsed = parseText(cv, 'ayesha.txt');
const noExperience = { ...parsed, experienceYears: 0, jobs: [] };
assert.ok(parsed.experienceYears > 5, `parser should find the work history (got ${parsed.experienceYears} yrs)`);

const mkJob = (i: number, id: string): Job => ({ ...NDMA_PRESETS[i], id, createdAt: 0, candidates: [] });
const am = mkJob(6, 'am'); // Assistant Manager AI & Machine Learning
const dm = mkJob(3, 'dm'); // Deputy Manager AI Forecasting & Risk Intelligence
assert.match(am.title, /^Assistant Manager/);
assert.match(dm.title, /^Deputy Manager/);

const amR = score(cv, parsed, am);
assert.deepEqual(amR.parts.experience, { pct: 0, weight: 0, label: 'Experience', excluded: true });
assert.equal(PART_KEYS.reduce((a, k) => a + amR.parts[k].weight, 0), 100);
assert.equal(amR.parts.required.weight, ASSISTANT_MANAGER_WEIGHTS.required);
assert.equal(score(cv, noExperience, am).total, amR.total, 'experience must not move an Assistant Manager score');
assert.ok(![...amR.strengths, ...amR.weaknesses].some((s) => /minimum|work history/i.test(s)), 'no experience-based strengths / watch-outs');
assert.ok(Math.abs(totalOf(amR) - amR.total) <= 1);

const dmR = score(cv, parsed, dm);
assert.equal(dmR.parts.experience.weight, WEIGHTS.experience);
assert.equal(dmR.parts.experience.excluded, undefined);
assert.ok(dmR.parts.experience.pct > 0);
assert.ok(dmR.total > score(cv, noExperience, dm).total, 'experience counts for Deputy Manager');
assert.ok(dmR.strengths.some((s) => /minimum/.test(s)));

// ---- manual overrides
assert.equal(applyOverrides(dmR, undefined), dmR);
assert.equal(applyOverrides(dmR, {}), dmR);
const o = applyOverrides(dmR, { required: { weight: 60 }, keywords: { pct: 100 } });
assert.equal(o.parts.required.weight, 60);
assert.equal(o.parts.required.pct, dmR.parts.required.pct);
assert.equal(o.parts.keywords.pct, 100);
assert.equal(o.total, totalOf(o));
assert.equal(o.grade, gradeOf(o.total));
const amO = applyOverrides(amR, { experience: { weight: 30, pct: 100 }, education: { weight: 20 } });
assert.equal(amO.parts.experience.weight, 0, 'excluded criterion ignores edits');
assert.equal(amO.parts.experience.pct, 0);
assert.equal(amO.parts.education.weight, 20);

// ---- store: migration of results saved before position-based weightage, bulk edits, re-scoring, reset
const KEY = 'talentlens_pro_v1';
const mem = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) },
});
const cand = (id: string, result: ScoreResult) => ({ id, fileName: `${id}.txt`, addedAt: 0, stage: 'new', referredBy: '', rating: { technical: 0, communication: 0, culture: 0 }, notes: [], cvText: cv, parsed, result, summary: 'old' });
const oldAmResult = score(cv, parsed, { ...am, title: 'Manager AI & Machine Learning' }); // the old fixed weightage
assert.equal(oldAmResult.parts.experience.weight, 20);
mem.set(KEY, JSON.stringify({ jobs: [{ ...am, candidates: [cand('a1', oldAmResult)] }, { ...dm, candidates: [cand('d1', dmR)] }], activeJobId: 'am' }));

const store = await import('../src/lib/store.ts');
const job = (id: string) => store.getState().jobs.find((j) => j.id === id)!;
const cOf = (jobId: string, id: string) => job(jobId).candidates.find((c) => c.id === id)!;

assert.equal(cOf('am', 'a1').result.parts.experience.excluded, true, 'saved Assistant Manager results are re-scored on load');
assert.equal(cOf('am', 'a1').result.total, amR.total);
assert.notEqual(cOf('am', 'a1').summary, 'old');
assert.deepEqual(cOf('dm', 'd1').result, dmR, 'other posts are left as saved');
assert.equal(cOf('dm', 'd1').summary, 'old');

// single-CV edits: set, step, clamp
store.editScores('dm', ['d1'], { key: 'required', field: 'weight', value: 50 });
store.editScores('dm', ['d1'], { key: 'education', field: 'pct', delta: -5 });
store.editScores('dm', ['d1'], { key: 'keywords', field: 'pct', value: 250 });
let d1 = cOf('dm', 'd1');
assert.deepEqual(d1.manual, { required: { weight: 50 }, education: { pct: dmR.parts.education.pct - 5 }, keywords: { pct: 100 } });
assert.equal(d1.result.parts.required.weight, 50);
assert.equal(d1.result.parts.keywords.pct, 100);
assert.equal(d1.result.total, totalOf(d1.result));
assert.ok(d1.summary.includes(`Overall ${d1.result.total}/100`), 'summary follows the edited total');
await store.storeReady;
await new Promise((r) => setTimeout(r, 20)); // the store saves in the background (IndexedDB, else localStorage)
assert.ok(mem.get(KEY)!.includes('"manual"'), 'edits are saved');

// re-scoring (keyword added, job edited) keeps the manual edits
store.addKeyword('dm', 'flood');
d1 = cOf('dm', 'd1');
assert.equal(d1.result.parts.required.weight, 50);
assert.equal(d1.result.parts.keywords.pct, 100);
const { id: _id, createdAt: _c, candidates: _cs, ...input } = job('dm');
store.updateJob('dm', { ...input, title: 'Assistant Manager AI Forecasting' });
d1 = cOf('dm', 'd1');
assert.equal(d1.result.parts.experience.excluded, true, 'renamed to Assistant Manager: experience no longer scored');
assert.equal(d1.result.parts.experience.weight, 0);
assert.equal(d1.result.parts.required.weight, 50, 'manual weightage survives the job edit');
store.updateJob('dm', { ...input, title: dm.title });
assert.equal(cOf('dm', 'd1').result.parts.experience.weight, 20, 'back to Deputy Manager: experience scored again');

// experience can't be given weight on an Assistant Manager post
store.editScores('am', ['a1'], { key: 'experience', field: 'weight', value: 20 });
assert.equal(cOf('am', 'a1').manual, undefined);
assert.equal(cOf('am', 'a1').result.parts.experience.weight, 0);

// bulk edits across several CVs
const b = store.addCandidate('am', 'b.txt', cv.replace('Docker', ''), parseText(cv.replace('Docker', ''), 'b.txt'), '')!;
const c = store.addCandidate('am', 'c.txt', cv, noExperience, '')!;
const ids = ['a1', b.id, c.id];
store.editScores('am', ids, { key: 'education', field: 'weight', value: 25 });
store.editScores('am', ids, { key: 'credentials', field: 'pct', delta: 5 });
store.editScores('am', ids, { key: 'credentials', field: 'pct', delta: 5 }); // successive steps accumulate
for (const id of ids) {
  const x = cOf('am', id);
  assert.equal(x.result.parts.education.weight, 25);
  assert.equal(x.result.total, totalOf(x.result));
  assert.equal(x.result.grade, gradeOf(x.result.total));
}
assert.equal(cOf('am', b.id).result.parts.credentials.pct, Math.min(100, b.result.parts.credentials.pct + 10));
assert.equal(cOf('am', 'a1').result.total, cOf('am', c.id).result.total, 'experience still makes no difference');

// reset goes back to the automatic values
store.resetScores('dm', ['d1']);
d1 = cOf('dm', 'd1');
assert.equal(d1.manual, undefined);
assert.deepEqual(d1.result, score(d1.cvText, d1.parsed, job('dm')));

console.log('weightage tests passed');
