// Simulates the applicant portal and checks that new applications become scored local candidates.
import fs from 'node:fs';

const mem = new Map<string, string>();
(globalThis as any).localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
(globalThis as any).window = { dispatchEvent() { return true; }, addEventListener() {}, removeEventListener() {} };
(globalThis as any).CustomEvent = class { constructor(public type: string, public init?: unknown) {} };
(globalThis as any).Event = class { constructor(public type: string) {} };

const cv = fs.readFileSync('../samples/cv_ayesha_khan.txt', 'utf8');
const cv2 = fs.readFileSync('../samples/cv_bilal_ahmed.txt', 'utf8');
const statusPuts: string[] = [];

let rows = [
  { id: 1, job_id: 'job-ai', job_title: 'Deputy Manager AI Forecasting', file_name: 'ayesha.txt', status: 'new', created_at: '2026-09-25 10:00:00', updated_at: '2026-09-25 10:00:00', full_name: 'Ayesha Khan', email: 'ayesha.khan@example.com' },
  { id: 2, job_id: 'job-ai', job_title: 'Deputy Manager AI Forecasting', file_name: 'bilal.txt', status: 'interview', created_at: '2026-09-25 10:05:00', updated_at: '2026-09-25 10:05:00', full_name: 'Bilal Ahmed', email: 'bilal.ahmed@example.com' },
];
const texts: Record<number, string> = { 1: cv, 2: cv2 };
const publishedJob = { id: 'job-ai', title: 'Deputy Manager AI Forecasting', minExperience: 5, required: ['Machine Learning', 'Python', 'Time Series', 'Statistics'], nice: ['GIS'], education: 'master', description: 'Forecasting and risk intelligence.' };

(globalThis as any).fetch = async (url: string, opts: any = {}) => {
  const json = (data: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(data) });
  if (opts.method === 'PUT') { statusPuts.push(`${url} ${opts.body}`); return json({ ok: true }); }
  if (url === '/api/portal/applications') return json(rows);
  if (url === '/api/portal/jobs-all') return json([publishedJob]);
  const m = url.match(/\/api\/portal\/applications\/(\d+)$/);
  if (m) {
    const extra = +m[1] === 1 ? { form_data: JSON.stringify({ name: 'Ayesha K. Khan', fatherName: 'Muhammad Khan', cnic: '35202-1234567-1', dob: '1994-03-14', qualifications: [], experience: [], skills: [] }), photo: 'data:image/jpeg;base64,/9j/AAAA' } : {};
    return json({ ...rows.find((r) => r.id === +m[1]), cv_text: texts[+m[1]], ...extra });
  }
  return { ok: false, status: 404, text: async () => '{}' };
};

const { syncApplications } = await import('../src/lib/appsync.ts');
const { getState, setStage, deleteJob } = await import('../src/lib/store.ts');

const fail = (m: string) => { console.log('FAIL:', m); process.exit(1); };

let r = await syncApplications();
let st = getState();
console.log('1) first sync: added', r.added, '| local jobs:', st.jobs.map((j) => j.title), '| candidates:', st.jobs[0].candidates.map((c) => `${c.parsed.name} ${c.result.total} [${c.stage}] app#${c.appId}`));
if (r.added !== 2 || st.jobs.length !== 1) fail('applications should create the job and 2 candidates');
if (st.jobs[0].candidates.find((c) => c.appId === 2)?.stage !== 'interview') fail('server status should carry over');
const withForm = st.jobs[0].candidates.find((c) => c.appId === 1)!;
console.log('   form + photo carried to HR:', withForm.form?.fatherName, '|', withForm.photo?.slice(0, 22), '| name from form:', withForm.parsed.name);
if (!withForm.form || withForm.form.fatherName !== 'Muhammad Khan' || !withForm.photo?.startsWith('data:image/jpeg')) fail('applicant form and photo must reach the HR candidate');
if (withForm.parsed.name !== 'Ayesha K. Khan') fail('the name typed on the form should win');
if (st.jobs[0].candidates.find((c) => c.appId === 2)?.photo) fail('an application without a photo must not get one');

r = await syncApplications();
console.log('2) second sync (nothing new): added', r.added, '| candidates:', getState().jobs[0].candidates.length);
if (r.added !== 0 || getState().jobs[0].candidates.length !== 2) fail('must not import twice');

rows = [...rows, { id: 3, job_id: 'job-ai', job_title: 'Deputy Manager AI Forecasting', file_name: 'sana.txt', status: 'new', created_at: '2026-09-25 10:10:00', updated_at: '2026-09-25 10:10:00', full_name: 'Sana Malik', email: 'sana.malik@example.com' }];
texts[3] = fs.readFileSync('../samples/cv_sana_malik.txt', 'utf8');
r = await syncApplications();
console.log('3) new application arrives: added', r.added, '| total candidates:', getState().jobs[0].candidates.length);
if (r.added !== 1) fail('new application should be imported');

const job = getState().jobs[0];
const ayesha = job.candidates.find((c) => c.appId === 1)!;
setStage(job.id, ayesha.id, 'shortlisted');
await new Promise((res) => setTimeout(res, 50));
console.log('4) HR shortlists Ayesha -> portal notified:', statusPuts);
if (!statusPuts.some((p) => p.includes('/applications/1/status') && p.includes('shortlisted'))) fail('status should be pushed to the portal');

deleteJob(job.id);
rows = [...rows];
r = await syncApplications();
console.log('5) HR deletes the job locally -> re-created by sync?', getState().jobs.length > 0);
if (getState().jobs.length !== 0) fail('a deleted job must not come back');
console.log('ALL CHECKS PASSED');
