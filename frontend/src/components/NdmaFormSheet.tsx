import React from 'react';
import { ageFrom, emptyQualification, experienceSummary, formatCnic, formatDate, GENDERS, normalizeForm, type ApplicantForm } from '../lib/applicantForm';

// A faithful copy of the official NDMA application form. Tables and inline styles only, so it prints
// cleanly and exports to Word. `editable` turns the dotted lines into inputs for the applicant.

const BORDER = '1px solid #000';
const cell: React.CSSProperties = { border: BORDER, padding: '6px 8px', fontSize: 12, verticalAlign: 'top' };
const inputStyle: React.CSSProperties = { border: 'none', borderBottom: '1px dotted #000', background: 'transparent', outline: 'none', font: 'inherit', width: '100%', padding: '1px 2px', color: '#000', boxSizing: 'border-box' };
const dotted: React.CSSProperties = { display: 'block', minHeight: 16, borderBottom: '1px dotted #000', padding: '1px 2px', wordBreak: 'break-word' };
const label: React.CSSProperties = { fontWeight: 700, whiteSpace: 'nowrap' };

/** label + value on one line, built from a table so Word keeps the layout. */
const Row: React.FC<{ l: string; children: React.ReactNode }> = ({ l, children }) => (
  <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody><tr>
    <td style={{ ...label, border: 'none', padding: '0 6px 0 0', verticalAlign: 'bottom', width: 1 }}>{l}</td>
    <td style={{ border: 'none', padding: 0, verticalAlign: 'bottom' }}>{children}</td>
  </tr></tbody></table>
);

interface Props {
  post: string;
  form: ApplicantForm;
  photo?: string | null;
  editable?: boolean;
  onChange?: (f: ApplicantForm) => void;
  onPhotoFile?: (file: File) => void;
}

export const NdmaFormSheet: React.FC<Props> = ({ post, form: rawForm, photo, editable, onChange, onPhotoFile }) => {
  const form = normalizeForm(rawForm);
  const set = (patch: Partial<ApplicantForm>) => {
    const next = { ...form, ...patch };
    if (next.presentSameAsPermanent) next.presentAddress = next.permanentAddress;
    onChange?.(next);
  };
  const text = (v: string) => <span style={dotted}>{v || ' '}</span>;

  /** One dotted field: an input for the applicant, plain text otherwise. */
  const field = (v: string, on: (s: string) => void, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    editable ? <input value={v} onChange={(e) => on(e.target.value)} style={inputStyle} {...extra} /> : text(v);

  const setQual = (i: number, k: 'degree' | 'specialization' | 'board' | 'year', v: string) =>
    set({ qualifications: form.qualifications.map((q, j) => (j === i ? { ...q, [k]: v } : q)) });
  const setLine = (i: number, v: string) => set({ skills: form.skills.map((x, j) => (j === i ? v : x)) });

  const photoBox = (
    <div style={{ width: 104, height: 124, border: '2px solid #000', textAlign: 'center', boxSizing: 'border-box', overflow: 'hidden', position: 'relative', background: '#fff' }}>
      {photo ? (
        <img src={photo} alt="Applicant" width={100} height={120} style={{ display: 'block', width: 100, height: 120, objectFit: 'cover' }} />
      ) : (
        <div style={{ fontSize: 10, fontVariant: 'small-caps', letterSpacing: 0.4, padding: '38px 8px 0', lineHeight: 1.5 }}>Paste<br />Passport Size<br />Photograph</div>
      )}
    </div>
  );

  return (
    <div style={{ background: '#fff', color: '#000', fontFamily: 'Arial, Helvetica, sans-serif', fontSize: 12, lineHeight: 1.4, padding: '26px 30px' }}>
      {/* header + photo */}
      <table style={{ width: '100%', borderCollapse: 'collapse' }}><tbody><tr>
        <td style={{ width: 120 }} />
        <td style={{ textAlign: 'center', verticalAlign: 'top', fontWeight: 700, fontSize: 12 }}>
          <div>Government of Pakistan</div>
          <div>Prime Minister&apos;s Office</div>
          <div>National Disaster Management Authority</div>
          <div>*****</div>
          <div style={{ marginTop: 22, textDecoration: 'underline' }}>APPLICATION FORM</div>
        </td>
        <td style={{ width: 120, textAlign: 'right', verticalAlign: 'top' }}>
          {editable ? (
            <label title="Click to upload your photograph" style={{ cursor: 'pointer', display: 'inline-block' }}>
              {photoBox}
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onPhotoFile?.(f); e.target.value = ''; }} />
              <div className="no-print" style={{ fontSize: 10, color: '#2563eb', marginTop: 3 }}>{photo ? 'Click to change' : 'Click to upload'}</div>
            </label>
          ) : photoBox}
        </td>
      </tr></tbody></table>

      <p style={{ margin: '14px 0 12px 66px', fontWeight: 700 }}>APPLIED FOR THE POST OF <span style={{ display: 'inline-block', minWidth: 340, borderBottom: '1px dotted #000', fontWeight: 400, paddingLeft: 4 }}>{post || ' '}</span></p>

      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <tbody>
          <tr><td colSpan={2} style={{ ...cell, borderBottom: 'none' }}><span style={{ ...label, textDecoration: 'underline' }}>Personal Information:</span></td></tr>
          <tr>
            <td style={{ ...cell, width: '50%' }}><Row l="Name:">{field(form.name, (v) => set({ name: v }), { autoComplete: 'name' })}</Row></td>
            <td style={cell}><Row l="Father&apos;s Name:">{field(form.fatherName, (v) => set({ fatherName: v }))}</Row></td>
          </tr>
          <tr>
            <td style={cell}><Row l="Date of Birth:">{editable ? <input type="date" value={form.dob} onChange={(e) => set({ dob: e.target.value })} style={inputStyle} max={new Date().toISOString().slice(0, 10)} /> : text(formatDate(form.dob))}</Row></td>
            <td style={cell}><Row l="Age:">{text(ageFrom(form.dob))}</Row></td>
          </tr>
          <tr>
            <td colSpan={2} style={cell}><Row l="Gender:">{editable ? (
              <select value={form.gender} onChange={(e) => set({ gender: e.target.value as ApplicantForm['gender'] })} style={inputStyle}>
                <option value="">—</option>{GENDERS.map((g) => <option key={g} value={g}>{g}</option>)}
              </select>
            ) : text(form.gender)}</Row></td>
          </tr>
          <tr>
            <td style={cell}><Row l="Domicile:">{field(form.domicile, (v) => set({ domicile: v }))}</Row></td>
            <td style={cell}><Row l="CNIC No:">{field(form.cnic, (v) => set({ cnic: formatCnic(v) }), { placeholder: '12345-1234567-1', inputMode: 'numeric' })}</Row></td>
          </tr>
          <tr>
            <td style={cell}><Row l="Contact No:">{field(form.contact, (v) => set({ contact: v }), { type: 'tel' })}</Row></td>
            <td style={cell}><Row l="E-mail address:">{field(form.email, (v) => set({ email: v }), { type: 'email' })}</Row></td>
          </tr>
          <tr>
            <td style={cell}><Row l="Religion:">{field(form.religion, (v) => set({ religion: v }))}</Row></td>
            <td style={cell}><Row l="Blood Group:">{field(form.bloodGroup, (v) => set({ bloodGroup: v.toUpperCase() }))}</Row></td>
          </tr>
          <tr>
            <td style={cell}><Row l="Emergency Contact No:">{field(form.emergencyContact, (v) => set({ emergencyContact: v }), { type: 'tel' })}</Row></td>
            <td style={cell}><Row l="Marital Status:">{editable ? (
              <select value={form.maritalStatus} onChange={(e) => set({ maritalStatus: e.target.value as ApplicantForm['maritalStatus'] })} style={inputStyle}>
                <option value="">—</option><option value="Single">Single</option><option value="Married">Married</option>
              </select>
            ) : text(form.maritalStatus)}</Row></td>
          </tr>
          <tr>
            <td colSpan={2} style={cell}><Row l="Permanent Address:">{field(form.permanentAddress, (v) => set({ permanentAddress: v }))}</Row></td>
          </tr>
          <tr>
            <td colSpan={2} style={cell}><Row l="Present Address:">{form.presentSameAsPermanent ? text(form.presentAddress) : field(form.presentAddress, (v) => set({ presentAddress: v }))}</Row></td>
          </tr>

          <tr><td colSpan={2} style={{ ...cell, padding: 0 }}>
            <div style={{ padding: '6px 8px 2px', ...label, textDecoration: 'underline' }}>Academic Qualification:</div>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Degree / Certificate', 'Specialization', 'Board / University', 'Passing Year'].map((h, i) => <th key={h} style={{ border: BORDER, borderLeft: i === 0 ? 'none' : BORDER, padding: '4px 8px', textAlign: 'left', fontSize: 12, width: i === 3 ? '18%' : undefined }}>{h}</th>)}</tr></thead>
              <tbody>
                {form.qualifications.map((q, i) => (
                  <tr key={i}>
                    {(['degree', 'specialization', 'board', 'year'] as const).map((k, ci) => (
                      <td key={k} style={{ border: BORDER, borderLeft: ci === 0 ? 'none' : BORDER, borderBottom: i === form.qualifications.length - 1 ? 'none' : BORDER, padding: '8px 8px', height: 30 }}>
                        {editable ? <input value={q[k]} onChange={(e) => setQual(i, k, e.target.value)} style={{ ...inputStyle, borderBottom: 'none', background: '#f8fafc' }} inputMode={k === 'year' ? 'numeric' : undefined} /> : q[k]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {editable && form.qualifications.length < 6 && (
              <div className="no-print" style={{ padding: '4px 8px' }}><button type="button" onClick={() => set({ qualifications: [...form.qualifications, emptyQualification()] })} style={{ fontSize: 11, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer' }}>+ Add another qualification</button></div>
            )}
          </td></tr>

          <tr><td colSpan={2} style={cell}>
            <div style={{ ...label, textDecoration: 'underline' }}>Details of Relevant Experience:-</div>
            {form.experience.map((entry, i) => (
              <div key={i} style={{ marginTop: 10 }}><Row l={`${i + 1}.`}>{text(experienceSummary(entry))}</Row></div>
            ))}
          </td></tr>

          <tr><td colSpan={2} style={cell}>
            <div style={{ ...label, textDecoration: 'underline' }}>Communications / Technical Skills</div>
            {[0, 1].map((i) => (
              <div key={i} style={{ marginTop: 10 }}><Row l={`${i + 1}.`}>{field(form.skills[i] || '', (v) => setLine(i, v))}</Row></div>
            ))}
          </td></tr>

          <tr><td colSpan={2} style={cell}>
            <div style={{ height: 46 }} />
            <div style={{ textAlign: 'right' }}>
              <span style={label}>Signature of Applicant</span>
              <span style={{ display: 'inline-block', width: 210, borderBottom: '1px solid #000', textAlign: 'center', verticalAlign: 'bottom', fontStyle: 'italic', fontFamily: '"Brush Script MT", cursive, serif', fontSize: 15 }}>
                {editable ? <input value={form.signature} onChange={(e) => set({ signature: e.target.value })} placeholder="Type your full name" style={{ ...inputStyle, borderBottom: 'none', textAlign: 'center', fontStyle: 'italic' }} /> : (form.signature || ' ')}
              </span>
            </div>
          </td></tr>
        </tbody>
      </table>
    </div>
  );
};
