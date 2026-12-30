// SkillDB: canonical skill taxonomy with aliases and adjacent ("related") skills.

export interface SkillDef {
  alias?: string[];
  rel?: string[];
  cat: string;
}

const T: Record<string, SkillDef> = {
  // languages
  javascript: { alias: ['js', 'ecmascript', 'es6'], rel: ['typescript', 'node.js'], cat: 'languages' },
  typescript: { alias: ['ts'], rel: ['javascript'], cat: 'languages' },
  python: { alias: ['python3'], rel: ['django', 'flask'], cat: 'languages' },
  java: { alias: ['core java', 'j2ee'], rel: ['spring', 'kotlin'], cat: 'languages' },
  'c++': { alias: ['cpp'], rel: ['c', 'c#'], cat: 'languages' },
  c: { rel: ['c++', 'embedded systems'], cat: 'languages' },
  'c#': { alias: ['csharp', 'c sharp'], rel: ['.net', 'java'], cat: 'languages' },
  go: { alias: ['golang'], rel: ['rust'], cat: 'languages' },
  rust: { rel: ['go', 'c++'], cat: 'languages' },
  php: { rel: ['laravel'], cat: 'languages' },
  ruby: { alias: ['ruby on rails', 'rails'], cat: 'languages' },
  kotlin: { rel: ['java', 'android'], cat: 'languages' },
  swift: { rel: ['ios'], cat: 'languages' },
  r: { alias: ['r programming'], rel: ['python', 'statistics'], cat: 'languages' },
  matlab: { rel: ['python', 'simulink'], cat: 'languages' },
  bash: { alias: ['shell scripting', 'shell'], rel: ['linux'], cat: 'languages' },
  sql: { alias: ['t-sql', 'pl/sql'], rel: ['postgresql', 'mysql'], cat: 'database' },
  // web
  react: { alias: ['react.js', 'reactjs'], rel: ['vue', 'angular', 'next.js'], cat: 'web' },
  'next.js': { alias: ['nextjs'], rel: ['react'], cat: 'web' },
  vue: { alias: ['vue.js', 'vuejs'], rel: ['react', 'angular'], cat: 'web' },
  angular: { alias: ['angularjs'], rel: ['react', 'vue'], cat: 'web' },
  svelte: { rel: ['react', 'vue'], cat: 'web' },
  html: { alias: ['html5'], rel: ['css'], cat: 'web' },
  css: { alias: ['css3'], rel: ['sass', 'tailwind'], cat: 'web' },
  sass: { alias: ['scss'], rel: ['css'], cat: 'web' },
  tailwind: { alias: ['tailwind css', 'tailwindcss'], rel: ['css', 'bootstrap'], cat: 'web' },
  bootstrap: { rel: ['tailwind', 'css'], cat: 'web' },
  'node.js': { alias: ['nodejs', 'node'], rel: ['express', 'javascript'], cat: 'web' },
  express: { alias: ['express.js', 'expressjs'], rel: ['node.js'], cat: 'web' },
  django: { rel: ['python', 'flask'], cat: 'web' },
  flask: { rel: ['python', 'django', 'fastapi'], cat: 'web' },
  fastapi: { rel: ['flask', 'python'], cat: 'web' },
  spring: { alias: ['spring boot', 'springboot'], rel: ['java'], cat: 'web' },
  laravel: { rel: ['php'], cat: 'web' },
  '.net': { alias: ['dotnet', 'asp.net', '.net core'], rel: ['c#'], cat: 'web' },
  graphql: { rel: ['rest api'], cat: 'web' },
  'rest api': { alias: ['rest', 'restful', 'restful api', 'rest apis'], rel: ['graphql'], cat: 'web' },
  webpack: { rel: ['vite'], cat: 'web' },
  redux: { rel: ['react'], cat: 'web' },
  // mobile
  android: { alias: ['android development'], rel: ['kotlin', 'flutter'], cat: 'mobile' },
  ios: { alias: ['ios development'], rel: ['swift', 'flutter'], cat: 'mobile' },
  flutter: { alias: ['dart'], rel: ['react native'], cat: 'mobile' },
  'react native': { alias: ['react-native'], rel: ['flutter', 'react'], cat: 'mobile' },
  // AI / data
  'machine learning': { alias: ['ml'], rel: ['deep learning', 'data science'], cat: 'ai-data' },
  'deep learning': { alias: ['dl', 'neural networks'], rel: ['machine learning', 'tensorflow', 'pytorch'], cat: 'ai-data' },
  'artificial intelligence': { alias: ['ai'], rel: ['machine learning'], cat: 'ai-data' },
  nlp: { alias: ['natural language processing'], rel: ['machine learning', 'llm'], cat: 'ai-data' },
  llm: { alias: ['large language models', 'llms', 'generative ai', 'genai'], rel: ['nlp'], cat: 'ai-data' },
  'computer vision': { alias: ['opencv', 'image processing'], rel: ['deep learning'], cat: 'ai-data' },
  tensorflow: { alias: ['tf', 'keras'], rel: ['pytorch', 'deep learning'], cat: 'ai-data' },
  pytorch: { rel: ['tensorflow', 'deep learning'], cat: 'ai-data' },
  'scikit-learn': { alias: ['sklearn', 'scikit learn'], rel: ['machine learning'], cat: 'ai-data' },
  pandas: { rel: ['numpy', 'python'], cat: 'ai-data' },
  numpy: { rel: ['pandas'], cat: 'ai-data' },
  'data science': { rel: ['machine learning', 'data analysis'], cat: 'ai-data' },
  'data analysis': { alias: ['data analytics', 'analytics'], rel: ['data science', 'excel'], cat: 'ai-data' },
  statistics: { alias: ['statistical analysis'], rel: ['data analysis'], cat: 'ai-data' },
  'time series': { alias: ['forecasting', 'time-series'], rel: ['machine learning'], cat: 'ai-data' },
  'power bi': { alias: ['powerbi'], rel: ['tableau'], cat: 'ai-data' },
  tableau: { rel: ['power bi'], cat: 'ai-data' },
  excel: { alias: ['microsoft excel', 'ms excel'], rel: ['data analysis'], cat: 'ai-data' },
  spark: { alias: ['apache spark', 'pyspark'], rel: ['hadoop'], cat: 'ai-data' },
  hadoop: { rel: ['spark'], cat: 'ai-data' },
  etl: { alias: ['data pipeline', 'data pipelines'], rel: ['airflow'], cat: 'ai-data' },
  airflow: { alias: ['apache airflow'], rel: ['etl'], cat: 'ai-data' },
  // database
  postgresql: { alias: ['postgres'], rel: ['mysql', 'sql'], cat: 'database' },
  mysql: { alias: ['mariadb'], rel: ['postgresql', 'sql'], cat: 'database' },
  mongodb: { alias: ['mongo'], rel: ['nosql'], cat: 'database' },
  nosql: { rel: ['mongodb', 'redis'], cat: 'database' },
  redis: { rel: ['nosql'], cat: 'database' },
  oracle: { alias: ['oracle db'], rel: ['sql'], cat: 'database' },
  'sql server': { alias: ['mssql', 'ms sql'], rel: ['sql'], cat: 'database' },
  firebase: { rel: ['nosql'], cat: 'database' },
  // cloud / devops
  aws: { alias: ['amazon web services'], rel: ['azure', 'gcp'], cat: 'cloud-devops' },
  azure: { alias: ['microsoft azure'], rel: ['aws', 'gcp'], cat: 'cloud-devops' },
  gcp: { alias: ['google cloud', 'google cloud platform'], rel: ['aws', 'azure'], cat: 'cloud-devops' },
  docker: { alias: ['containers', 'containerization'], rel: ['kubernetes'], cat: 'cloud-devops' },
  kubernetes: { alias: ['k8s'], rel: ['docker'], cat: 'cloud-devops' },
  terraform: { rel: ['ansible'], cat: 'cloud-devops' },
  ansible: { rel: ['terraform'], cat: 'cloud-devops' },
  jenkins: { rel: ['ci/cd'], cat: 'cloud-devops' },
  'ci/cd': { alias: ['cicd', 'ci cd', 'continuous integration'], rel: ['jenkins', 'github actions'], cat: 'cloud-devops' },
  'github actions': { rel: ['ci/cd'], cat: 'cloud-devops' },
  git: { alias: ['github', 'gitlab', 'version control'], cat: 'cloud-devops' },
  linux: { alias: ['unix', 'ubuntu'], rel: ['bash'], cat: 'cloud-devops' },
  nginx: { rel: ['linux'], cat: 'cloud-devops' },
  // GIS / IoT / embedded / networks
  gis: { alias: ['geographic information system', 'geographic information systems', 'geospatial'], rel: ['arcgis', 'qgis'], cat: 'gis-iot' },
  arcgis: { alias: ['arc gis', 'arcgis pro'], rel: ['qgis', 'gis'], cat: 'gis-iot' },
  qgis: { rel: ['arcgis', 'gis'], cat: 'gis-iot' },
  'remote sensing': { alias: ['satellite imagery'], rel: ['gis'], cat: 'gis-iot' },
  iot: { alias: ['internet of things'], rel: ['embedded systems', 'mqtt'], cat: 'gis-iot' },
  mqtt: { rel: ['iot'], cat: 'gis-iot' },
  'embedded systems': { alias: ['embedded', 'embedded c', 'firmware'], rel: ['microcontrollers', 'iot'], cat: 'gis-iot' },
  microcontrollers: { alias: ['arduino', 'stm32', 'esp32', 'microcontroller'], rel: ['embedded systems'], cat: 'gis-iot' },
  'raspberry pi': { rel: ['embedded systems', 'linux'], cat: 'gis-iot' },
  'edge computing': { alias: ['edge ai'], rel: ['iot'], cat: 'gis-iot' },
  lora: { alias: ['lorawan'], rel: ['iot', 'wireless networks'], cat: 'gis-iot' },
  'wireless networks': { alias: ['wireless communication', 'wsn', 'wifi'], rel: ['lora', 'networking'], cat: 'gis-iot' },
  'm2m': { alias: ['machine to machine'], rel: ['iot'], cat: 'gis-iot' },
  scada: { rel: ['iot'], cat: 'gis-iot' },
  networking: { alias: ['tcp/ip', 'computer networks'], rel: ['wireless networks'], cat: 'gis-iot' },
  'digital twin': { alias: ['digital twins'], rel: ['simulation', 'unity'], cat: 'gis-iot' },
  simulation: { alias: ['modeling and simulation'], rel: ['digital twin'], cat: 'gis-iot' },
  unity: { alias: ['unity3d', 'unity 3d'], rel: ['unreal engine'], cat: 'gis-iot' },
  'unreal engine': { alias: ['unreal'], rel: ['unity'], cat: 'gis-iot' },
  xr: { alias: ['extended reality', 'vr', 'ar', 'mixed reality', 'virtual reality', 'augmented reality'], rel: ['unity'], cat: 'gis-iot' },
  hydrology: { alias: ['hydrological modeling', 'hydrological modelling'], rel: ['gis'], cat: 'gis-iot' },
  'disaster management': { alias: ['disaster risk reduction', 'drr', 'disaster risk management'], cat: 'gis-iot' },
  // design
  figma: { rel: ['adobe xd', 'ui/ux'], cat: 'design' },
  'adobe xd': { alias: ['xd'], rel: ['figma'], cat: 'design' },
  photoshop: { alias: ['adobe photoshop'], rel: ['illustrator'], cat: 'design' },
  illustrator: { alias: ['adobe illustrator'], rel: ['photoshop'], cat: 'design' },
  'ui/ux': { alias: ['ux design', 'ui design', 'ux', 'user experience'], rel: ['figma'], cat: 'design' },
  'graphic design': { rel: ['photoshop', 'illustrator'], cat: 'design' },
  // business
  seo: { alias: ['search engine optimization'], rel: ['content marketing'], cat: 'business' },
  'content marketing': { alias: ['content strategy'], rel: ['seo'], cat: 'business' },
  'google analytics': { rel: ['seo'], cat: 'business' },
  'social media': { alias: ['social media marketing'], rel: ['content marketing'], cat: 'business' },
  'project management': { alias: ['pmp', 'project planning'], rel: ['agile'], cat: 'business' },
  agile: { alias: ['scrum', 'kanban'], rel: ['project management'], cat: 'business' },
  'stakeholder management': { alias: ['stakeholder engagement'], rel: ['project management'], cat: 'business' },
  jira: { rel: ['agile'], cat: 'business' },
  accounting: { alias: ['financial accounting'], rel: ['bookkeeping', 'auditing'], cat: 'business' },
  bookkeeping: { rel: ['accounting'], cat: 'business' },
  auditing: { alias: ['audit'], rel: ['accounting'], cat: 'business' },
  taxation: { alias: ['tax', 'tax filing'], rel: ['accounting'], cat: 'business' },
  quickbooks: { rel: ['accounting'], cat: 'business' },
  sap: { rel: ['erp'], cat: 'business' },
  erp: { rel: ['sap'], cat: 'business' },
  recruitment: { alias: ['talent acquisition', 'recruiting'], rel: ['hr'], cat: 'business' },
  hr: { alias: ['human resources', 'human resource management'], rel: ['recruitment'], cat: 'business' },
  payroll: { rel: ['hr'], cat: 'business' },
  'customer support': { alias: ['customer service', 'customer success'], rel: ['crm'], cat: 'business' },
  crm: { alias: ['salesforce', 'hubspot'], rel: ['customer support'], cat: 'business' },
  communication: { alias: ['communication skills'], cat: 'business' },
  leadership: { alias: ['team leadership', 'team management'], cat: 'business' },
  'problem solving': { alias: ['problem-solving'], cat: 'business' },
  'technical writing': { alias: ['report writing'], cat: 'business' },
  research: { alias: ['research and development', 'r&d'], cat: 'business' },
  testing: { alias: ['qa', 'quality assurance', 'unit testing', 'test automation'], rel: ['selenium'], cat: 'web' },
  selenium: { rel: ['testing'], cat: 'web' },
  microservices: { alias: ['micro services'], rel: ['docker'], cat: 'web' },
};

export const TAXONOMY = T;

const norm = (s: string) => s.toLowerCase().replace(/[‐-―]/g, '-').replace(/\s+/g, ' ').trim();
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const aliasToCanon = new Map<string, string>();
for (const [k, v] of Object.entries(T)) {
  aliasToCanon.set(k, k);
  (v.alias || []).forEach((a) => aliasToCanon.set(norm(a), k));
}

export interface TextIndex {
  text: string;
  tokens: Set<string>;
}

export function buildIndex(raw: string): TextIndex {
  const text = ' ' + norm(raw) + ' ';
  const tokens = new Set(text.split(/[^a-z0-9+#./]+/).filter(Boolean));
  return { text, tokens };
}

export function editDistanceLE1(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : b.slice(i + 1) === a.slice(i);
}

/** Word-boundary match with a one-edit typo tolerance for single words of length >= 6. */
export function termInText(index: TextIndex, term: string): boolean {
  const t = norm(term);
  if (!t) return false;
  const re = new RegExp('(^|[^a-z0-9+#])' + esc(t) + '($|[^a-z0-9+#])');
  if (re.test(index.text)) return true;
  if (!t.includes(' ') && t.length >= 6) {
    for (const tok of index.tokens) if (Math.abs(tok.length - t.length) <= 1 && editDistanceLE1(tok, t)) return true;
  }
  return false;
}

export function canonicalOf(skill: string): string {
  const n = norm(skill);
  return aliasToCanon.get(n) || n;
}

export function displayName(skill: string): string {
  const c = canonicalOf(skill);
  const upper = new Set(['sql', 'aws', 'gcp', 'gis', 'iot', 'nlp', 'llm', 'html', 'css', 'php', 'seo', 'crm', 'erp', 'sap', 'hr', 'xr', 'etl', 'ios', 'm2m', 'mqtt', 'ci/cd', 'scada', 'ui/ux', 'lora', 'nosql', 'mssql', 'ml', 'ai']);
  if (upper.has(c)) return c.toUpperCase();
  if (c === 'javascript') return 'JavaScript';
  if (c === 'typescript') return 'TypeScript';
  if (c === 'postgresql') return 'PostgreSQL';
  if (c === 'mongodb') return 'MongoDB';
  if (c === 'mysql') return 'MySQL';
  if (c === 'graphql') return 'GraphQL';
  if (c === 'github actions') return 'GitHub Actions';
  if (c === 'power bi') return 'Power BI';
  return c.replace(/(^|[\s-])([a-z])/g, (_, p, ch) => p + ch.toUpperCase());
}

export function allSkills(): string[] {
  return Object.keys(T);
}

export function variantsOf(canon: string): string[] {
  return [canon, ...(T[canon]?.alias || [])];
}

export type MatchKind = 'exact' | 'related' | 'none';
export interface SkillMatch {
  kind: MatchKind;
  credit: number;
  via?: string;
}

// Short/ambiguous single-letter or 2-letter aliases need a stricter check.
export const AMBIGUOUS = new Set(['c', 'r', 'go', 'ai', 'ar', 'vr', 'ts', 'js', 'dl', 'ml', 'tf', 'xd', 'ux', 'qa', 'tax', 'audit', 'rest', 'node', 'shell', 'rails', 'embedded', 'analytics', 'research', 'unreal', 'containers']);

function hasVariant(index: TextIndex, v: string): boolean {
  if (v === 'c') return /(^|[\s,(/])c(\s*[,/)]|\s+programming|\s+language)/.test(index.text) || /\bc\/c\+\+|\bc,\s*c\+\+/.test(index.text);
  if (v === 'r') return /\br\s+(programming|language|studio)|\b(python|sql)[,/ ]+r[,/ )]/.test(index.text);
  if (v === 'go') return /\bgolang\b|\bgo\s+(language|programming|lang)\b/.test(index.text);
  if (AMBIGUOUS.has(v)) {
    const re = new RegExp('(^|[^a-z0-9+#])' + esc(v) + '($|[^a-z0-9+#])');
    return re.test(index.text);
  }
  return termInText(index, v);
}

export function hasCanonical(index: TextIndex, canon: string): boolean {
  return variantsOf(canon).some((v) => hasVariant(index, v));
}

export function matchSkill(index: TextIndex, skill: string): SkillMatch {
  const canon = canonicalOf(skill);
  if (T[canon]) {
    if (hasCanonical(index, canon)) return { kind: 'exact', credit: 1 };
    for (const r of T[canon].rel || []) {
      if (T[r] && hasCanonical(index, r)) return { kind: 'related', credit: 0.5, via: displayName(r) };
    }
    // reverse relation: candidate has X whose rel list contains the wanted skill
    for (const [k, def] of Object.entries(T)) {
      if ((def.rel || []).includes(canon) && hasCanonical(index, k)) return { kind: 'related', credit: 0.5, via: displayName(k) };
    }
    return { kind: 'none', credit: 0 };
  }
  return termInText(index, skill) ? { kind: 'exact', credit: 1 } : { kind: 'none', credit: 0 };
}

export function extractSkills(text: string): string[] {
  const idx = buildIndex(text);
  return Object.keys(T).filter((k) => hasCanonical(idx, k)).map(displayName);
}

export const SkillDB = { TAXONOMY, buildIndex, termInText, matchSkill, extractSkills, displayName, canonicalOf, allSkills };
