import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, FileText, Mail, MessageSquare, Send, XCircle } from 'lucide-react';
import { DOC_TYPES, Engage, EXPECTED_DOCS, fmtDateTime, fmtSize, openDataUrl, type DocMeta, type Notification } from '../lib/engage';
import { pushToast } from '../lib/store';
import type { AppRow } from '../lib/appsync';

type Tab = 'documents' | 'interview' | 'messages';

const DOC_BADGE = {
  pending: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  verified: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  rejected: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
};

const DELIVERY: Record<string, string> = { sent: 'text-emerald-300', delivered: 'text-emerald-300', read: 'text-sky-300', failed: 'text-rose-300', off: 'text-slate-500', no_number: 'text-amber-300' };
const deliveryLabel = (s?: string) => ({ sent: 'sent', delivered: 'delivered ✓✓', read: 'read ✓✓', failed: 'failed', off: 'not configured', no_number: 'no valid number' }[s || 'off'] || s);

export const ApplicationEngageModal: React.FC<{ row: AppRow; initialTab?: Tab; onClose: () => void; onChanged: () => void }> = ({ row, initialTab = 'documents', onClose, onChanged }) => {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [docs, setDocs] = useState<DocMeta[] | null>(null);
  const [log, setLog] = useState<Notification[] | null>(null);
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState({ subject: '', body: '', sms: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [d, n] = await Promise.all([Engage.appDocs(row.id), Engage.appNotifications(row.id)]);
      setDocs(d);
      setLog(n);
      setError('');
    } catch (e: any) { setError(e.message); }
  }, [row.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  const view = async (d: DocMeta) => {
    try { const f = await Engage.docFile(d.id); openDataUrl(f.file_data, f.file_name); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const review = async (d: DocMeta, status: 'verified' | 'rejected' | 'pending', note = '') => {
    try {
      await Engage.reviewDoc(d.id, status, note);
      pushToast(status === 'rejected' ? 'Document rejected — the applicant has been asked to re-upload' : status === 'verified' ? 'Document verified' : 'Review cleared');
      setRejecting(null);
      setReason('');
      await load();
      onChanged();
    } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const send = async () => {
    if (!msg.subject.trim() || !msg.body.trim()) return pushToast('Add a subject and a message', 'warn');
    setSending(true);
    try {
      const r: any = await Engage.sendMessage(row.id, msg);
      pushToast(r.email_status === 'sent' || r.whatsapp_status === 'sent' ? 'Message delivered to the portal and sent to the applicant' : 'Message posted to the applicant portal');
      setMsg({ subject: '', body: '', sms: '' });
      await load();
    } catch (e: any) { pushToast(e.message, 'err'); }
    setSending(false);
  };

  const missing = EXPECTED_DOCS.filter((t) => !docs?.some((d) => d.doc_type === t && d.status !== 'rejected'));
  const tabBtn = (t: Tab, label: string, Icon: React.ElementType, count?: number) => (
    <button onClick={() => setTab(t)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold ${tab === t ? 'bg-brand-600 text-white' : 'text-slate-400 hover:text-white'}`}>
      <Icon className="w-3.5 h-3.5" />{label}{count !== undefined && <span className="ml-0.5 opacity-80">({count})</span>}
    </button>
  );
  const input = 'w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-start justify-center overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="glass-panel rounded-2xl w-full max-w-2xl my-6 p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-extrabold">{row.full_name}</h2>
            <p className="text-xs text-slate-400">{row.email} · {row.job_title} · status <b className="text-slate-200">{row.status}</b></p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full border border-slate-700 text-slate-300 hover:text-white shrink-0">✕</button>
        </div>

        <div className="flex gap-1 rounded-xl bg-slate-900/60 p-1 w-fit">
          {tabBtn('documents', 'Documents', FileText, docs?.length)}
          {tabBtn('interview', 'Interview', CalendarClock)}
          {tabBtn('messages', 'Messages', MessageSquare, log?.length)}
        </div>
        {error && <p className="text-sm text-rose-300">{error}</p>}

        {tab === 'documents' && (
          <div className="space-y-3">
            {docs && missing.length > 0 && <p className="text-xs text-amber-300">Not yet provided: {missing.map((t) => DOC_TYPES[t]).join(', ')}</p>}
            {docs && !docs.length && <div className="text-sm text-slate-400 text-center rounded-xl border border-dashed border-slate-700 py-6">The applicant has not uploaded any documents yet. They can upload them from “My Applications” in the portal.</div>}
            {docs?.map((d) => (
              <div key={d.id} className="rounded-xl border border-slate-700 p-3 space-y-2">
                <div className="flex items-center gap-3 flex-wrap">
                  <FileText className="w-4 h-4 text-slate-400" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{d.label}</div>
                    <div className="text-[11px] text-slate-400 truncate">{d.file_name} · {fmtSize(d.size)} · uploaded {fmtDateTime(d.uploaded_at)}</div>
                  </div>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold uppercase ${DOC_BADGE[d.status]}`}>{d.status}</span>
                </div>
                {d.review_note && <p className="text-xs text-slate-400 pl-7">Note: {d.review_note}</p>}
                <div className="flex gap-2 pl-7 flex-wrap">
                  <button onClick={() => view(d)} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700">View</button>
                  {d.status !== 'verified' && <button onClick={() => review(d, 'verified')} className="text-xs px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" />Verify</button>}
                  {d.status !== 'rejected' && <button onClick={() => { setRejecting(d.id); setReason(''); }} className="text-xs px-3 py-1.5 rounded-lg bg-rose-600/15 border border-rose-500/40 text-rose-300 flex items-center gap-1"><XCircle className="w-3.5 h-3.5" />Reject</button>}
                  {d.status !== 'pending' && <button onClick={() => review(d, 'pending')} className="text-xs px-2 py-1.5 text-slate-400 hover:text-white">Undo</button>}
                </div>
                {rejecting === d.id && (
                  <div className="flex gap-2 pl-7">
                    <input autoFocus value={reason} onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && reason.trim() && review(d, 'rejected', reason)} placeholder="Reason, e.g. “scan is blurry — upload both sides”" className={input + ' text-xs'} />
                    <button disabled={!reason.trim()} onClick={() => review(d, 'rejected', reason)} className="text-xs px-3 rounded-lg bg-rose-600 text-white disabled:opacity-40 whitespace-nowrap">Reject &amp; notify</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {tab === 'interview' && (
          <div className="space-y-3 text-sm">
            {row.interview_at ? (
              <div className="rounded-xl border border-sky-500/40 bg-sky-500/10 p-4 flex items-center gap-3">
                <CalendarClock className="w-5 h-5 text-sky-300" />
                <div><div className="font-semibold">Interview booked</div><div className="text-sky-200">{fmtDateTime(row.interview_at)}</div></div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-700 p-4 text-slate-400">
                {row.status === 'interview'
                  ? 'Invited — waiting for the applicant to pick a slot in the portal.'
                  : 'Set the status to “interview” to invite this applicant; they can then book one of the open slots.'}
              </div>
            )}
            <p className="text-xs text-slate-400">Create and manage the slots for this job under <b>Interviews &amp; Messages</b> in the sidebar.</p>
          </div>
        )}

        {tab === 'messages' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-700 p-3 space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"><Mail className="w-3.5 h-3.5" />Send a message</div>
              <input value={msg.subject} onChange={(e) => setMsg({ ...msg, subject: e.target.value })} placeholder="Subject" className={input} />
              <textarea value={msg.body} onChange={(e) => setMsg({ ...msg, body: e.target.value })} rows={4} placeholder="Message — you can use {name}, {job} and {org}" className={input} />
              <input value={msg.sms} onChange={(e) => setMsg({ ...msg, sms: e.target.value })} placeholder="Optional SMS text (leave empty for no SMS)" className={input} />
              <div className="flex justify-end">
                <button disabled={sending} onClick={send} className="btn-primary px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"><Send className="w-3.5 h-3.5" />{sending ? 'Sending…' : 'Send'}</button>
              </div>
            </div>
            {log && !log.length && <p className="text-sm text-slate-400 text-center">No messages yet.</p>}
            {log?.map((n) => (
              <div key={n.id} className="rounded-xl border border-slate-700 p-3 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <b className="text-sm">{n.subject}</b>
                  <span className="text-[10px] text-slate-500 ml-auto">{fmtDateTime(n.created_at)}</span>
                </div>
                <div className="text-[11px] flex gap-3">
                  <span>Portal: <span className="text-emerald-300">delivered</span></span>
                  <span>Email: <span className={DELIVERY[n.email_status || 'off']}>{deliveryLabel(n.email_status)}</span></span>
                  <span>SMS: <span className={DELIVERY[n.sms_status || 'off']}>{deliveryLabel(n.sms_status)}</span></span>
                  <span>WhatsApp: <span className={DELIVERY[n.whatsapp_status || 'off']}>{deliveryLabel(n.whatsapp_status)}</span></span>
                </div>
                {n.error && <div className="text-[11px] text-rose-300">{n.error}</div>}
                <details><summary className="text-[11px] text-slate-400 cursor-pointer">Show message</summary><pre className="mt-1 whitespace-pre-wrap text-xs text-slate-300 font-sans">{n.body}</pre></details>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
