// The candidate profile (the official NDMA application form, filled in once): data model, CV prefill, validation,
// eligibility helpers and photo handling. The server applies the same rules (backend/services/profile_form.py).
import type { ParsedCV } from './types';

export interface Qualification { degree: string; specialization: string; board: string; year: string }

export interface ExperienceEntry {
  jobTitle: string;
  organization: string;
  duties: string;
  fromMonth: string; // '01'..'12'
  fromYear: string;
  toMonth: string;
  toYear: string;
  current: boolean; // still working here (no end date)
}

export type MaritalStatus = '' | 'Single' | 'Married';
export type Gender = '' | 'Male' | 'Female' | 'Other';
export const GENDERS: Exclude<Gender, ''>[] = ['Male', 'Female', 'Other'];

export interface ApplicantForm {
  name: string;
  fatherName: string;
  gender: Gender;
  dob: string; // ISO yyyy-mm-dd
  domicile: string;
  cnic: string;
  contact: string;
  email: string;
  permanentAddress: string;
  presentAddress: string;
  presentSameAsPermanent: boolean; // "Same as above": present address follows the permanent address and is locked
  maritalStatus: MaritalStatus;
  religion: string;
  bloodGroup: string;
  emergencyContact: string;
  qualifications: Qualification[];
  experience: ExperienceEntry[];
  skills: string[]; // 2 lines
  signature: string;
}

export const emptyQualification = (): Qualification => ({ degree: '', specialization: '', board: '', year: '' });
export const emptyExperience = (): ExperienceEntry => ({ jobTitle: '', organization: '', duties: '', fromMonth: '', fromYear: '', toMonth: '', toYear: '', current: false });

export const emptyForm = (): ApplicantForm => ({
  name: '', fatherName: '', gender: '', dob: '', domicile: '', cnic: '', contact: '', email: '', permanentAddress: '', presentAddress: '',
  presentSameAsPermanent: false, maritalStatus: '', religion: '', bloodGroup: '', emergencyContact: '',
  qualifications: [emptyQualification(), emptyQualification()], experience: [emptyExperience()], skills: ['', ''], signature: '',
});

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Any stored form (older ones used `address`, `presentOrg` and free-text dates) in the current shape. */
export function normalizeForm(raw: any): ApplicantForm {
  const base = emptyForm();
  if (!raw || typeof raw !== 'object') return base;
  const str = (v: unknown) => (typeof v === 'string' ? v : '');
  const f: ApplicantForm = { ...base };
  (['name', 'fatherName', 'dob', 'domicile', 'cnic', 'contact', 'email', 'religion', 'bloodGroup', 'emergencyContact', 'signature'] as const)
    .forEach((k) => { f[k] = str(raw[k]); });
  f.permanentAddress = str(raw.permanentAddress) || str(raw.address);
  f.presentSameAsPermanent = !!raw.presentSameAsPermanent;
  f.presentAddress = f.presentSameAsPermanent ? f.permanentAddress : str(raw.presentAddress);
  f.maritalStatus = raw.maritalStatus === 'Single' || raw.maritalStatus === 'Married' ? raw.maritalStatus : '';
  f.gender = GENDERS.includes(raw.gender) ? raw.gender : '';
  if (Array.isArray(raw.qualifications) && raw.qualifications.length) {
    f.qualifications = raw.qualifications.filter((q: any) => q && typeof q === 'object').map((q: any) => ({ ...emptyQualification(), degree: str(q.degree), specialization: str(q.specialization), board: str(q.board), year: str(q.year) }));
  }
  if (Array.isArray(raw.experience)) {
    const list = raw.experience.map((e: any): ExperienceEntry => (typeof e === 'string' ? { ...emptyExperience(), duties: e } : {
      ...emptyExperience(), jobTitle: str(e?.jobTitle), organization: str(e?.organization), duties: str(e?.duties),
      fromMonth: str(e?.fromMonth), fromYear: str(e?.fromYear), toMonth: str(e?.toMonth), toYear: str(e?.toYear), current: !!e?.current,
    })).filter((e: ExperienceEntry) => e.jobTitle || e.organization || e.duties || e.fromYear);
    f.experience = list.length ? list : [emptyExperience()];
  }
  if (Array.isArray(raw.skills)) f.skills = [str(raw.skills[0]), str(raw.skills[1])];
  return f;
}

/** dd/mm/yyyy (parser output) -> yyyy-mm-dd (date input value) */
const toIso = (d: string) => {
  const m = d.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
};

export const formatDate = (iso: string) => {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

export function ageFrom(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const now = new Date();
  let age = now.getFullYear() - +m[1];
  if (now.getMonth() + 1 < +m[2] || (now.getMonth() + 1 === +m[2] && now.getDate() < +m[3])) age--;
  return age >= 0 && age < 100 ? String(age) : '';
}

export function formatCnic(v: string): string {
  const d = v.replace(/\D/g, '').slice(0, 13);
  return [d.slice(0, 5), d.slice(5, 12), d.slice(12)].filter(Boolean).join('-');
}

const yearsText = (n: number) => `${n} year${n === 1 ? '' : 's'}`;

/** Build a form from what the CV parser found (used to prefill, and for CVs uploaded by HR). */
export function formFromParsed(p: ParsedCV): ApplicantForm {
  const f = emptyForm();
  f.name = p.name && p.name !== 'Unknown Candidate' ? p.name : '';
  f.fatherName = p.fatherName;
  f.dob = toIso(p.dob);
  f.domicile = p.domicile;
  f.cnic = p.cnic;
  f.contact = p.phone;
  f.email = p.email;
  f.permanentAddress = p.address;
  if (p.education.level) {
    f.qualifications[0] = { degree: p.education.label, specialization: p.education.field, board: p.education.institution, year: p.education.year ? String(p.education.year) : '' };
  }
  const month = (idx: number) => String((idx % 12) + 1).padStart(2, '0'); // parser months are year*12 + (0-11)
  const jobs = p.jobs.slice(0, 6).map((j): ExperienceEntry => ({
    jobTitle: j.title || '', organization: j.company || '', duties: '',
    fromMonth: j.start ? month(j.start) : '', fromYear: j.start ? String(Math.floor(j.start / 12)) : '',
    toMonth: j.current || !j.end ? '' : month(j.end), toYear: j.current || !j.end ? '' : String(Math.floor(j.end / 12)), current: !!j.current,
  }));
  if (jobs.length) f.experience = jobs;
  f.skills[0] = p.skills.slice(0, 5).join(', ');
  f.skills[1] = p.skills.slice(5, 10).join(', ');
  return f;
}

/** "Jan 2020 – Present" */
export function experienceDates(e: ExperienceEntry): string {
  const one = (m: string, y: string) => (y ? `${MONTHS[+m - 1] ? MONTHS[+m - 1] + ' ' : ''}${y}` : '');
  const start = one(e.fromMonth, e.fromYear);
  const end = e.current ? 'Present' : one(e.toMonth, e.toYear);
  return start || end ? `${start} – ${end}` : '';
}

/** Render a single experience row as readable text. */
export function experienceSummary(exp: ExperienceEntry): string {
  return [exp.jobTitle, exp.organization, exp.duties, experienceDates(exp)].filter(Boolean).join(' | ');
}

const span = (e: ExperienceEntry): [number, number] | null => {
  if (!/^\d{4}$/.test(e.fromYear)) return null;
  const mo = (m: string, fallback: number) => (+m >= 1 && +m <= 12 ? +m - 1 : fallback);
  const start = +e.fromYear * 12 + mo(e.fromMonth, 0);
  const now = new Date();
  const end = e.current ? now.getFullYear() * 12 + now.getMonth() : /^\d{4}$/.test(e.toYear) ? +e.toYear * 12 + mo(e.toMonth, 11) : NaN;
  return Number.isNaN(end) || end < start ? null : [start, end];
};

/** Total experience in years (overlapping jobs counted once). */
export function experienceYears(f: ApplicantForm): number {
  const spans = f.experience.map(span).filter(Boolean).sort((a, b) => a![0] - b![0]) as [number, number][];
  let total = 0;
  let cur: [number, number] | null = null;
  for (const [s, e] of spans) {
    if (cur && s <= cur[1] + 1) cur = [cur[0], Math.max(cur[1], e)];
    else { if (cur) total += cur[1] - cur[0] + 1; cur = [s, e]; }
  }
  if (cur) total += cur[1] - cur[0] + 1;
  return Math.round((total / 12) * 10) / 10;
}

/** Render the filled-in template as plain resume-style text (stored as the searchable "CV text" for scoring). */
export function resumeTextFromForm(f: ApplicantForm): string {
  const lines: string[] = [f.name || 'Applicant'];
  const contact = [f.email, f.contact, f.permanentAddress].filter((v) => v.trim());
  if (contact.length) lines.push(contact.join(' | '));
  if (f.fatherName) lines.push(`Father's Name: ${f.fatherName}`);
  if (f.gender) lines.push(`Gender: ${f.gender}`);
  if (f.domicile) lines.push(`Domicile: ${f.domicile}`);
  if (f.cnic) lines.push(`CNIC: ${f.cnic}`);
  if (f.dob) lines.push(`Date of Birth: ${formatDate(f.dob)}`);
  if (f.religion) lines.push(`Religion: ${f.religion}`);
  if (f.bloodGroup) lines.push(`Blood Group: ${f.bloodGroup}`);
  if (f.emergencyContact) lines.push(`Emergency Contact: ${f.emergencyContact}`);
  if (f.maritalStatus) lines.push(`Marital Status: ${f.maritalStatus}`);
  if (f.presentAddress) lines.push(`Present Address: ${f.presentAddress}`);

  const quals = f.qualifications.filter((q) => q.degree.trim());
  if (quals.length) {
    lines.push('', 'EDUCATION');
    quals.forEach((q) => lines.push(`${q.degree}${q.specialization ? ' in ' + q.specialization : ''}${q.board ? ', ' + q.board : ''}${q.year ? ' (' + q.year + ')' : ''}`));
  }

  const expEntries = f.experience.filter((e) => e.jobTitle.trim() || e.organization.trim());
  if (expEntries.length) {
    lines.push('', 'EXPERIENCE');
    expEntries.forEach((e) => lines.push(experienceSummary(e)));
  }

  const skills = f.skills.filter((s) => s.trim());
  if (skills.length) lines.push('', 'SKILLS', skills.join(', '));

  return lines.join('\n').trim();
}

/** Pakistani mobile/landline formatting while typing: 03001234567 -> 0300-1234567, +923001234567 -> +92 300 1234567. */
export function formatPhone(v: string): string {
  const plus = v.trim().startsWith('+');
  const d = v.replace(/\D/g, '').slice(0, plus ? 13 : 11);
  if (plus && d.startsWith('92')) return ['+92', d.slice(2, 5), d.slice(5)].filter((x) => x && x !== '+').join(' ').trim();
  if (d.startsWith('03') && d.length > 4) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return plus ? `+${d}` : d;
}

export type FieldKey = keyof Omit<ApplicantForm, 'qualifications' | 'experience' | 'skills' | 'presentSameAsPermanent'> | 'qualifications' | 'experience' | 'photo';

/** Problems keyed by field, so each input can show its own message. */
export function fieldErrors(f: ApplicantForm, photo: string | null): Partial<Record<FieldKey, string>> {
  const e: Partial<Record<FieldKey, string>> = {};
  if (!f.name.trim()) e.name = 'Enter your full name';
  if (!f.fatherName.trim()) e.fatherName = "Enter your father's name";
  if (!f.gender) e.gender = 'Select your gender';
  if (!f.dob) e.dob = 'Select your date of birth';
  else if (!ageFrom(f.dob) || +ageFrom(f.dob) < 15) e.dob = 'This date of birth does not look right';
  if (!f.domicile.trim()) e.domicile = 'Enter your domicile';
  if (!/^\d{5}-\d{7}-\d$/.test(f.cnic)) e.cnic = 'CNIC must have 13 digits (12345-1234567-1)';
  const phone = f.contact.replace(/\D/g, '');
  if (phone.length < 10 || phone.length > 13) e.contact = 'Enter a valid phone number, e.g. 0300-1234567';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim())) e.email = 'Enter a valid email address';
  if (!f.permanentAddress.trim()) e.permanentAddress = 'Enter your permanent address';
  if (!f.presentAddress.trim()) e.presentAddress = 'Enter your present address, or tick “Same as above”';
  if (!f.religion.trim()) e.religion = 'Enter your religion';
  if (!f.maritalStatus) e.maritalStatus = 'Select your marital status';
  const emergency = f.emergencyContact.replace(/\D/g, '');
  if (!f.emergencyContact.trim()) e.emergencyContact = 'Enter an emergency contact number';
  else if (emergency.length < 10 || emergency.length > 13) e.emergencyContact = 'Enter a valid emergency contact number';
  const badQual = f.qualifications.findIndex((q) => qualificationGaps(q).length > 0);
  if (!f.qualifications.some((q) => q.degree.trim())) e.qualifications = 'Add at least one qualification';
  else if (badQual >= 0) e.qualifications = `Qualification ${badQual + 1}: ${qualificationProblem(f.qualifications[badQual])}`;
  const badExp = f.experience.findIndex((x) => (x.jobTitle.trim() || x.organization.trim() || x.duties.trim() || x.fromYear || x.toYear) && (!x.jobTitle.trim() || !x.organization.trim() || !span(x)));
  if (badExp >= 0) e.experience = `Experience ${badExp + 1}: add the job title, organization and a valid start and end date (or tick “Currently working here”)`;
  if (!f.signature.trim()) e.signature = 'Type your full name as your signature';
  if (!photo) e.photo = 'A passport-size photograph is required. Please upload one to continue.';
  return e;
}

/** Fill only the empty parts of `base` from `extra` (used when a CV is uploaded after typing has started). */
export function mergeForm(base: ApplicantForm, extra: ApplicantForm): ApplicantForm {
  const out = { ...base };
  (['name', 'fatherName', 'dob', 'domicile', 'cnic', 'contact', 'email', 'permanentAddress'] as const).forEach((k) => {
    if (!out[k].trim() && extra[k]) out[k] = extra[k];
  });
  if (out.presentSameAsPermanent) out.presentAddress = out.permanentAddress;
  if (!base.qualifications.some((q) => q.degree.trim()) && extra.qualifications.some((q) => q.degree.trim())) out.qualifications = extra.qualifications;
  if (!base.experience.some((x) => x.jobTitle.trim() || x.organization.trim())) out.experience = extra.experience;
  if (!base.skills.some((x) => x.trim())) out.skills = extra.skills;
  return out;
}

/** Share of the required parts that are filled in (0-100). */
export function completeness(f: ApplicantForm, photo: string | null): number {
  const total = 18;
  return Math.round(((total - Object.keys(fieldErrors(f, photo)).length) / total) * 100);
}

/** The applicant's skills as a list (stored on two lines of the official form). */
export const skillList = (f: ApplicantForm) => f.skills.join(',').split(',').map((s) => s.trim()).filter(Boolean);
export function withSkills(f: ApplicantForm, list: string[]): ApplicantForm {
  const uniq = [...new Map(list.map((s) => [s.toLowerCase(), s.trim()])).values()].filter(Boolean);
  const half = Math.ceil(uniq.length / 2);
  return { ...f, skills: [uniq.slice(0, half).join(', '), uniq.slice(half).join(', ')] };
}

/** Returns a list of problems (empty = OK). */
export function validateForm(f: ApplicantForm, photo: string | null): string[] {
  const errs: string[] = [];
  if (!f.name.trim()) errs.push('Name');
  if (!f.fatherName.trim()) errs.push("Father's name");
  if (!f.gender) errs.push('Gender');
  if (!f.dob) errs.push('Date of birth');
  else if (!ageFrom(f.dob)) errs.push('Date of birth (invalid)');
  if (!f.domicile.trim()) errs.push('Domicile');
  if (!/^\d{5}-\d{7}-\d$/.test(f.cnic)) errs.push('CNIC (format 12345-1234567-1)');
  if (f.contact.replace(/\D/g, '').length < 10) errs.push('Contact number');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email)) errs.push('Email address');
  if (!f.permanentAddress.trim()) errs.push('Permanent address');
  if (!f.presentAddress.trim()) errs.push('Present address');
  if (!f.maritalStatus) errs.push('Marital status');
  if (!f.religion.trim()) errs.push('Religion');
  if (!f.emergencyContact.trim() || f.emergencyContact.replace(/\D/g, '').length < 10) errs.push('Emergency contact number');
  if (!f.qualifications.some((q) => q.degree.trim())) errs.push('At least one academic qualification');
  f.qualifications.forEach((q, i) => { if (qualificationGaps(q).length) errs.push(`Academic qualification ${i + 1}: ${qualificationProblem(q)}`); });
  if (!f.signature.trim()) errs.push('Signature (type your full name)');
  if (!photo) errs.push('Passport-size photograph');
  return errs;
}

/** Crop to 3:4 portrait, shrink to 300x400 and re-encode as JPEG (about 20-50 KB). */
export async function resizePhoto(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Please choose a JPG, PNG or WebP photograph');
  if (file.size > 8 * 1024 * 1024) throw new Error('Photograph is larger than 8 MB');
  const url = URL.createObjectURL(file);
  try {
    const img: HTMLImageElement = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not read this image')); i.src = url; });
    const W = 300, H = 400;
    const scale = Math.max(W / img.width, H / img.height);
    const w = img.width * scale, h = img.height * scale;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, (W - w) / 2, (H - h) / 2, w, h);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The applicant's own form wins over what the parser guessed from the CV text (name, contact details, CNIC, ...). */
export function withFormDetails(parsed: ParsedCV, form: ApplicantForm | undefined, fallback: { name?: string; email?: string } = {}): ParsedCV {
  parsed.name = form?.name?.trim() || fallback.name || parsed.name;
  parsed.email = form?.email?.trim() || parsed.email || fallback.email || '';
  if (form) {
    parsed.fatherName = form.fatherName || parsed.fatherName;
    parsed.cnic = form.cnic || parsed.cnic;
    parsed.domicile = form.domicile || parsed.domicile;
    parsed.address = form.permanentAddress || parsed.address;
    parsed.phone = form.contact || parsed.phone;
    const institution = form.qualifications.find((q) => q.board.trim())?.board.trim();
    if (institution) parsed.education.institution = institution;
  }
  return parsed;
}

export const QUAL_LABELS: Record<keyof Qualification, string> = { degree: 'Degree / certificate', specialization: 'Specialization', board: 'Board / university', year: 'Passing year' };

/** Fields still needed in a qualification row: all four are required once any is filled (an empty row is ignored). */
export function qualificationGaps(q: Qualification): (keyof Qualification)[] {
  const keys = Object.keys(QUAL_LABELS) as (keyof Qualification)[];
  if (keys.every((k) => !q[k].trim())) return [];
  const now = new Date().getFullYear();
  const yearOk = /^\d{4}$/.test(q.year.trim()) && +q.year >= 1950 && +q.year <= now + 1;
  return keys.filter((k) => (k === 'year' ? !yearOk : !q[k].trim()));
}

/** "add the passing year" / "add the specialization and board / university" / "passing year must be between ...". */
export function qualificationProblem(q: Qualification): string {
  const gaps = qualificationGaps(q);
  const now = new Date().getFullYear();
  if (gaps.length === 1 && gaps[0] === 'year' && q.year.trim()) return `the passing year must be between 1950 and ${now + 1}`;
  const names = gaps.map((k) => QUAL_LABELS[k].toLowerCase());
  return `add the ${names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0]}`;
}
