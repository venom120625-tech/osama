import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck2, CalendarClock, FileUp, Trash2 } from 'lucide-react';
import { DOC_ACCEPT, DOC_TYPES, Engage, fmtDateTime, fmtMb, fmtSize, openDataUrl, parseWhen, readAsDataUrl, type DocMeta, type Slot } from '../lib/engage';
import { fmtKb, prepareDocument } from '../lib/compress';
import { useUploadLimits } from '../lib/profile';
import { pushToast } from '../lib/store';

const box = 'rounded-xl border border-slate-700 bg-slate-900/40 p-4 space-y-3';
const H: React.FC<{ icon: React.ElementType; children: React.ReactNode }> = ({ icon: Icon, children }) => (
  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2"><Icon className="w-4 h-4 text-brand-300" />{children}</h4>
);

/** Candidate books, reschedules or cancels an interview slot (only offered once HR invites them to interview). */
export const InterviewBooking: React.FC<{ appId: number; onChanged: () => void }> = ({ appId, onChanged }) => {
  const [data, setData] = useState<{ can_book: boolean; booked: Slot | null; available: Slot[] } | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setData(await Engage.mySlots(appId)); } catch (e: any) { pushToast(e.message, 'err'); }
  }, [appId]);
  useEffect(() => { load(); }, [load]);

  const byDay = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of data?.available || []) {
      const k = parseWhen(s.starts_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      m.set(k, [...(m.get(k) || []), s]);
    }
    return [...m.entries()];
  }, [data]);

  const book = async (s: Slot) => {
    if (!confirm(`Book your interview for ${fmtDateTime(s.starts_at)}?`)) return;
    setBusy(true);
    try {
      await Engage.book(appId, s.id);
      pushToast('Interview booked — a confirmation has been sent to you');
      setChanging(false);
      await load();
      onChanged();
    } catch (e: any) {
      pushToast(e.message, 'err');
      await load(); // someone else may have taken it
    }
    setBusy(false);
  };
  const cancel = async () => {
    if (!confirm('Cancel your interview booking? The time will be released to other candidates.')) return;
    try { await Engage.cancelBooking(appId); pushToast('Booking cancelled'); await load(); onChanged(); } catch (e: any) { pushToast(e.message, 'err'); }
  };

  if (!data || (!data.can_book && !data.booked)) return null;
  const upcoming = data.booked && parseWhen(data.booked.starts_at).getTime() > Date.now();
  return (
    <div className={box}>
      <H icon={CalendarClock}>Interview</H>
      {data.booked && (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 p-3 flex items-center gap-3 flex-wrap">
          <CalendarCheck2 className="w-5 h-5 text-sky-300" />
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-sky-100">{fmtDateTime(data.booked.starts_at)} · {data.booked.duration_min} min</div>
            {data.booked.location && <div className="text-xs text-sky-200/80">{data.booked.location}</div>}
          </div>
          {upcoming && data.can_book && (
            <div className="flex gap-2">
              <button onClick={() => setChanging((v) => !v)} className="text-xs px-3 py-2 rounded-lg bg-slate-800 border border-slate-700">{changing ? 'Keep this time' : 'Reschedule'}</button>
              <button onClick={cancel} className="text-xs px-3 py-2 rounded-lg text-rose-300 hover:bg-rose-500/10">Cancel</button>
            </div>
          )}
        </div>
      )}
      {data.can_book && (!data.booked || changing) && (
        data.available.length ? (
          <div className="space-y-2">
            <p className="text-xs text-slate-400">{data.booked ? 'Choose a new time:' : 'You are invited to interview. Choose a time that suits you:'}</p>
            {byDay.map(([day, list]) => (
              <div key={day}>
                <div className="text-[11px] font-semibold text-slate-400 mb-1">{day}</div>
                <div className="flex flex-wrap gap-2">
                  {list.map((s) => (
                    <button key={s.id} disabled={busy} onClick={() => book(s)} title={s.location} className="text-xs px-3 py-2 rounded-lg border border-brand-500/40 bg-brand-500/10 text-brand-200 hover:bg-brand-500/25 disabled:opacity-50">
                      {parseWhen(s.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        ) : <p className="text-xs text-slate-400">No interview times are available yet. You will be notified — please check back soon.</p>
      )}
    </div>
  );
};

// saved automatically with the application; they can be viewed but not removed
const SYSTEM_DOCS = ['ndma_form', 'cv', 'photo'];
const STATUS_CLS = { pending: 'text-amber-300', verified: 'text-emerald-300', rejected: 'text-rose-300' };
const STATUS_TXT = { pending: 'Awaiting review', verified: 'Verified', rejected: 'Rejected — please re-upload' };

/** Candidate uploads supporting documents; HR marks each one verified or rejected. */
export const DocumentUploads: React.FC<{ appId: number; closed: boolean }> = ({ appId, closed }) => {
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [type, setType] = useState('cnic');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { setDocs(await Engage.myDocs(appId)); } catch (e: any) { pushToast(e.message, 'err'); }
  }, [appId]);
  useEffect(() => { load(); }, [load]);

  const limits = useUploadLimits();
  const maxDocs = limits?.max_docs ?? null;
  const docMax = limits ? limits.doc_max_bytes ?? limits.max_bytes : null;
  const totalMax = limits?.max_total_bytes ?? null; // current policy only
  const counted = (docs || []).filter((d) => !SYSTEM_DOCS.includes(d.doc_type));
  const usedBytes = counted.reduce((a, d) => a + d.size, 0);
  // at the limit, only a corrected copy of a rejected document can be uploaded (it replaces that one)
  const full = maxDocs !== null && counted.length >= maxDocs && !counted.some((d) => d.doc_type === type && d.status === 'rejected');

  const upload = async (file: File) => {
    if (full) return pushToast(`You can upload up to ${maxDocs} documents per application. Remove one to add another.`, 'warn');
    if (!DOC_ACCEPT.split(',').includes(file.type)) return pushToast('Please upload a PDF, JPG, PNG or WebP file', 'warn');
    if (!totalMax && limits && file.size > limits.max_bytes) return pushToast(`Files must be under ${fmtMb(limits.max_bytes)} — try a compressed scan`, 'warn');
    setBusy(true);
    try {
      // current policy: larger files are compressed here first (kept readable), then the combined size is checked
      const prepared = totalMax && docMax ? await prepareDocument(file, docMax) : null;
      const replacing = counted.filter((d) => d.doc_type === type && d.status === 'rejected').slice(0, 1).reduce((a, d) => a + d.size, 0);
      if (prepared && totalMax && prepared.size > totalMax - usedBytes + replacing) {
        throw new Error(`Supporting documents can take up to ${fmtKb(totalMax)} in total. You have ${fmtKb(Math.max(0, totalMax - usedBytes + replacing))} left and this file is ${fmtKb(prepared.size)}: remove a document first.`);
      }
      await Engage.uploadDoc(appId, { doc_type: type, file_name: prepared?.fileName || file.name, data: prepared?.dataUrl || await readAsDataUrl(file) });
      pushToast(`${DOC_TYPES[type]} uploaded${prepared?.compressed ? ` (compressed from ${fmtKb(prepared.originalSize)} to ${fmtKb(prepared.size)})` : ''}`);
      await load();
    } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  const remove = async (d: DocMeta) => {
    if (!confirm(`Remove ${d.file_name}?`)) return;
    try { await Engage.deleteMyDoc(appId, d.id); await load(); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const view = async (d: DocMeta) => {
    try { const f = await Engage.myDocFile(appId, d.id); openDataUrl(f.file_data, f.file_name); } catch (e: any) { pushToast(e.message, 'err'); }
  };

  return (
    <div className={box}>
      <H icon={FileUp}>Documents</H>
      {docs?.map((d) => (
        <div key={d.id} className="flex items-center gap-3 text-sm rounded-lg border border-slate-700 px-3 py-2">
          <div className="min-w-0 flex-1">
            <button onClick={() => view(d)} className="py-1 font-semibold hover:underline text-left truncate block max-w-full">{d.label} · <span className="font-normal text-slate-400">{d.file_name}</span></button>
            <div className="text-[11px]"><span className={STATUS_CLS[d.status]}>{STATUS_TXT[d.status]}</span>{d.review_note && <span className="text-slate-400"> — {d.review_note}</span>}<span className="text-slate-500"> · {fmtSize(d.size)}</span></div>
          </div>
          {d.status !== 'verified' && !SYSTEM_DOCS.includes(d.doc_type) && <button onClick={() => remove(d)} title="Remove" className="p-2 -m-1 text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>}
        </div>
      ))}
      {!closed && (
        <div className="flex gap-2 flex-wrap items-center">
          <select value={type} onChange={(e) => setType(e.target.value)} className="rounded-lg bg-slate-900/80 border border-slate-700 px-2.5 py-2 text-xs">
            {Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input ref={fileRef} type="file" accept={DOC_ACCEPT} className="hidden" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          <button disabled={busy || full} onClick={() => fileRef.current?.click()} className="text-xs px-3 py-2 rounded-lg btn-primary font-semibold disabled:opacity-50">{busy ? 'Uploading…' : 'Upload file'}</button>
          <span className={`text-[11px] ${full ? 'text-amber-300' : 'text-slate-500'}`}>
            PDF or image{docMax && `, up to ${totalMax ? fmtKb(docMax) : fmtMb(docMax)} each`}{totalMax ? `, ${fmtKb(totalMax)} in total (${fmtKb(usedBytes)} used)` : ''}
            {maxDocs !== null && ` · ${counted.length} of ${maxDocs} documents${full ? ` — remove ${counted.length - maxDocs + 1} to add another` : ''}`}
          </span>
        </div>
      )}
    </div>
  );
};
