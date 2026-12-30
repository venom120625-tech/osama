import React, { useEffect, useMemo, useState } from 'react';
import { http } from '../lib/http';
import { matchesUniversity, normalizeUniversityName, PAKISTANI_UNIVERSITIES } from '../lib/universities';
const UNIVERSITY_OPTIONS = [...PAKISTANI_UNIVERSITIES, 'Other / type a university'];
type RecordRow = { id: number; full_name: string; email: string; form_data?: string | null };
type Qualification = { degree?: string; specialization?: string; board?: string; year?: string };
type EducationRecord = RecordRow & { qualifications: Qualification[] };

export const EducationCheckModal: React.FC<{ postId: string; title: string; onClose: () => void }> = ({ postId, title, onClose }) => {
  const [records, setRecords] = useState<EducationRecord[] | null>(null);
  const [university, setUniversity] = useState(PAKISTANI_UNIVERSITIES[0]);
  const [customUniversity, setCustomUniversity] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    http<RecordRow[]>(`/api/portal/posts/${postId}/education-records`).then((rows) => {
      setRecords(rows.map((r) => {
        let qualifications: Qualification[] = [];
        try {
          const parsed = JSON.parse(r.form_data || '{}');
          qualifications = Array.isArray(parsed.qualifications) ? parsed.qualifications : [];
        } catch { /* older or malformed application form */ }
        return { ...r, qualifications };
      }));
    }).catch((e: Error) => setError(e.message));
  }, [postId]);
  const selectedUniversity = university === 'Other / type a university' ? customUniversity : university;
  const searched = useMemo(() => {
    if (!records || !normalizeUniversityName(selectedUniversity)) return [];
    return records.filter((r) => r.qualifications.some((q) => matchesUniversity(q.board || '', selectedUniversity)));
  }, [records, selectedUniversity]);
  const visible = searched.filter((r) => `${r.full_name} ${r.email}`.toLowerCase().includes(query.toLowerCase()));

  return <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 overflow-y-auto" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
    <div className="glass-panel rounded-2xl w-full max-w-3xl my-6 p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-bold text-lg">Check university</h2><p className="text-xs text-slate-400">{title}</p></div>
        <button onClick={onClose} className="w-8 h-8 rounded-full border border-slate-700 text-slate-300 hover:text-white">✕</button>
      </div>
      <div className="grid sm:grid-cols-[1fr_1fr] gap-3">
        <label className="text-xs text-slate-300">Pakistani university
          <select value={university} onChange={(e) => setUniversity(e.target.value)} className="mt-1 block w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white">{UNIVERSITY_OPTIONS.map((u) => <option key={u}>{u}</option>)}</select>
        </label>
        {university === 'Other / type a university' && <label className="text-xs text-slate-300">University name<input value={customUniversity} onChange={(e) => setCustomUniversity(e.target.value)} className="mt-1 block w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white" placeholder="Type the institution name" /></label>}
        <label className="text-xs text-slate-300">Filter matching applicants<input value={query} onChange={(e) => setQuery(e.target.value)} className="mt-1 block w-full rounded-lg bg-slate-900 border border-slate-700 px-3 py-2 text-sm text-white" placeholder="Name or email" /></label>
      </div>
      <p className="text-[11px] text-slate-400">Matches only the university / board entered in the applicant’s qualification form; mentions elsewhere in the CV are ignored. This is a name match, not official credential verification. Check recognition with <a className="text-brand-300 underline" href="https://www.hec.gov.pk/Site/HEIs/default.aspx" target="_blank" rel="noreferrer">HEC’s recognized institutions list</a>.</p>
      {error ? <p className="text-sm text-rose-300">{error}</p> : !records ? <p className="text-sm text-slate-400">Loading education records…</p> : <>
        <div className="flex gap-2 text-xs"><span className="px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-300 font-semibold">{visible.length} match{visible.length === 1 ? '' : 'es'}</span><span className="px-3 py-1 rounded-full bg-slate-700/60 text-slate-300">{records.length - searched.length} without a matching university field</span></div>
        <div className="max-h-[45vh] overflow-y-auto rounded-xl border border-slate-800">
          {visible.length ? <table className="w-full text-xs"><thead className="text-slate-400 text-left sticky top-0 bg-slate-900"><tr><th className="px-3 py-2">Applicant</th><th className="px-3 py-2">University in submitted qualifications</th></tr></thead><tbody>{visible.map((r) => <tr key={r.id} className="border-t border-slate-800"><td className="px-3 py-2"><div className="font-semibold">{r.full_name}</div><div className="text-slate-500">{r.email}</div></td><td className="px-3 py-2 text-slate-300">{[...new Set(r.qualifications.map((q) => q.board?.trim()).filter((board): board is string => !!board && matchesUniversity(board, selectedUniversity)))].join('; ')}</td></tr>)}</tbody></table> : <div className="p-6 text-center text-sm text-slate-400">No matching university fields found.</div>}
        </div>
      </>}
      <div className="flex justify-end"><button onClick={onClose} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700">Close</button></div>
    </div>
  </div>;
};
