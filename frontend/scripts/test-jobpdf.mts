import { detectJobs } from '../src/lib/jobpdf.ts';

const notice = `
GOVERNMENT OF PAKISTAN
NATIONAL DISASTER MANAGEMENT AUTHORITY
Prime Minister's Office, Islamabad
ADVERTISEMENT
Applications are invited for the following positions on contract basis.

Summary of Posts
Manager AI & Data Intelligence PPS-09  1 post
Assistant Manager IoT Systems PPS-07  2 posts

Manager AI & Data Intelligence
Qualification: Master's degree (18 years education) in Computer Science, Data Science or related field from a HEC recognized university.
Experience: Minimum 8 years of relevant experience in machine learning, Python and data analytics for risk forecasting.
Knowledge of TensorFlow and deep learning is required. GIS experience is preferred.
Maximum age 40 years.

Assistant Manager IoT Systems
Qualification: Bachelor's degree (16 years education) in Electrical Engineering or Computer Science.
3 years of professional experience in IoT, embedded systems, MQTT and networking.
Experience with LoRa and Raspberry Pi will be an added advantage.
Maximum age 35 years.

How to apply: send your CV to the address below. Last date: 30 June 2026.
`;

const jobs = detectJobs(notice);
console.log('posts detected:', jobs.length);
for (const j of jobs) {
  console.log('\n-', j.title);
  console.log('  exp:', j.minExperience, '| edu:', j.education);
  console.log('  required:', j.required.join(', '));
  console.log('  nice:', j.nice.join(', '));
  console.log('  keywords:', j.keywords.join(', '));
  console.log('  desc chars:', j.description.length);
}
console.log('\nplain single-post doc ->', detectJobs('Senior Data Analyst\nWe need SQL, Python and Power BI skills with 4 years of experience. Bachelor degree required. You will build dashboards.').map((j) => j.title));
