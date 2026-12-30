import assert from 'node:assert/strict';
import { parseText } from '../src/lib/parser.ts';
import { detectRedFlags } from '../src/lib/redflags.ts';

const now = 2026 * 12 + 8; // Sep 2026
const job = (title: string, start: number, end: number, current = false) => ({ title, company: 'X', start, end, current, months: end - start, text: '' });
const base = parseText('Jane Doe\njane@x.com\n+92 300 1234567', 'a.txt');

// clean history: nothing flagged
assert.deepEqual(detectRedFlags({ ...base, jobs: [job('Engineer', 2018 * 12, 2022 * 12), job('Senior Engineer', 2022 * 12 + 1, now, true)] }, 'cv', now), []);

// gap, job-hopping, inflated claim, not currently working
const hopper = { ...base, jobs: [job('Analyst', 2019 * 12, 2019 * 12 + 8), job('Analyst', 2020 * 12 + 6, 2021 * 12), job('Analyst', 2021 * 12 + 1, 2021 * 12 + 9), job('Analyst', 2022 * 12, 2022 * 12 + 10)] };
const kinds = detectRedFlags(hopper, 'Results-driven analyst with 10+ years of experience in BI.', now).map((f) => f.kind);
for (const k of ['gap', 'hopping', 'claim']) assert.ok(kinds.includes(k as any), `expected ${k} in ${kinds}`);
assert.ok(detectRedFlags(hopper, '', now).some((f) => /Not working for/.test(f.detail)));

// overlapping full roles
assert.ok(detectRedFlags({ ...base, jobs: [job('A', 2020 * 12, 2023 * 12), job('B', 2021 * 12, 2024 * 12, false)] }, '', now).some((f) => f.kind === 'overlap'));

// no contact details
assert.ok(detectRedFlags({ ...base, email: '', phone: '', jobs: [] }, '', now).some((f) => f.kind === 'contact'));

// real parser output end-to-end
const cv = `Ali Khan\nali@mail.com\nEXPERIENCE\nSoftware Engineer at Foo | Jan 2015 - Mar 2016\nDeveloper at Bar | Jan 2019 - Present\nI have 12 years of experience.`;
const p = parseText(cv, 'cv.txt');
console.log(detectRedFlags(p, cv, now));
console.log('redflag tests passed');
