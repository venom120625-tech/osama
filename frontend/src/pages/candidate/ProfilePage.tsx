import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle, Briefcase, Camera, Check, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck, Download, FileText, FileUp,
  GraduationCap, Loader2, Lock, Plus, Printer, Save, Sparkles, Trash2, UserRound, X,
} from 'lucide-react';
import { CvPreview } from '../../components/CvPreview';
import { NdmaFormSheet } from '../../components/NdmaFormSheet';
import { DOC_LABELS } from '../../lib/ads';
import {
  ageFrom, completeness, emptyExperience, emptyForm, emptyQualification, experienceSummary, experienceYears, fieldErrors, formatCnic, formatDate, formatPhone, formFromParsed, GENDERS, mergeForm, MONTHS, normalizeForm, resizePhoto, skillList, withSkills, type ApplicantForm, type ExperienceEntry, type FieldKey, QUAL_LABELS, qualificationGaps,
} from '../../lib/applicantForm';
import { useAuth } from '../../lib/auth';
import { DOC_ACCEPT, fmtMb, fmtSize, openDataUrl, readAsDataUrl } from '../../lib/engage';
import { fmtKb, prepareDocument, type PreparedFile } from '../../lib/compress';
import { exportWord, printElement } from '../../lib/exportDoc';
import { extractText } from '../../lib/extract';
import { parseText } from '../../lib/parser';
import { ProfileApi, useUploadLimits, type Profile, type ProfileDoc } from '../../lib/profile';
import { pushToast } from '../../lib/store';

const DOMICILES = ['Islamabad Capital Territory', 'Punjab', 'Sindh', 'Khyber Pakhtunkhwa', 'Balochistan', 'Gilgit-Baltistan', 'Azad Jammu & Kashmir'];
const DEGREES = ['Matric / SSC', 'Intermediate / HSSC (FA, FSc, ICS)', 'DAE (Diploma of Associate Engineer)', 'Diploma', 'BA', 'BSc', 'BCom', 'BS', 'BE / BSc Engineering', 'MA', 'MSc', 'MBA', 'MS / MPhil', 'PhD'];
const QUAL_KEYS = ['degree', 'specialization', 'board', 'year'] as const;
const SUPPORTING = ['cnic', 'degree', 'transcript', 'experience', 'domicile', 'other']; // document types kept in the profile
const SINGLE = ['cnic', 'domicile']; // one of each is kept: a new upload replaces it

const STEPS: { key: string; label: string; icon: React.ElementType; fields: FieldKey[] }[] = [
  { key: 'start', label: 'Get started', icon: Sparkles, fields: [] },
  { key: 'personal', label: 'Personal information', icon: UserRound, fields: ['name', 'fatherName', 'gender', 'dob', 'domicile', 'cnic', 'contact', 'email', 'permanentAddress', 'presentAddress', 'religion', 'bloodGroup', 'emergencyContact', 'maritalStatus'] },
  { key: 'background', label: 'Education, experience & skills', icon: GraduationCap, fields: ['qualifications', 'experience'] },
  { key: 'documents', label: 'Documents', icon: Camera, fields: ['photo'] },
  { key: 'review', label: 'Review & save', icon: ClipboardCheck, fields: ['signature'] },
];

const input = 'w-full rounded-xl px-3.5 py-2.5 bg-slate-900/70 border text-sm text-slate-100 placeholder-slate-500 outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:opacity-60';
const inputOk = 'border-slate-700';
const inputBad = 'border-rose-500/70';
const YEARS = (() => { const y = new Date().getFullYear(); return Array.from({ length: 50 }, (_, i) => String(y - i)); })();

const Field: React.FC<{ label: React.ReactNode; error?: string; hint?: React.ReactNode; full?: boolean; required?: boolean; children: React.ReactNode }> = ({ label, error, hint, full, required = true, children }) => (
  <div className={full ? 'sm:col-span-2' : ''}>
    <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-300 mb-1.5">
      <span>{label}{required && <span className="text-rose-400 ml-0.5">*</span>}</span>
      {hint && <span className="font-normal text-slate-500">{hint}</span>}
    </div>
    {children}
    {error && <p className="mt-1 text-[11px] text-rose-300 flex items-center gap-1"><AlertCircle className="w-3 h-3" />{error}</p>}
  </div>
);

const Card: React.FC<{ title: React.ReactNode; subtitle?: string; icon?: React.ElementType; action?: React.ReactNode; children: React.ReactNode }> = ({ title, subtitle, icon: Icon, action, children }) => (
  <section className="rounded-2xl border border-slate-700/80 bg-slate-900/40 p-4 sm:p-5 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1 basis-40">
        <h3 className="font-bold text-slate-100 flex items-center gap-2">{Icon && <Icon className="w-4 h-4 text-brand-300" />}{title}</h3>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </section>
);

/** Drag-and-drop area used for the CV and the photograph. */
const DropZone: React.FC<{ accept: string; onFile: (f: File) => void; busy?: boolean; children: React.ReactNode; className?: string }> = ({ accept, onFile, busy, children, className = '' }) => {
  const ref = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      role="button" tabIndex={0}
      onClick={() => !busy && ref.current?.click()}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && ref.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files?.[0]; if (f && !busy) onFile(f); }}
      className={`cursor-pointer rounded-2xl border-2 border-dashed transition ${over ? 'border-brand-400 bg-brand-500/10' : 'border-slate-600 hover:border-brand-500/60 hover:bg-slate-800/40'} ${className}`}
    >
      <input ref={ref} type="file" accept={accept} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      {children}
    </div>
  );
};

/** The candidate's profile: filled in once, then used for every application (each application keeps a snapshot). */
export const ProfilePage: React.FC = () => {
  const { user } = useAuth();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [form, setForm] = useState<ApplicantForm>(emptyForm);
  const [dirty, setDirty] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [tried, setTried] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<string | null>(null); // what is being saved / uploaded
  const [preview, setPreview] = useState<'form' | 'cv'>('form');
  const [skillInput, setSkillInput] = useState('');
  const [error, setError] = useState('');
  const previewRef = useRef<HTMLDivElement>(null);
  const limits = useUploadLimits();
  const maxDocs = limits?.max_docs ?? null;
  const docMax = limits ? limits.doc_max_bytes ?? limits.max_bytes : null; // one supporting document
  const totalMax = limits?.max_total_bytes ?? null; // all supporting documents together (current policy only)

  const docs = profile?.documents || [];
  const docOf = (t: string) => docs.filter((d) => d.doc_type === t);
  const supportingCount = docs.filter((d) => SUPPORTING.includes(d.doc_type)).length;
  const supportingBytes = docs.filter((d) => SUPPORTING.includes(d.doc_type)).reduce((a, d) => a + d.size, 0);
  /** At the document limit, unless this upload replaces the one kept of its type. */
  const docsFull = (t: string) => maxDocs !== null && supportingCount >= maxDocs && !(SINGLE.includes(t) && docOf(t).length > 0);
  const photoDoc = docOf('photo')[0];
  const cvDoc = docOf('cv')[0];

  const load = useCallback(async () => {
    try {
      const p = await ProfileApi.get();
      setProfile(p);
      setForm(p.exists ? normalizeForm(p.form) : { ...emptyForm(), name: user?.full_name || '', email: user?.email || '' });
      setDirty(false);
      setStep((s) => (s === 0 && p.exists ? 1 : s));
      setError('');
    } catch (e: any) { setError(e.message); }
  }, [user?.full_name, user?.email]);
  useEffect(() => { load(); }, [load]);
  // the stored photo, shown in the previews
  useEffect(() => {
    if (!photoDoc) { setPhoto(null); return; }
    ProfileApi.file(photoDoc.id).then((f) => setPhoto(f.file_data)).catch(() => setPhoto(null));
  }, [photoDoc?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const errors = useMemo(() => fieldErrors(form, photoDoc ? 'stored' : null), [form, photoDoc]);
  const pct = completeness(form, photoDoc ? 'stored' : null);
  const stepErrors = (i: number) => STEPS[i].fields.filter((f) => errors[f]);
  const qualStep = STEPS.findIndex((s) => s.fields.includes('qualifications'));
  const err = (f: FieldKey) => (tried.has(STEPS.findIndex((s) => s.fields.includes(f))) ? errors[f] : undefined);
  const set = (patch: Partial<ApplicantForm>) => {
    setForm((f) => {
      const next = { ...f, ...patch };
      if (next.presentSameAsPermanent) next.presentAddress = next.permanentAddress; // keeps following the permanent address
      return next;
    });
    setDirty(true);
  };
  const skills = skillList(form);

  const save = async (quiet = false) => {
    setBusy('save');
    try {
      const p = await ProfileApi.save(form);
      setProfile(p);
      setDirty(false);
      if (!quiet) pushToast(p.completed ? 'Profile saved — it is complete, you can apply to job posts' : 'Profile saved');
      return p;
    } catch (e: any) { pushToast(e.message, 'err'); return null; } finally { setBusy(null); }
  };

  const go = (i: number) => setStep(Math.max(0, Math.min(STEPS.length - 1, i)));
  const next = async () => {
    if (stepErrors(step).length) {
      setTried((t) => new Set(t).add(step));
      return pushToast('Please complete the highlighted fields', 'warn');
    }
    if (dirty && !(await save(true))) return;
    go(step + 1);
  };
  const finish = async () => {
    setTried(new Set(STEPS.map((_, i) => i)));
    const p = await save(true);
    if (!p) return;
    if (p.completed) pushToast('Your profile is complete — you can now apply to job posts');
    else {
      pushToast(`Still missing: ${p.missing.join(', ')}`, 'warn');
      const first = STEPS.findIndex((s) => s.fields.some((f) => errors[f]));
      if (first >= 0 && first !== step) go(first);
    }
  };

  // ------------------------------------------------------------------ uploads (saved to the profile right away)
  const upload = async (type: string, file: File, label: string, cvText?: string, data?: string, note = '') => {
    setBusy(type);
    try {
      await ProfileApi.upload(type, file.name, data || (await readAsDataUrl(file)), cvText);
      setProfile(await ProfileApi.get());
      pushToast(`${label} saved to your profile${note}`);
      return true;
    } catch (e: any) { pushToast(e.message, 'err'); return false; } finally { setBusy(null); }
  };
  const chooseCv = async (file: File) => {
    if (!/\.(pdf|docx)$/i.test(file.name)) return pushToast('Please choose a PDF or Word (.docx) file', 'warn');
    if (limits && file.size > limits.max_bytes) return pushToast(`The CV file must be under ${fmtMb(limits.max_bytes)}`, 'warn');
    const text = await extractText(file).catch(() => '');
    if (!(await upload('cv', file, 'CV', text))) return;
    if (text) {
      const merged = mergeForm(form, formFromParsed(parseText(text, file.name)));
      const filled = (Object.keys(merged) as (keyof ApplicantForm)[]).filter((k) => JSON.stringify(merged[k]) !== JSON.stringify(form[k])).length;
      if (filled) { setForm(merged); setDirty(true); pushToast(`${filled} section(s) filled in from your CV — please check them`); }
    }
    if (step === 0) go(1);
  };
  const choosePhoto = async (file: File) => {
    try {
      const data = await resizePhoto(file);
      await upload('photo', new File([], 'photograph.jpg'), 'Photograph', undefined, data);
    } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const chooseDoc = async (type: string, file: File) => {
    if (docsFull(type)) return pushToast(`You can upload up to ${maxDocs} documents. Remove one to add another.`, 'warn');
    if (!DOC_ACCEPT.split(',').includes(file.type)) return pushToast('Please upload a PDF, JPG, PNG or WebP file', 'warn');
    const label = DOC_LABELS[type] || 'Document';
    if (!totalMax || !docMax) { // earlier sign-ups: their limits as before
      if (limits && file.size > limits.max_bytes) return pushToast(`Each document must be under ${fmtMb(limits.max_bytes)} — try a compressed scan`, 'warn');
      return upload(type, file, label);
    }
    // current policy: larger files are compressed here first (kept readable), then the combined size is checked
    setBusy(type);
    let prepared: PreparedFile;
    try { prepared = await prepareDocument(file, docMax); } catch (e: any) { setBusy(null); return pushToast(e.message, 'err'); }
    setBusy(null);
    const replacing = SINGLE.includes(type) ? docOf(type).reduce((a, d) => a + d.size, 0) : 0;
    const left = totalMax - supportingBytes + replacing;
    if (prepared.size > left) return pushToast(`Supporting documents can take up to ${fmtKb(totalMax)} in total. You have ${fmtKb(Math.max(0, left))} left and this file is ${fmtKb(prepared.size)}: remove a document first.`, 'warn');
    return upload(type, new File([], prepared.fileName), label, undefined, prepared.dataUrl,
      prepared.compressed ? ` (compressed from ${fmtKb(prepared.originalSize)} to ${fmtKb(prepared.size)})` : '');
  };
  const removeDoc = async (d: ProfileDoc) => {
    if (!confirm(`Remove ${d.file_name} from your profile? Applications you already submitted keep their copy.`)) return;
    try { await ProfileApi.remove(d.id); setProfile(await ProfileApi.get()); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const removePhoto = async () => {
    if (!photoDoc) return;
    if (!confirm('Remove your photograph? A photograph is required: you will not be able to apply until you upload a new one. Applications you already submitted keep their copy.')) return;
    setBusy('photo');
    try { await ProfileApi.remove(photoDoc.id); setProfile(await ProfileApi.get()); pushToast('Photograph removed. Please upload a new one.', 'warn'); }
    catch (e: any) { pushToast(e.message, 'err'); } finally { setBusy(null); }
  };
  const viewDoc = async (d: ProfileDoc) => {
    try { const f = await ProfileApi.file(d.id); openDataUrl(f.file_data, f.file_name); } catch (e: any) { pushToast(e.message, 'err'); }
  };

  // ------------------------------------------------------------------ skills & experience
  const addSkills = (raw: string) => {
    const add = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (add.length) { setForm((f) => withSkills(f, [...skillList(f), ...add])); setDirty(true); }
    setSkillInput('');
  };
  const removeSkill = (s: string) => { setForm((f) => withSkills(f, skillList(f).filter((x) => x !== s))); setDirty(true); };
  const setExp = (i: number, patch: Partial<ExperienceEntry>) => set({ experience: form.experience.map((e, j) => (j === i ? { ...e, ...patch } : e)) });

  if (error) return <div className="glass-card rounded-xl p-4 text-rose-300 text-sm">{error}</div>;
  if (!profile) return <div className="glass-card rounded-2xl p-10 text-center text-slate-400"><Loader2 className="w-6 h-6 mx-auto animate-spin" /></div>;

  const docRow = (t: string) => {
    const list = docOf(t);
    return (
      <div key={t} className={`rounded-xl border px-3 py-2.5 ${list.length ? 'border-emerald-500/40 bg-emerald-500/10' : 'border-slate-700'}`}>
        <div className="flex flex-wrap items-center gap-3">
          <div className="min-w-0 flex-1 text-sm font-semibold">{DOC_LABELS[t]}{docMax && <span className="ml-2 text-[11px] font-normal text-slate-400">max {fmtKb(docMax)}{totalMax ? ' · PDF or image' : ''}</span>}</div>
          <label className={`text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer hover:border-brand-500 ${busy === t || docsFull(t) ? 'opacity-50 pointer-events-none' : ''}`}>
            {busy === t ? (totalMax ? 'Preparing…' : 'Uploading…') : list.length && SINGLE.includes(t) ? 'Replace' : list.length ? 'Add another' : 'Upload'}
            <input type="file" accept={DOC_ACCEPT} className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) chooseDoc(t, f); e.target.value = ''; }} />
          </label>
        </div>
        {list.map((d) => (
          <div key={d.id} className="mt-1.5 flex items-center gap-2 text-[11px]">
            <button onClick={() => viewDoc(d)} className="py-1.5 text-emerald-300 hover:underline truncate min-w-0">{d.file_name}</button>
            <span className="text-slate-500">{fmtSize(d.size)}</span>
            <button onClick={() => removeDoc(d)} title="Remove" className="ml-auto p-2 -m-1.5 text-slate-500 hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        ))}
      </div>
    );
  };

  const cvCard = cvDoc ? (
    <div className="flex items-center gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3">
      <FileText className="w-5 h-5 text-emerald-300 shrink-0" />
      <div className="min-w-0 flex-1">
        <button onClick={() => viewDoc(cvDoc)} className="py-1 text-sm font-semibold text-emerald-200 truncate hover:underline block max-w-full text-left">{cvDoc.file_name}</button>
        <div className="text-[11px] text-emerald-300/80">{profile.has_cv_text ? 'Saved · used to match you to job posts' : 'Saved · no readable text (scanned file)'}</div>
      </div>
      <DropZone accept=".pdf,.docx" onFile={chooseCv} busy={!!busy} className="px-3 py-1.5 text-xs border !border-solid">{busy === 'cv' ? 'Uploading…' : 'Replace'}</DropZone>
      <button onClick={() => removeDoc(cvDoc)} title="Remove" className="p-2 -m-1 text-xs text-slate-300 hover:text-rose-300"><Trash2 className="w-3.5 h-3.5" /></button>
    </div>
  ) : (
    <DropZone accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onFile={chooseCv} busy={!!busy} className="px-6 py-8 text-center">
      {busy === 'cv' ? <Loader2 className="w-8 h-8 mx-auto text-brand-300 animate-spin" /> : <FileUp className="w-8 h-8 mx-auto text-brand-300" />}
      <div className="mt-2 font-semibold text-sm">{busy === 'cv' ? 'Reading your CV…' : 'Drop your CV here, or click to choose'}</div>
      <div className="text-xs text-slate-400 mt-1">PDF or Word (.docx){limits && `, up to ${fmtMb(limits.max_bytes)}`}</div>
    </DropZone>
  );

  const stepBody = [
    // 0 — get started
    <div key="start" className="space-y-5">
      <Card title="Fill your profile from your CV" subtitle="Upload your CV and we fill in your details automatically — you just check them. The CV is kept in your profile and attached to every application." icon={Sparkles}>
        {cvCard}
        <div className="text-center"><button onClick={() => go(1)} className="text-sm text-brand-300 hover:underline">I don’t have a CV file — fill the profile myself →</button></div>
      </Card>
    </div>,

    // 1 — personal
    <Card key="personal" title="Personal information" subtitle="Use your exact details as they appear on your CNIC and official documents. False or misleading information may lead to rejection." icon={UserRound}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Full name" error={err('name')}><input value={form.name} onChange={(e) => set({ name: e.target.value })} className={`${input} ${err('name') ? inputBad : inputOk}`} autoComplete="name" /></Field>
        <Field label="Father's name" error={err('fatherName')}><input value={form.fatherName} onChange={(e) => set({ fatherName: e.target.value })} className={`${input} ${err('fatherName') ? inputBad : inputOk}`} /></Field>
        <Field label="Gender" error={err('gender')}>
          <select value={form.gender} onChange={(e) => set({ gender: e.target.value as ApplicantForm['gender'] })} className={`${input} ${err('gender') ? inputBad : inputOk}`}>
            <option value="">Select…</option>{GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </Field>
        <Field label="Date of birth" error={err('dob')} hint={ageFrom(form.dob) && `Age ${ageFrom(form.dob)}`}>
          <input type="date" value={form.dob} onChange={(e) => set({ dob: e.target.value })} max={new Date().toISOString().slice(0, 10)} className={`${input} ${err('dob') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Domicile" error={err('domicile')}>
          <input list="profile-domiciles" value={form.domicile} onChange={(e) => set({ domicile: e.target.value })} placeholder="Province / district" className={`${input} ${err('domicile') ? inputBad : inputOk}`} />
          <datalist id="profile-domiciles">{DOMICILES.map((d) => <option key={d} value={d} />)}</datalist>
        </Field>
        <Field label="CNIC" error={err('cnic')} hint={/^\d{5}-\d{7}-\d$/.test(form.cnic) && <span className="text-emerald-400">✓ valid format</span>}>
          <input value={form.cnic} onChange={(e) => set({ cnic: formatCnic(e.target.value) })} placeholder="12345-1234567-1" inputMode="numeric" className={`${input} ${err('cnic') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Contact number" error={err('contact')}>
          <input value={form.contact} onChange={(e) => set({ contact: formatPhone(e.target.value) })} placeholder="0300-1234567" type="tel" autoComplete="tel" className={`${input} ${err('contact') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Email address" error={err('email')}>
          <input value={form.email} onChange={(e) => set({ email: e.target.value.trim() })} type="email" autoComplete="email" className={`${input} ${err('email') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Permanent address" error={err('permanentAddress')} full>
          <textarea rows={2} value={form.permanentAddress} onChange={(e) => set({ permanentAddress: e.target.value })} placeholder="House, street, city" autoComplete="street-address" className={`${input} ${err('permanentAddress') ? inputBad : inputOk} resize-none`} />
        </Field>
        <Field full error={err('presentAddress')}
          label="Present address"
          hint={(
            <button type="button" onClick={() => set({ presentSameAsPermanent: !form.presentSameAsPermanent, ...(form.presentSameAsPermanent ? {} : { presentAddress: form.permanentAddress }) })}
              aria-pressed={form.presentSameAsPermanent}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${form.presentSameAsPermanent ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200' : 'border-slate-600 text-slate-300 hover:border-brand-500'}`}>
              <span className={`w-3.5 h-3.5 rounded border grid place-items-center ${form.presentSameAsPermanent ? 'bg-emerald-500 border-emerald-500' : 'border-slate-500'}`}>{form.presentSameAsPermanent && <Check className="w-3 h-3 text-white" />}</span>
              Same as above
            </button>
          )}>
          <div className="relative">
            <textarea rows={2} value={form.presentAddress} disabled={form.presentSameAsPermanent} onChange={(e) => set({ presentAddress: e.target.value })} placeholder="Where you live now" className={`${input} ${err('presentAddress') ? inputBad : inputOk} resize-none ${form.presentSameAsPermanent ? 'pr-9' : ''}`} />
            {form.presentSameAsPermanent && <Lock className="w-4 h-4 text-slate-500 absolute right-3 top-3" />}
          </div>
        </Field>
        <Field label="Religion" error={err('religion')}>
          <input value={form.religion} onChange={(e) => set({ religion: e.target.value })} placeholder="Islam / Christianity / Hinduism" className={`${input} ${err('religion') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Blood group" required={false} hint="optional" error={err('bloodGroup')}>
          <input value={form.bloodGroup} onChange={(e) => set({ bloodGroup: e.target.value.toUpperCase() })} placeholder="A+, B-, O+, AB-" className={`${input} ${err('bloodGroup') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Emergency contact number" error={err('emergencyContact')}>
          <input value={form.emergencyContact} onChange={(e) => set({ emergencyContact: formatPhone(e.target.value) })} placeholder="0312-3456789" type="tel" className={`${input} ${err('emergencyContact') ? inputBad : inputOk}`} />
        </Field>
        <Field label="Marital status" error={err('maritalStatus')}>
          <select value={form.maritalStatus} onChange={(e) => set({ maritalStatus: e.target.value as ApplicantForm['maritalStatus'] })} className={`${input} ${err('maritalStatus') ? inputBad : inputOk}`}>
            <option value="">Select…</option><option value="Single">Single</option><option value="Married">Married</option>
          </select>
        </Field>
      </div>
    </Card>,

    // 2 — education, experience & skills
    <div key="background" className="space-y-5">
      <Card title="Academic qualifications" subtitle="Start with your highest degree. All four fields, including the passing year, are required for each qualification." icon={GraduationCap}
        action={form.qualifications.length < 8 && <button onClick={() => set({ qualifications: [...form.qualifications, emptyQualification()] })} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Add</button>}>
        <datalist id="profile-degrees">{DEGREES.map((d) => <option key={d} value={d} />)}</datalist>
        <div className="space-y-2.5">
          {/* column labels on wider screens; on phones each field has its own label */}
          <div className="hidden sm:grid sm:grid-cols-[1.3fr_1.2fr_1.3fr_0.7fr_2rem] gap-2 text-xs font-semibold text-slate-300 -mb-1">
            {QUAL_KEYS.map((k) => <span key={k}>{QUAL_LABELS[k]} <span className="text-rose-400">*</span></span>)}
          </div>
          {form.qualifications.map((q, i) => {
            const gaps = tried.has(qualStep) ? qualificationGaps(q) : [];
            return (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-[1.3fr_1.2fr_1.3fr_0.7fr_auto] gap-2 items-end sm:items-center">
              {QUAL_KEYS.map((k) => (
                <label key={k} className="block min-w-0">
                  <span className="sm:hidden block text-[11px] font-semibold text-slate-300 mb-1">{QUAL_LABELS[k]} <span className="text-rose-400">*</span></span>
                  <input list={k === 'degree' ? 'profile-degrees' : undefined} value={q[k]} inputMode={k === 'year' ? 'numeric' : undefined} required aria-required="true" aria-invalid={gaps.includes(k)}
                    onChange={(e) => set({ qualifications: form.qualifications.map((x, j) => (j === i ? { ...x, [k]: k === 'year' ? e.target.value.replace(/\D/g, '').slice(0, 4) : e.target.value } : x)) })}
                    placeholder={{ degree: 'e.g. BS, MS / MPhil', specialization: 'e.g. Computer Science', board: 'e.g. NUST, FBISE', year: 'e.g. 2020' }[k]}
                    className={`${input} ${gaps.includes(k) ? inputBad : inputOk}`} />
                </label>
              ))}
              <button disabled={form.qualifications.length <= 1} onClick={() => set({ qualifications: form.qualifications.filter((_, j) => j !== i) })} title="Remove" className="col-span-2 sm:col-span-1 justify-self-end p-2 text-slate-500 hover:text-rose-400 disabled:opacity-30"><Trash2 className="w-4 h-4" /></button>
            </div>
            );
          })}
        </div>
        {err('qualifications') && <p className="text-[11px] text-rose-300 flex items-center gap-1"><AlertCircle className="w-3 h-3" />{err('qualifications')}</p>}
      </Card>

      <Card title="Work experience" subtitle={`Most recent first. Leave empty if you are a fresh graduate.${experienceYears(form) ? ` Total: ${experienceYears(form)} years.` : ''}`} icon={Briefcase}
        action={form.experience.length < 15 && <button onClick={() => set({ experience: [...form.experience, emptyExperience()] })} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 flex items-center gap-1"><Plus className="w-3.5 h-3.5" />Add</button>}>
        <div className="space-y-3">
          {form.experience.map((entry, i) => (
            <div key={i} className="rounded-xl border border-slate-700 bg-slate-900/40 p-3 space-y-3">
              <div className="flex items-center gap-2">
                <span className="w-6 h-6 shrink-0 rounded-full bg-slate-800 text-[11px] font-bold text-slate-400 grid place-items-center">{i + 1}</span>
                <div className="flex-1 grid gap-3 md:grid-cols-2">
                  <input value={entry.jobTitle} onChange={(e) => setExp(i, { jobTitle: e.target.value })} placeholder="Job title" className={`${input} ${inputOk}`} />
                  <input value={entry.organization} onChange={(e) => setExp(i, { organization: e.target.value })} placeholder="Organization" className={`${input} ${inputOk}`} />
                </div>
                <button onClick={() => set({ experience: form.experience.length > 1 ? form.experience.filter((_, j) => j !== i) : [emptyExperience()] })} title="Remove" className="p-2 text-slate-500 hover:text-rose-400"><X className="w-4 h-4" /></button>
              </div>
              <textarea rows={2} value={entry.duties} onChange={(e) => setExp(i, { duties: e.target.value })} placeholder="Job duties / responsibilities" className={`${input} ${inputOk} resize-none`} />
              <div className="grid sm:grid-cols-[1fr_1fr_auto] gap-3 items-end">
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">From</div>
                  <div className="grid grid-cols-2 gap-2">
                    <select value={entry.fromMonth} onChange={(e) => setExp(i, { fromMonth: e.target.value })} className={`${input} ${inputOk}`}><option value="">Month</option>{MONTHS.map((m, k) => <option key={m} value={String(k + 1).padStart(2, '0')}>{m}</option>)}</select>
                    <select value={entry.fromYear} onChange={(e) => setExp(i, { fromYear: e.target.value })} className={`${input} ${inputOk}`}><option value="">Year</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</select>
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400 mb-1">To</div>
                  <div className="grid grid-cols-2 gap-2">
                    <select disabled={entry.current} value={entry.current ? '' : entry.toMonth} onChange={(e) => setExp(i, { toMonth: e.target.value })} className={`${input} ${inputOk}`}><option value="">{entry.current ? 'Present' : 'Month'}</option>{MONTHS.map((m, k) => <option key={m} value={String(k + 1).padStart(2, '0')}>{m}</option>)}</select>
                    <select disabled={entry.current} value={entry.current ? '' : entry.toYear} onChange={(e) => setExp(i, { toYear: e.target.value })} className={`${input} ${inputOk}`}><option value="">{entry.current ? '—' : 'Year'}</option>{YEARS.map((y) => <option key={y}>{y}</option>)}</select>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 pb-2.5 cursor-pointer whitespace-nowrap">
                  <input type="checkbox" checked={entry.current} onChange={(e) => setExp(i, { current: e.target.checked, ...(e.target.checked ? { toMonth: '', toYear: '' } : {}) })} className="h-5 w-5 accent-emerald-500" />Currently working here
                </label>
              </div>
            </div>
          ))}
        </div>
        {err('experience') && <p className="text-[11px] text-rose-300 flex items-center gap-1"><AlertCircle className="w-3 h-3" />{err('experience')}</p>}
      </Card>

      <Card title="Skills" subtitle="Press Enter or comma after each skill. Only add skills you really have — they are checked at interview." icon={Sparkles}>
        <div className="flex flex-wrap gap-2 rounded-xl border border-slate-700 bg-slate-900/70 p-2.5 focus-within:border-brand-500">
          {skills.map((s) => (
            <span key={s} className="text-xs pl-2.5 pr-1.5 py-1 rounded-full bg-brand-500/15 border border-brand-500/30 text-brand-100 flex items-center gap-1">
              {s}<button onClick={() => removeSkill(s)} className="text-brand-300 hover:text-white"><X className="w-3 h-3" /></button>
            </span>
          ))}
          <input value={skillInput} onChange={(e) => { const v = e.target.value; v.endsWith(',') ? addSkills(v) : setSkillInput(v); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSkills(skillInput); } else if (e.key === 'Backspace' && !skillInput && skills.length) removeSkill(skills[skills.length - 1]); }}
            onBlur={() => skillInput && addSkills(skillInput)}
            placeholder={skills.length ? 'Add another…' : 'e.g. GIS, AutoCAD, MS Office'} className="flex-1 min-w-[140px] bg-transparent outline-none text-sm px-1 py-1" />
        </div>
      </Card>
    </div>,

    // 3 — documents
    <div key="documents" className="space-y-5">
      <Card title={<>Passport-size photograph <span className="text-rose-400">*</span></>} subtitle="Required: you cannot apply without it. Recent photo, plain background, face clearly visible. It is cropped to passport size automatically." icon={Camera}>
        <div className="flex flex-col sm:flex-row gap-5 items-center">
          <div className="shrink-0 flex flex-col items-center gap-1.5">
            <div className={`w-[120px] h-[160px] rounded-xl overflow-hidden border-2 ${errors.photo ? 'border-rose-500/70' : 'border-slate-600'} bg-slate-800 grid place-items-center`}>
              {photo ? <img src={photo} alt="Your photograph" className="w-full h-full object-cover" /> : <UserRound className="w-12 h-12 text-slate-600" />}
            </div>
            {photoDoc && (
              <button type="button" disabled={!!busy} onClick={removePhoto} className="text-xs px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 flex items-center gap-1 disabled:opacity-50">
                <Trash2 className="w-3.5 h-3.5" />Remove photo
              </button>
            )}
          </div>
          <div className="flex-1 w-full space-y-2">
            <DropZone accept="image/jpeg,image/png,image/webp" onFile={choosePhoto} busy={!!busy} className="px-5 py-6 text-center">
              {busy === 'photo' ? <Loader2 className="w-6 h-6 mx-auto text-brand-300 animate-spin" /> : <Camera className="w-6 h-6 mx-auto text-brand-300" />}
              <div className="mt-1.5 text-sm font-semibold">{photoDoc ? 'Replace photograph' : 'Drop a photo here, or click to choose'}</div>
              <div className="text-xs text-slate-400">JPG, PNG or WebP</div>
            </DropZone>
            {/* shown straight away (not only after Next): the photograph is required */}
            {errors.photo && <p className="text-xs text-rose-300 flex items-center gap-1"><AlertCircle className="w-3.5 h-3.5" />{errors.photo}</p>}
          </div>
        </div>
      </Card>
      <Card title="Supporting documents (optional)" subtitle={`You can continue without them. Upload a document only if a job post you apply for asks for it — it is then attached to your application automatically. PDF or image${docMax ? `, up to ${fmtKb(docMax)} each` : ''}${totalMax ? ` and ${fmtKb(totalMax)} in total` : ''}${maxDocs !== null ? `, at most ${maxDocs} documents` : ''}.${totalMax ? ' Larger files are compressed automatically while keeping them readable.' : ''}`} icon={ClipboardCheck}>
        {maxDocs !== null && (
          <div className={`text-xs mb-2 ${supportingCount >= maxDocs ? 'text-amber-300' : 'text-slate-400'}`}>
            {supportingCount} of {maxDocs} documents uploaded{totalMax ? ` · ${fmtKb(supportingBytes)} of ${fmtKb(totalMax)} used` : ''}{supportingCount >= maxDocs && ` — remove ${supportingCount - maxDocs + 1} to add another`}
          </div>
        )}
        <div className="space-y-2">{SUPPORTING.map((t) => docRow(t))}</div>
      </Card>
    </div>,

    // 4 — review & save
    <div key="review" className="space-y-5">
      {profile.missing.length > 0 && !dirty && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <div className="font-semibold text-amber-200 flex items-center gap-2"><AlertCircle className="w-4 h-4" />Still missing</div>
          <div className="text-amber-100/90 mt-1">{profile.missing.join(' · ')}</div>
        </div>
      )}
      {([
        { i: 1, title: 'Personal information', rows: [['Name', form.name], ["Father's name", form.fatherName], ['Gender', form.gender], ['Date of birth', form.dob && `${formatDate(form.dob)} (age ${ageFrom(form.dob)})`], ['Domicile', form.domicile], ['CNIC', form.cnic], ['Contact', form.contact], ['Email', form.email], ['Permanent address', form.permanentAddress], ['Present address', form.presentSameAsPermanent ? `${form.presentAddress} (same as permanent)` : form.presentAddress], ['Religion', form.religion], ['Blood group', form.bloodGroup], ['Emergency contact', form.emergencyContact], ['Marital status', form.maritalStatus]] },
        { i: 2, title: 'Education, experience & skills', rows: [
          ['Qualifications', form.qualifications.filter((q) => q.degree.trim()).map((q) => `${q.degree}${q.specialization ? ' in ' + q.specialization : ''}${q.board ? ' / ' + q.board : ''}${q.year ? ' (' + q.year + ')' : ''}`).join('; ')],
          ['Experience', form.experience.map((e) => experienceSummary(e)).filter(Boolean).join('; ')], ['Skills', skills.join(', ')]] },
        { i: 3, title: 'Documents', rows: [['Photograph', photoDoc ? 'Added ✓' : ''], ['CV file', cvDoc?.file_name || 'Not attached'], ['Supporting documents', docs.filter((d) => SUPPORTING.includes(d.doc_type)).map((d) => d.label).join(', ')]] },
      ] as const).map((sec) => (
        <Card key={sec.title} title={sec.title} action={<button onClick={() => go(sec.i)} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">Edit</button>}>
          <dl className="grid grid-cols-[minmax(0,1fr)] sm:grid-cols-[170px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-sm">
            {sec.rows.map(([k, v]) => (
              <React.Fragment key={k}><dt className="text-slate-400">{k}</dt><dd className={`[overflow-wrap:anywhere] mb-1 sm:mb-0 ${v ? 'text-slate-100' : 'text-slate-600 italic'}`}>{v || 'Not provided'}</dd></React.Fragment>
            ))}
          </dl>
        </Card>
      ))}
      <Card title="Signature" subtitle="Your typed name is used as the signature on the NDMA application form." icon={ClipboardCheck}>
        <Field label="Signature — type your full name" error={err('signature')} hint={form.name && form.signature !== form.name && <button onClick={() => set({ signature: form.name })} className="text-brand-300 hover:underline">Use “{form.name}”</button>}>
          <input value={form.signature} onChange={(e) => set({ signature: e.target.value })} className={`${input} ${err('signature') ? inputBad : inputOk}`} />
        </Field>
        {form.signature && <div className="text-2xl text-slate-200 border-b border-dashed border-slate-600 pb-1 w-fit pr-8" style={{ fontFamily: '"Brush Script MT", "Segoe Script", cursive' }}>{form.signature}</div>}
      </Card>
      <Card title="Preview" icon={FileText}
        action={(
          <div className="flex gap-1.5">
            <div className="flex rounded-lg bg-slate-900 p-0.5 text-xs">
              {(['form', 'cv'] as const).map((t) => <button key={t} onClick={() => setPreview(t)} className={`px-3 py-1.5 rounded-md font-semibold ${preview === t ? 'bg-brand-600 text-white' : 'text-slate-400'}`}>{t === 'cv' ? 'CV' : 'NDMA form'}</button>)}
            </div>
            <button onClick={() => printElement(previewRef.current)} title="Print / save as PDF" className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300"><Printer className="w-3.5 h-3.5" /></button>
            <button onClick={() => exportWord(previewRef.current?.innerHTML || '', `${preview === 'cv' ? 'CV' : 'NDMA_Application'}_${form.name || 'profile'}`)} title="Download as Word" className="p-2 rounded-lg bg-slate-800 border border-slate-700 text-slate-300"><Download className="w-3.5 h-3.5" /></button>
          </div>
        )}>
        <p className="sm:hidden text-[11px] text-slate-400">Swipe sideways to see the whole page.</p>
        <div ref={previewRef} className="print-area rounded-xl shadow-2xl max-h-[70vh] overflow-auto">
          {/* paper width kept on phones: the preview scrolls sideways instead of squeezing the form */}
          <div className="min-w-[680px]">{preview === 'cv' ? <CvPreview form={form} photo={photo} /> : <NdmaFormSheet post="(the post you apply for)" form={form} photo={photo} />}</div>
        </div>
      </Card>
    </div>,
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">My Profile</h1>
          <p className="text-sm text-slate-400">Fill this in once. Every application uses it — you can keep it up to date, and each submitted application keeps a copy as it was.</p>
        </div>
        <div className="flex items-center gap-3">
          {profile.completed && !dirty
            ? <span className="text-xs px-3 py-1.5 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />Profile completed</span>
            : <span className="text-xs text-slate-400">{pct}% complete</span>}
          <button onClick={() => save()} disabled={!dirty || !!busy} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700 disabled:opacity-40 flex items-center gap-1.5"><Save className="w-4 h-4" />{busy === 'save' ? 'Saving…' : 'Save'}</button>
        </div>
      </div>

      {profile.completed && !dirty && (
        <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          <span className="flex-1 text-emerald-100">Your profile is complete. You can apply to any open job post.</span>
          <Link to="/portal" className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold">Browse job posts</Link>
        </div>
      )}

      <nav className="glass-card rounded-2xl px-3 py-2 flex items-center gap-1 overflow-x-auto">
        {STEPS.map((s, i) => {
          const done = i < step && !stepErrors(i).length;
          const bad = tried.has(i) && stepErrors(i).length > 0;
          const Icon = s.icon;
          return (
            <React.Fragment key={s.key}>
              <button onClick={() => go(i)} className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${i === step ? 'bg-brand-600/25 text-brand-100' : 'text-slate-400 hover:text-slate-200'}`}>
                <span className={`w-6 h-6 rounded-full grid place-items-center border ${bad ? 'border-rose-500 text-rose-300' : done ? 'bg-emerald-500 border-emerald-500 text-white' : i === step ? 'border-brand-400 text-brand-200' : 'border-slate-600'}`}>
                  {done ? <Check className="w-3.5 h-3.5" /> : bad ? '!' : <Icon className="w-3.5 h-3.5" />}
                </span>
                <span className="hidden md:inline">{s.label}</span>
              </button>
              {i < STEPS.length - 1 && <span className="w-4 lg:w-8 h-px bg-slate-700 shrink-0" />}
            </React.Fragment>
          );
        })}
      </nav>

      <div className="max-w-3xl">{stepBody[step]}</div>

      <footer className="max-w-3xl flex items-center gap-3">
        <button onClick={() => go(step - 1)} disabled={step === 0} className="px-4 py-2.5 rounded-xl text-sm bg-slate-800 border border-slate-700 disabled:opacity-30 flex items-center gap-1"><ChevronLeft className="w-4 h-4" />Back</button>
        <span className="flex-1 text-center text-[11px] text-slate-500">Step {step + 1} of {STEPS.length}{dirty ? ' · unsaved changes' : ''}</span>
        {step < STEPS.length - 1 ? (
          <button onClick={next} disabled={!!busy} className="btn-primary px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-1 disabled:opacity-50">{dirty ? 'Save & next' : 'Next'}<ChevronRight className="w-4 h-4" /></button>
        ) : (
          <button onClick={finish} disabled={!!busy} className="px-6 py-2.5 rounded-xl text-sm font-semibold bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50 flex items-center gap-2">
            {busy === 'save' ? <><Loader2 className="w-4 h-4 animate-spin" />Saving…</> : <><CheckCircle2 className="w-4 h-4" />Save profile</>}
          </button>
        )}
      </footer>
    </div>
  );
};
