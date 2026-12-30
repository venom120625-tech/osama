import type { UniversityCriteria, UniversityTier } from './types';

export const PAKISTANI_UNIVERSITIES = [
  'Aga Khan University', 'Air University', 'Bahria University', 'Bahauddin Zakariya University',
  'Beaconhouse National University', 'COMSATS University Islamabad', 'Dow University of Health Sciences',
  'Fatima Jinnah Women University', 'Forman Christian College', 'Ghulam Ishaq Khan Institute (GIKI)',
  'Government College University Lahore', 'Government College University Faisalabad', 'Hamdard University',
  'Institute of Business Administration Karachi (IBA)', 'Institute of Space Technology (IST)',
  'International Islamic University Islamabad', 'Islamia College Peshawar', 'King Edward Medical University',
  'Lahore University of Management Sciences (LUMS)', 'Mehran University of Engineering and Technology',
  'National University of Computer and Emerging Sciences (FAST-NUCES)',
  'National University of Medical Sciences (NUMS)', 'National University of Sciences and Technology (NUST)',
  'National University of Modern Languages (NUML)', 'NED University of Engineering and Technology',
  'Pakistan Institute of Engineering and Applied Sciences (PIEAS)', 'Quaid-i-Azam University',
  'University of Agriculture Faisalabad', 'University of Engineering and Technology Lahore',
  'University of Engineering and Technology Taxila', 'University of Engineering and Technology Peshawar',
  'University of Karachi', 'University of Lahore', 'University of Peshawar', 'University of the Punjab',
  'University of Veterinary and Animal Sciences', 'University of Sargodha', 'University of Gujrat',
  'University of Sindh', 'University of Malakand', 'University of Central Punjab', 'University of Faisalabad',
  'Sukkur IBA University', 'Shaheed Zulfikar Ali Bhutto Institute of Science and Technology (SZABIST)',
  'Iqra University', 'Riphah International University', 'Kinnaird College for Women', 'Lahore School of Economics',
  'Virtual University of Pakistan',
];

export const TOP_PAKISTANI_UNIVERSITIES = [
  'Aga Khan University',
  'Institute of Business Administration Karachi (IBA)',
  'Lahore University of Management Sciences (LUMS)',
  'National University of Sciences and Technology (NUST)',
  'National University of Computer and Emerging Sciences (FAST-NUCES)',
  'Pakistan Institute of Engineering and Applied Sciences (PIEAS)',
  'Quaid-i-Azam University',
  'Ghulam Ishaq Khan Institute (GIKI)',
  'National University of Medical Sciences (NUMS)',
  'University of Engineering and Technology Lahore',
  'University of the Punjab',
];

export const INTERNATIONAL_UNIVERSITIES = [
  'Harvard University',
  'Massachusetts Institute of Technology (MIT)',
  'Stanford University',
  'University of Oxford',
  'University of Cambridge',
  'ETH Zurich',
  'Imperial College London',
  'National University of Singapore',
  'University of Toronto',
  'Tsinghua University',
  'University College London',
  'Yale University',
];

export const DEFAULT_UNIVERSITY_CRITERIA: UniversityCriteria = {
  international: INTERNATIONAL_UNIVERSITIES,
  national: TOP_PAKISTANI_UNIVERSITIES,
  weight: 10,
};

const ALIASES: Record<string, string[]> = {
  'Aga Khan University': ['AKU'],
  'COMSATS University Islamabad': ['COMSATS', 'CIIT', 'COMSATS Institute of Information Technology'],
  'National University of Sciences and Technology (NUST)': ['NUST', 'National University of Sciences & Technology'],
  'National University of Computer and Emerging Sciences (FAST-NUCES)': ['FAST', 'NUCES', 'FAST NUCES'],
  'Lahore University of Management Sciences (LUMS)': ['LUMS'],
  'Quaid-i-Azam University': ['QAU', 'Quaid e Azam University'],
  'University of the Punjab': ['Punjab University', 'PU Lahore', 'University of Punjab'],
  'University of Engineering and Technology Lahore': ['UET Lahore'],
  'University of Engineering and Technology Taxila': ['UET Taxila'],
  'University of Engineering and Technology Peshawar': ['UET Peshawar'],
  'Ghulam Ishaq Khan Institute (GIKI)': ['GIKI'],
  'Pakistan Institute of Engineering and Applied Sciences (PIEAS)': ['PIEAS'],
  'National University of Modern Languages (NUML)': ['NUML'],
  'Institute of Business Administration Karachi (IBA)': ['IBA Karachi', 'Institute of Business Administration'],
  'National University of Medical Sciences (NUMS)': ['NUMS'],
  'Institute of Space Technology (IST)': ['IST Islamabad'],
  'Shaheed Zulfikar Ali Bhutto Institute of Science and Technology (SZABIST)': ['SZABIST'],
  'Sukkur IBA University': ['Sukkur IBA'],
  'University of Agriculture Faisalabad': ['UAF'],
  'Harvard University': ['Harvard'],
  'Massachusetts Institute of Technology (MIT)': ['MIT', 'Massachusetts Institute of Technology'],
  'Stanford University': ['Stanford'],
  'University of Oxford': ['Oxford University', 'Oxford'],
  'University of Cambridge': ['Cambridge University', 'Cambridge'],
  'ETH Zurich': ['Swiss Federal Institute of Technology Zurich', 'ETH'],
  'Imperial College London': ['Imperial College'],
  'National University of Singapore': ['NUS'],
  'University of Toronto': ['U of T', 'U Toronto'],
  'Tsinghua University': ['Tsinghua'],
  'University College London': ['UCL'],
  'Yale University': ['Yale'],
};

/** A university's full name followed by the other ways it is written (abbreviations, short names). */
export const universityNames = (name: string): string[] => [name, ...(ALIASES[name] || [])];

export const normalizeUniversityName = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Whole phrase matching avoids treating a university name mentioned in a different context as a match. */
export function matchesUniversity(value: string, selected: string): boolean {
  const valueNorm = ` ${normalizeUniversityName(value)} `;
  const names = [selected, ...(ALIASES[selected] || [])];
  return names.some((name) => {
    const nameNorm = normalizeUniversityName(name);
    return !!nameNorm && valueNorm.includes(` ${nameNorm} `);
  });
}

export function universityTier(value: string, criteria: UniversityCriteria): UniversityTier {
  if (!value.trim()) return 'not_detected';
  if ((criteria.international || []).some((name) => matchesUniversity(value, name))) return 'international';
  if ((criteria.national || []).some((name) => matchesUniversity(value, name))) return 'top_national';
  if ((criteria.universities || []).some((name) => matchesUniversity(value, name))) return 'legacy_selected';
  if (PAKISTANI_UNIVERSITIES.some((name) => matchesUniversity(value, name))) return 'recognized';
  return 'unlisted';
}

export const UNIVERSITY_TIER_SCORE: Record<UniversityTier, number> = {
  international: 100,
  top_national: 80,
  recognized: 60,
  unlisted: 50,
  not_detected: 50,
  legacy_selected: 100,
};

export const UNIVERSITY_TIER_LABEL: Record<UniversityTier, string> = {
  international: 'International',
  top_national: 'Top national',
  recognized: 'Recognized national',
  unlisted: 'Unlisted (neutral)',
  not_detected: 'Not detected (neutral)',
  legacy_selected: 'Previously selected',
};
