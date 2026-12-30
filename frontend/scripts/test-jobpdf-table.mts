// Table-style vacancy notice (NDMA): 8 posts in a numbered summary table, details in an interleaved multi-column table.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectJobs } from '../src/lib/jobpdf.ts';

const jobs = detectJobs(fs.readFileSync(new URL('./fixtures/ndma-vacancies.txt', import.meta.url), 'utf8'));
for (const j of jobs) console.log(`- ${j.title} | ${j.minExperience}y | ${j.education} | ${j.required.join(', ')}\n    ${j.description.slice(0, 160).replace(/\n+/g, ' / ')}`);

assert.deepEqual(jobs.map((j) => j.title), [
  'Deputy Manager (RM&M)', 'Assistant Manager (IT Ops)', 'Store man', 'Technician-IT (Multimedia Operations)',
  'Technician (Voice & NWs)', 'Office Assistant', 'Senior Store Supervisor', 'Deputy Manager (HR)',
]);
const by = Object.fromEntries(jobs.map((j) => [j.title, j]));
assert.match(by['Technician-IT (Multimedia Operations)'].description, /PPS-05 · Vacancies: 3/);
assert.match(by['Deputy Manager (RM&M)'].description, /military|media/i);
assert.match(by['Deputy Manager (HR)'].description, /recruitment/i);
assert.match(by['Store man'].description, /inventory|store/i);
assert.match(by['Office Assistant'].description, /correspondence|clerical/i);
assert.equal(by['Deputy Manager (RM&M)'].minExperience, 8);
assert.equal(by['Senior Store Supervisor'].minExperience, 8);
assert.ok(by['Deputy Manager (HR)'].minExperience >= 4);
assert.ok(!jobs.some((j) => /Director|Supervisor \/$/.test(j.title)));
console.log('table announcement: all 8 posts detected');
