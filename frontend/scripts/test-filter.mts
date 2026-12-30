// Checks the Candidates page filter: each field narrows the list as its label says, and clearing shows everyone again.
import assert from 'node:assert/strict';
import { activeCount, descriptionNeed, EMPTY_FILTER, filterFromJob, matchesFilter, splitList, type CandidateFilter } from '../src/lib/candidateFilter.ts';
import { emptyForm, withFormDetails } from '../src/lib/applicantForm.ts';
import { parseText } from '../src/lib/parser.ts';
import type { Candidate, Job } from '../src/lib/types.ts';

const cv = (name: string, text: string) => {
  const cvText = `${name}\n${name.toLowerCase().replace(/\s+/g, '.')}@example.com\n${text}`;
  return { id: name, cvText, parsed: parseText(cvText, `${name}.pdf`) } as unknown as Candidate;
};

const ayesha = cv('Ayesha Khan', `EDUCATION
MS / MPhil in Remote Sensing and GIS, NUST (2016)

EXPERIENCE
GIS Analyst | SUPARCO | Flood mapping and early warning dashboards using ArcGIS, Python and Google Earth Engine for disaster risk reduction. | Jan 2016 – Dec 2023

SKILLS
ArcGIS, Python, Remote Sensing, Power BI`);
const bilal = cv('Bilal Ahmed', `EDUCATION
BS in Computer Science, FAST (2021)

EXPERIENCE
Software Developer | Systems Ltd | Built web applications with React and Node.js. | Jul 2021 – Jun 2024

SKILLS
JavaScript, React, SQL`);
const sana = cv('Sana Malik', `EDUCATION
Intermediate / HSSC (FA, FSc, ICS), Federal Board (2019)

EXPERIENCE
Office Assistant | Local NGO | Data entry and record keeping. Supported flood relief camps. | Mar 2022 – Feb 2023

SKILLS
MS Office, Urdu typing`);
const all = [ayesha, bilal, sana];
const run = (f: Partial<CandidateFilter>) => all.filter((c) => matchesFilter(c, { ...EMPTY_FILTER, ...f })).map((c) => c.id);
console.log('parsed:', all.map((c) => `${c.id}: ${c.parsed.experienceYears.toFixed(1)} yrs, education level ${c.parsed.education.level}`).join(' | '));

// portal CVs put each job on one line with the dates last; long duties must not hide the job (parser 2.3)
const job0 = ayesha.parsed.jobs[0];
assert.ok(ayesha.parsed.experienceYears > 7.5, `long portal job line should count: got ${ayesha.parsed.experienceYears}`);
assert.equal(job0.title, 'GIS Analyst');
assert.equal(job0.company, 'SUPARCO');
assert.match(job0.text, /Flood mapping/);

// no filter: everyone
assert.deepEqual(run({}), ['Ayesha Khan', 'Bilal Ahmed', 'Sana Malik']);
assert.equal(activeCount(EMPTY_FILTER), 0);

// minimum experience and education are "at least"
assert.deepEqual(run({ minExperience: 5 }), ['Ayesha Khan']);
assert.deepEqual(run({ minExperience: 2 }), ['Ayesha Khan', 'Bilal Ahmed']);
assert.deepEqual(run({ education: 'bachelor' }), ['Ayesha Khan', 'Bilal Ahmed']);
assert.deepEqual(run({ education: 'master' }), ['Ayesha Khan']);
assert.deepEqual(run({ education: 'phd' }), []);

// required skills: all of them; synonyms count the same way as in the AI score
assert.deepEqual(run({ required: ['GIS', 'Python'] }), ['Ayesha Khan']);
assert.deepEqual(run({ required: ['React'] }), ['Bilal Ahmed']);
assert.deepEqual(run({ required: ['GIS', 'React'] }), []);

// nice-to-have: at least one
assert.deepEqual(run({ nice: ['Power BI', 'SQL'] }), ['Ayesha Khan', 'Bilal Ahmed']);

// screening keywords: all must appear
assert.deepEqual(run({ keywords: ['flood'] }), ['Ayesha Khan', 'Sana Malik']);
assert.deepEqual(run({ keywords: ['flood', 'early warning'] }), ['Ayesha Khan']);

// post description: at least half of its main terms
const desc = 'Flood mapping and flood early warning with satellite imagery; disaster risk reduction dashboards.';
console.log('description terms:', descriptionNeed(desc));
assert.deepEqual(run({ description: desc }), ['Ayesha Khan']);

// several at once narrow together; clearing (the empty filter) shows everyone again
const combined: Partial<CandidateFilter> = { minExperience: 1, education: 'bachelor', keywords: ['flood'] };
assert.deepEqual(run(combined), ['Ayesha Khan']);
assert.equal(activeCount({ ...EMPTY_FILTER, ...combined }), 3);
assert.deepEqual(run(EMPTY_FILTER), ['Ayesha Khan', 'Bilal Ahmed', 'Sana Malik']);

// typed lists and the post's own criteria
assert.deepEqual(splitList(' GIS, Python ,, gis ,ArcGIS '), ['GIS', 'Python', 'ArcGIS']);
const job = { minExperience: 5, education: 'master', required: ['GIS'], nice: ['Power BI'], keywords: ['flood'], description: '' } as unknown as Job;
assert.deepEqual(run(filterFromJob(job)), ['Ayesha Khan']);

// re-reading a CV (new parser version) keeps the details the applicant typed on the form
const form = { ...emptyForm(), name: 'Ayesha K. Khan', cnic: '35202-1234567-1', contact: '0300-1112223' };
const again = withFormDetails(parseText(ayesha.cvText, 'a.pdf'), form, { name: 'Old Name' });
assert.equal(again.name, 'Ayesha K. Khan');
assert.equal(again.cnic, '35202-1234567-1');
assert.equal(again.phone, '0300-1112223');
assert.equal(withFormDetails(parseText(bilal.cvText, 'b.pdf'), undefined, { name: 'Bilal Ahmed' }).name, 'Bilal Ahmed');

console.log('ALL FILTER CHECKS PASSED');
