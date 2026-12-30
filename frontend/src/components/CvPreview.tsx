import React from 'react';
import { experienceDates, experienceYears, normalizeForm, type ApplicantForm } from '../lib/applicantForm';

// A clean resume made from the candidate's profile, in a white "business consultant" style: a light grey sidebar
// (photo, contact, skills, personal details) beside the main column (name, profile, experience, education).
// Separate from the official NDMA sheet. Laid out with a table and inline styles so the Word export and print match.

interface Props {
  form: ApplicantForm;
  photo?: string | null;
  /** wraps the text of skills, roles, duties and degrees, e.g. to highlight evidence; the plain text when absent */
  mark?: (text: string) => React.ReactNode;
}

const INK = '#1f2933';
const MUTED = '#6b7280';
const LINE = '#d1d5db';
const SIDE = '#f3f4f6';
const ACCENT = '#334155';

const Heading: React.FC<{ children: React.ReactNode; side?: boolean }> = ({ children, side }) => (
  <div style={{ marginTop: side ? 22 : 24, marginBottom: 10 }}>
    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 2.5, textTransform: 'uppercase', color: INK }}>{children}</div>
    <div style={{ borderBottom: `1.5px solid ${side ? LINE : INK}`, marginTop: 6, width: side ? '100%' : 48 }} />
  </div>
);

const SideItem: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div style={{ marginBottom: 9 }}>
    <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', color: MUTED }}>{label}</div>
    <div style={{ fontSize: 12, color: INK, overflowWrap: 'anywhere' }}>{value}</div>
  </div>
);

export const CvPreview: React.FC<Props> = ({ form: rawForm, photo, mark = (t) => t }) => {
  const form = normalizeForm(rawForm);
  const quals = form.qualifications.filter((q) => q.degree.trim());
  const exp = form.experience.filter((e) => e.jobTitle.trim() || e.organization.trim() || e.duties.trim());
  const skills = form.skills.join(',').split(',').map((s) => s.trim()).filter(Boolean);
  const years = experienceYears(form);
  const headline = exp[0]?.jobTitle.trim() || (quals[0] ? `${quals[0].degree}${quals[0].specialization ? ` in ${quals[0].specialization}` : ''}` : '');
  const topDegree = quals[quals.length - 1];
  const summary = [
    exp[0]?.jobTitle.trim() && `${exp[0].jobTitle.trim()}${exp[0].organization.trim() ? ` at ${exp[0].organization.trim()}` : ''}`,
    years >= 1 && `with ${Math.floor(years)}+ years of professional experience`,
    topDegree && `qualified with ${topDegree.degree}${topDegree.specialization ? ` in ${topDegree.specialization}` : ''}${topDegree.board ? ` from ${topDegree.board}` : ''}`,
  ].filter(Boolean).join(', ');
  const personal: [string, string][] = ([
    ['Date of birth', form.dob ? form.dob.split('-').reverse().join('/') : ''],
    ['Domicile', form.domicile], ['Marital status', form.maritalStatus], ['Nationality', 'Pakistani'],
  ] as [string, string][]).filter(([, v]) => v.trim());
  const empty = !quals.length && !exp.length && !skills.length;
  const [first, ...rest] = (form.name.trim() || 'Your Name').split(/\s+/);

  return (
    <div style={{ background: '#fff', color: INK, fontFamily: "'Helvetica Neue', Arial, Helvetica, sans-serif", fontSize: 12.5, lineHeight: 1.55 }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
        <tbody>
          <tr>
            {/* sidebar */}
            <td style={{ width: '33%', background: SIDE, verticalAlign: 'top', padding: '34px 22px 30px' }}>
              <div style={{ width: 132, height: 132, margin: '0 auto', borderRadius: '50%', overflow: 'hidden', background: '#e5e7eb', border: '4px solid #fff', boxShadow: '0 0 0 1px #d1d5db' }}>
                {photo && <img src={photo} alt="" width={132} height={132} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />}
              </div>

              <Heading side>Contact</Heading>
              {form.contact.trim() && <SideItem label="Phone" value={form.contact} />}
              {form.email.trim() && <SideItem label="Email" value={form.email} />}
              {form.permanentAddress.trim() && <SideItem label="Address" value={form.permanentAddress} />}

              {skills.length > 0 && (
                <>
                  <Heading side>Skills</Heading>
                  {skills.map((s, i) => (
                    <div key={i} style={{ fontSize: 12, marginBottom: 5, paddingLeft: 12, position: 'relative' }}>
                      <span style={{ position: 'absolute', left: 0, top: 7, width: 5, height: 5, background: ACCENT, borderRadius: '50%' }} />
                      {mark(s)}
                    </div>
                  ))}
                </>
              )}

              {personal.length > 0 && (
                <>
                  <Heading side>Personal</Heading>
                  {personal.map(([k, v]) => <SideItem key={k} label={k} value={v} />)}
                </>
              )}
            </td>

            {/* main column */}
            <td style={{ verticalAlign: 'top', padding: '40px 34px 30px' }}>
              <div style={{ fontSize: 34, lineHeight: 1.1, color: INK, letterSpacing: 1, textTransform: 'uppercase' }}>
                <span style={{ fontWeight: 300 }}>{first}</span>{rest.length > 0 && <> <span style={{ fontWeight: 800 }}>{rest.join(' ')}</span></>}
              </div>
              {headline && <div style={{ marginTop: 8, fontSize: 12, letterSpacing: 3, textTransform: 'uppercase', color: MUTED }}>{headline}</div>}
              <div style={{ borderBottom: `1px solid ${LINE}`, marginTop: 18 }} />

              {summary && (
                <>
                  <Heading>Profile</Heading>
                  <p style={{ margin: 0, color: '#374151' }}>{summary.charAt(0).toUpperCase() + summary.slice(1)}.</p>
                </>
              )}

              {exp.length > 0 && (
                <>
                  <Heading>Work experience</Heading>
                  {exp.map((e, i) => (
                    <div key={i} style={{ marginBottom: 14, paddingLeft: 14, borderLeft: `2px solid ${LINE}` }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{e.jobTitle ? mark(e.jobTitle) : 'Position'}</div>
                      <div style={{ fontSize: 11.5, color: MUTED }}>{e.organization && mark(e.organization)}{e.organization && experienceDates(e) ? '  |  ' : ''}{experienceDates(e)}</div>
                      {e.duties.trim() && <div style={{ marginTop: 3, color: '#374151' }}>{mark(e.duties)}</div>}
                    </div>
                  ))}
                </>
              )}

              {quals.length > 0 && (
                <>
                  <Heading>Education</Heading>
                  {quals.map((q, i) => (
                    <div key={i} style={{ marginBottom: 12, paddingLeft: 14, borderLeft: `2px solid ${LINE}` }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{mark(`${q.degree}${q.specialization ? ` in ${q.specialization}` : ''}`)}</div>
                      <div style={{ fontSize: 11.5, color: MUTED }}>{q.board.trim() && mark(q.board)}{q.board.trim() && q.year.trim() ? '  |  ' : ''}{q.year.trim()}</div>
                    </div>
                  ))}
                </>
              )}

              {empty && <div style={{ marginTop: 24, color: '#94a3b8', fontSize: 13 }}>Fill in your details to see your CV take shape here.</div>}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
