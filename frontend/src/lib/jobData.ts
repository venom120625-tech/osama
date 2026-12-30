import type { EduReq } from './types';

export interface JobPreset {
  title: string;
  minExperience: number;
  required: string[];
  nice: string[];
  education: EduReq;
  keywords: string[];
  description: string;
}

const t = (title: string, minExperience: number, required: string[], nice: string[], education: EduReq, keywords: string[], description: string): JobPreset => ({ title, minExperience, required, nice, education, keywords, description });

export const TEMPLATES: JobPreset[] = [
  t('Frontend Developer', 2, ['JavaScript', 'React', 'HTML', 'CSS'], ['TypeScript', 'Tailwind', 'Redux', 'Testing'], 'bachelor', ['responsive', 'ui'], 'Build responsive, accessible user interfaces with React and modern JavaScript.'),
  t('Backend Developer', 2, ['Node.js', 'SQL', 'REST API', 'PostgreSQL'], ['Docker', 'Redis', 'AWS', 'Microservices'], 'bachelor', ['api', 'scalable'], 'Design and maintain scalable APIs and data services.'),
  t('Full Stack Developer', 3, ['JavaScript', 'React', 'Node.js', 'SQL', 'Git'], ['TypeScript', 'Docker', 'AWS', 'MongoDB'], 'bachelor', ['full stack'], 'Deliver features end to end across frontend, backend and database.'),
  t('Mobile App Developer', 2, ['Flutter', 'Android', 'iOS', 'REST API'], ['Kotlin', 'Swift', 'React Native', 'Firebase'], 'bachelor', ['mobile', 'app store'], 'Build and ship native and cross-platform mobile applications.'),
  t('Data Analyst', 2, ['SQL', 'Excel', 'Python', 'Power BI'], ['Tableau', 'Statistics', 'Pandas'], 'bachelor', ['dashboards', 'reporting'], 'Turn data into insight through analysis, dashboards and reports.'),
  t('Graphic Designer', 2, ['Photoshop', 'Illustrator', 'Figma', 'Graphic Design'], ['UI/UX', 'Adobe XD'], 'none', ['branding', 'typography'], 'Create visual assets, branding and marketing collateral.'),
  t('Digital Marketing Specialist', 2, ['SEO', 'Content Marketing', 'Google Analytics', 'Social Media'], ['CRM', 'Excel'], 'bachelor', ['campaigns', 'engagement'], 'Plan and run digital campaigns across search, social and content channels.'),
  t('HR Manager', 5, ['Recruitment', 'HR', 'Payroll', 'Leadership'], ['Excel', 'Communication'], 'master', ['policy', 'onboarding'], 'Lead HR operations including hiring, payroll, policy and employee relations.'),
  t('Accountant', 3, ['Accounting', 'Bookkeeping', 'Taxation', 'Excel'], ['QuickBooks', 'Auditing', 'SAP'], 'bachelor', ['reconciliation', 'financial statements'], 'Maintain accounts, prepare statements and manage tax filings.'),
  t('Customer Support Specialist', 1, ['Customer Support', 'Communication', 'CRM', 'Problem Solving'], ['Excel', 'Jira'], 'none', ['tickets', 'resolution'], 'Resolve customer queries quickly and courteously across channels.'),
];
