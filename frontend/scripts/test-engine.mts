import fs from 'node:fs';
import { parseText } from '../src/lib/parser.ts';
import { score } from '../src/lib/scorer.ts';
import { TEMPLATES } from '../src/lib/jobData.ts';
import { SAMPLE_NDMA_POSTS as NDMA_PRESETS } from './fixtures/ndmaPosts.ts';
const dir = '../samples/';
const jobs = [NDMA_PRESETS[3], TEMPLATES[0]];
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.txt'))) {
  const text = fs.readFileSync(dir + f, 'utf8');
  const p = parseText(text, f);
  console.log('\n==', f, '\n', JSON.stringify({ name: p.name, email: p.email, phone: p.phone, father: p.fatherName, cnic: p.cnic, dob: p.dob, age: p.age, years: p.experienceYears, role: p.latestRole, edu: p.education, jobs: p.jobs.map((j) => `${j.title} @ ${j.company} (${j.months}m)`), certs: p.certifications, langs: p.languages, skills: p.skills.length, kpis: p.kpis.length }, null, 1));
  for (const jb of jobs) {
    const r = score(text, p, { ...jb, id: 'x', createdAt: 0, candidates: [] } as any);
    console.log(' ->', jb.title, r.total, r.grade, JSON.stringify(Object.fromEntries(Object.entries(r.parts).map(([k, v]) => [k, v.pct]))));
  }
}
