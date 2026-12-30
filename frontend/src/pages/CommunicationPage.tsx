import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, Mail, MessageCircle, MessageSquareText, RotateCcw, Save, Smartphone, Trash2 } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { http } from '../lib/http';
import { Engage, parseWhen, STAGE_LABEL, type HrSlot, type NotifyConfig, type Template } from '../lib/engage';
import { pushToast } from '../lib/store';

interface PortalJob { id: string; title: string; ad_title: string; is_active: boolean; ad_status: string } // a post (GET /api/portal/posts-all)

const input = 'w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm';
const label = 'text-[11px] font-semibold text-slate-400';

/** Build slot start times between two clock times on one day (local time), every `step` minutes. */
export function slotSeries(date: string, from: string, to: string, duration: number, gap: number): string[] {
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  const [y, mo, d] = date.split('-').map(Number);
  if (!y || isNaN(fh) || isNaN(th)) return [];
  const out: string[] = [];
  const end = new Date(y, mo - 1, d, th, tm).getTime();
  for (let t = new Date(y, mo - 1, d, fh, fm).getTime(); t + duration * 60000 <= end && out.length < 60; t += (duration + gap) * 60000) {
    out.push(new Date(t).toISOString());
  }
  return out;
}

const SlotPlanner: React.FC = () => {
  const [jobs, setJobs] = useState<PortalJob[]>([]);
  const [jobId, setJobId] = useState('');
  const [slots, setSlots] = useState<HrSlot[] | null>(null);
  const [form, setForm] = useState({ date: '', from: '09:00', to: '13:00', duration: 30, gap: 0, location: '' });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    http<PortalJob[]>('/api/portal/posts-all').then((j) => { setJobs(j); setJobId((cur) => cur || j.find((x) => x.is_active && x.ad_status === 'open')?.id || j[0]?.id || ''); }).catch((e) => pushToast(e.message, 'err'));
  }, []);
  const load = useCallback(async () => {
    if (!jobId) return setSlots([]);
    try { setSlots(await Engage.slots(jobId)); } catch (e: any) { pushToast(e.message, 'err'); }
  }, [jobId]);
  useEffect(() => { load(); }, [load]);

  const preview = useMemo(() => (form.date ? slotSeries(form.date, form.from, form.to, form.duration, form.gap) : []), [form]);
  const create = async () => {
    if (!preview.length) return pushToast('Pick a date and a time window that fits at least one slot', 'warn');
    setBusy(true);
    try {
      const r = await Engage.createSlots({ job_id: jobId, starts: preview, duration_min: form.duration, location: form.location });
      pushToast(`${r.created} slot(s) created${r.skipped ? `, ${r.skipped} already existed` : ''}`);
      await load();
    } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
  };
  const remove = async (s: HrSlot) => {
    if (s.application_id && !confirm(`${s.booked_by} has booked this slot. Delete it and ask them to rebook?`)) return;
    try {
      const r = await Engage.deleteSlot(s.id);
      pushToast(r.notified ? 'Slot deleted — the applicant was asked to book another time' : 'Slot deleted');
      await load();
    } catch (e: any) { pushToast(e.message, 'err'); }
  };

  const now = Date.now();
  const upcoming = (slots || []).filter((s) => parseWhen(s.starts_at).getTime() > now);
  const past = (slots || []).filter((s) => parseWhen(s.starts_at).getTime() <= now);
  const booked = upcoming.filter((s) => s.application_id).length;
  const byDay = useMemo(() => {
    const m = new Map<string, HrSlot[]>();
    for (const s of upcoming) {
      const k = parseWhen(s.starts_at).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
      m.set(k, [...(m.get(k) || []), s]);
    }
    return [...m.entries()];
  }, [upcoming]);

  if (!jobs.length) return <div className="glass-card rounded-2xl p-8 text-center text-slate-400">Publish a job to the candidate portal first (Jobs → Publish), then add interview slots for it here.</div>;

  return (
    <div className="grid lg:grid-cols-[340px_1fr] gap-5 items-start">
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <h3 className="font-bold flex items-center gap-2"><CalendarPlus className="w-4 h-4 text-brand-300" />Add slots</h3>
        <div><div className={label}>Job</div>
          <select value={jobId} onChange={(e) => setJobId(e.target.value)} className={input}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.ad_title} — {j.title}{j.is_active && j.ad_status === 'open' ? '' : ' (closed)'}</option>)}</select>
        </div>
        <div><div className={label}>Date</div><input type="date" value={form.date} min={new Date().toISOString().slice(0, 10)} onChange={(e) => setForm({ ...form, date: e.target.value })} className={input} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><div className={label}>From</div><input type="time" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} className={input} /></div>
          <div><div className={label}>Until</div><input type="time" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} className={input} /></div>
          <div><div className={label}>Length (min)</div><input type="number" min={5} max={480} value={form.duration} onChange={(e) => setForm({ ...form, duration: Math.max(5, +e.target.value || 30) })} className={input} /></div>
          <div><div className={label}>Break between (min)</div><input type="number" min={0} max={120} value={form.gap} onChange={(e) => setForm({ ...form, gap: Math.max(0, +e.target.value || 0) })} className={input} /></div>
        </div>
        <div><div className={label}>Venue or meeting link</div><input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. NDMA HQ, Committee Room 2" className={input} /></div>
        <button disabled={busy || !preview.length} onClick={create} className="btn-primary w-full py-2.5 rounded-xl text-sm font-semibold disabled:opacity-40">
          {busy ? 'Creating…' : preview.length ? `Create ${preview.length} slot${preview.length > 1 ? 's' : ''}` : 'Choose a date'}
        </button>
        {preview.length > 0 && <p className="text-[11px] text-slate-400">{preview.map((p) => new Date(p).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })).join(' · ')}</p>}
      </div>

      <div className="glass-card rounded-2xl p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-bold">Upcoming slots</h3>
          <span className="text-xs text-slate-400">{booked} booked · {upcoming.length - booked} open{past.length ? ` · ${past.length} past` : ''}</span>
        </div>
        {slots && !upcoming.length && <p className="text-sm text-slate-400 text-center py-6">No upcoming slots for this job yet.</p>}
        {byDay.map(([day, list]) => (
          <div key={day} className="space-y-1.5">
            <div className="text-xs font-bold text-slate-300">{day}</div>
            {list.map((s) => (
              <div key={s.id} className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm border ${s.application_id ? 'border-sky-500/40 bg-sky-500/10' : 'border-slate-700'}`}>
                <b className="w-24 shrink-0">{parseWhen(s.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</b>
                <span className="text-xs text-slate-400 w-14 shrink-0">{s.duration_min} min</span>
                <span className="flex-1 min-w-0 truncate">{s.application_id ? <><span className="text-sky-200 font-semibold">{s.booked_by}</span> <span className="text-xs text-slate-400">{s.booked_email}</span></> : <span className="text-slate-500">Open</span>}</span>
                {s.location && <span className="hidden md:block text-xs text-slate-400 truncate max-w-[180px]">{s.location}</span>}
                <button onClick={() => remove(s)} title="Delete slot" className="text-slate-500 hover:text-rose-400"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
};

const SAMPLE = { name: 'Ayesha Khan', job: 'GIS Analyst', interview_time: 'Mon 5 Oct 2026, 10:00 PKT', location: 'NDMA HQ' };

const TemplateEditor: React.FC<{ config: NotifyConfig | null; sampleName: string }> = ({ config, sampleName }) => {
  const [tpls, setTpls] = useState<Record<string, Template> | null>(null);
  const [stage, setStage] = useState('interview');
  const [draft, setDraft] = useState<Template | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewHtml, setPreviewHtml] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);

  useEffect(() => { Engage.templates().then(setTpls).catch((e) => pushToast(e.message, 'err')); }, []);
  useEffect(() => { if (tpls) setDraft({ ...tpls[stage] }); setPreviewHtml(''); }, [tpls, stage]);
  const loadPreview = () => {
    if (!draft) return;
    Engage.emailPreview(fill(draft.subject), fill(draft.body)).then((r) => setPreviewHtml(r.html)).catch(() => setPreviewHtml(''));
  };

  const fill = (t: string) => t.replace(/\{(\w+)\}/g, (m, k) => ({ ...SAMPLE, name: sampleName.trim() || SAMPLE.name, org: config?.org || 'NDMA', portal_url: config?.portal_url || 'the candidate portal' } as Record<string, string>)[k] ?? m);
  // keep an open preview in step with the recipient name and the text being edited
  useEffect(() => {
    if (!previewOpen) return;
    const t = setTimeout(loadPreview, 350);
    return () => clearTimeout(t);
  }, [previewOpen, sampleName, draft?.subject, draft?.body]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = !!(draft && tpls && JSON.stringify(draft) !== JSON.stringify(tpls[stage]));
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try { await Engage.saveTemplate(stage, draft); setTpls({ ...tpls!, [stage]: draft }); pushToast('Template saved'); } catch (e: any) { pushToast(e.message, 'err'); }
    setSaving(false);
  };
  const reset = async () => {
    if (!confirm('Restore the default wording for this message?')) return;
    try { const t = await Engage.resetTemplate(stage); setTpls({ ...tpls!, [stage]: t }); pushToast('Default restored'); } catch (e: any) { pushToast(e.message, 'err'); }
  };

  if (!tpls || !draft) return <div className="glass-card rounded-2xl p-8 text-center text-slate-400">Loading templates…</div>;
  return (
    <div className="grid lg:grid-cols-[220px_1fr] gap-5 items-start">
      <div className="glass-card rounded-2xl p-2 space-y-1">
        {Object.keys(tpls).map((k) => (
          <button key={k} onClick={() => { if (!dirty || confirm('Discard unsaved changes?')) setStage(k); }} className={`w-full text-left px-3 py-2 rounded-lg text-sm flex items-center justify-between ${stage === k ? 'bg-brand-600/30 text-brand-200' : 'text-slate-300 hover:bg-slate-800/60'}`}>
            {STAGE_LABEL[k] || k}
            <span className={`text-[9px] px-1.5 rounded-full font-bold ${tpls[k].enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-400'}`}>{tpls[k].enabled ? 'AUTO' : 'OFF'}</span>
          </button>
        ))}
      </div>
      <div className="glass-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-bold">{STAGE_LABEL[stage]} message</h3>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })} className="h-4 w-4" />
            Send automatically when a candidate moves to “{stage}”
          </label>
        </div>
        <div><div className={label}>Email subject</div><input name="tpl-subject" autoComplete="off" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className={input} /></div>
        <div><div className={label}>Email / portal message</div><textarea autoComplete="off" rows={9} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} className={input + ' font-mono text-xs leading-relaxed'} /></div>
        <div>
          <div className={label}>SMS text (optional — leave empty to skip SMS) · {draft.sms.length}/480</div>
          <input autoComplete="off" value={draft.sms} maxLength={480} onChange={(e) => setDraft({ ...draft, sms: e.target.value })} className={input} />
        </div>
        {config?.whatsapp_provider !== 'openwa' && (
          <div>
            <div className={label}>WhatsApp approved template — Twilio Content SID (optional)</div>
            <input autoComplete="off" value={draft.wa_content_sid} onChange={(e) => setDraft({ ...draft, wa_content_sid: e.target.value.trim() })} placeholder="HX… (leave empty to send the message above as free text)" className={input + ' font-mono text-xs'} />
            {draft.wa_content_sid && !/^HX[0-9a-fA-F]{32}$/.test(draft.wa_content_sid) && <p className="text-[11px] text-rose-300 mt-1">A Content SID looks like HX followed by 32 letters/digits (Twilio Console → Messaging → Content Template Builder).</p>}
            <p className="text-[11px] text-slate-500 mt-1">
              Needed for real candidates: WhatsApp only allows businesses to start a conversation with a Meta-approved template.
              Use these variables in the template: <code className="px-1 rounded bg-slate-800 text-brand-200">{'{{1}}'}</code> name, <code className="px-1 rounded bg-slate-800 text-brand-200">{'{{2}}'}</code> job, <code className="px-1 rounded bg-slate-800 text-brand-200">{'{{3}}'}</code> organisation, <code className="px-1 rounded bg-slate-800 text-brand-200">{'{{4}}'}</code> portal link.
            </p>
          </div>
        )}
        <p className="text-[11px] text-slate-400">Placeholders: {(config?.placeholders || ['name', 'job', 'org', 'portal_url']).filter((p) => !['interview_time', 'location'].includes(p)).map((p) => <code key={p} className="mx-0.5 px-1 rounded bg-slate-800 text-brand-200">{`{${p}}`}</code>)}</p>
        <details className="rounded-lg border border-slate-700 bg-slate-900/50 p-3" onToggle={(e) => setPreviewOpen((e.currentTarget as HTMLDetailsElement).open)}>
          <summary className="text-xs font-semibold text-slate-300 cursor-pointer">Preview the email for {sampleName.trim() || SAMPLE.name}</summary>
          <div className="mt-3 space-y-2">
            {previewHtml
              ? <iframe title="Email preview" sandbox="" srcDoc={previewHtml} className="w-full h-[460px] rounded-lg border border-slate-700 bg-white" />
              : <pre className="whitespace-pre-wrap font-sans text-sm text-slate-300">{fill(draft.body)}</pre>}
            <div className="flex items-center justify-between gap-2">
              {draft.sms ? <div className="text-xs text-slate-400">SMS: {fill(draft.sms)}</div> : <span />}
              <button onClick={loadPreview} className="text-[11px] px-2 py-1 rounded-md border border-slate-700 bg-slate-800/70">↻ Refresh preview</button>
            </div>
          </div>
        </details>
        <div className="flex gap-2 justify-end">
          <button onClick={reset} className="px-3 py-2 rounded-lg text-xs border border-slate-700 bg-slate-800/70 flex items-center gap-1.5"><RotateCcw className="w-3.5 h-3.5" />Restore default</button>
          <button disabled={!dirty || saving || (!!draft.wa_content_sid && !/^HX[0-9a-fA-F]{32}$/.test(draft.wa_content_sid))} onClick={save} className="btn-primary px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"><Save className="w-3.5 h-3.5" />{saving ? 'Saving…' : 'Save template'}</button>
        </div>
      </div>
    </div>
  );
};

/** Sends a test email to the signed-in user and a test WhatsApp to a chosen number, showing any provider error. */
const DeliveryTest: React.FC<{ config: NotifyConfig; name: string; setName: (n: string) => void }> = ({ config, name, setName }) => {
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [stage, setStage] = useState('interview');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Awaited<ReturnType<typeof Engage.test>> | null>(null);
  const run = async () => {
    setBusy(true);
    try { setResult(await Engage.test(phone, email, stage, name)); } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
  };
  const line = (label: string, r?: { ok: boolean; to?: string; error?: string }) =>
    r && <div className={r.ok ? 'text-emerald-300' : 'text-rose-300'}>{label}: {r.ok ? `sent to ${r.to} ✓` : `failed — ${r.error}`}</div>;
  return (
    <div className="glass-card rounded-xl px-4 py-3 flex flex-wrap items-center gap-3 text-xs">
      <b className="text-slate-300">Send a sample message</b>
      <select value={stage} onChange={(e) => setStage(e.target.value)} className="rounded-lg bg-slate-900/80 border border-slate-700 px-2 py-1.5">
        {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Recipient name" className="rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-1.5 w-40" />
      {config.email && <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" className="rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-1.5 w-64" />}
      {config.whatsapp && <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="WhatsApp number, e.g. 03001234567" className="rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-1.5 w-60" />}
      <button disabled={busy} onClick={run} className="px-3 py-1.5 rounded-lg btn-primary font-semibold disabled:opacity-50">{busy ? 'Sending…' : 'Send'}</button>
      {result && <div className="w-full space-y-0.5">{line('Email', result.email)}{line('WhatsApp', result.whatsapp)}{!result.email && !result.whatsapp && <span className="text-slate-400">Nothing sent — enter a WhatsApp number to test WhatsApp.</span>}</div>}
    </div>
  );
};

interface BulkRecipient { id: number; full_name: string; email: string; job_title: string; status: string }

const BulkSendPanel: React.FC = () => {
  const [rows, setRows] = useState<BulkRecipient[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sms, setSms] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    http<BulkRecipient[]>('/api/portal/applications')
      .then((r) => {
        setRows(r);
        setSelected((cur) => cur.filter((id) => r.some((row) => row.id === id)));
      })
      .catch(() => setRows([]));
  }, []);

  const toggle = (id: number) => setSelected((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  const send = async () => {
    if (!subject.trim() || !body.trim()) return pushToast('Add a subject and message before sending', 'warn');
    if (!selected.length) return pushToast('Choose at least one applicant to message', 'warn');
    setBusy(true);
    try {
      const r = await Engage.bulkSendMessage(selected, { subject, body, sms });
      pushToast(r.count ? `Sent to ${r.count} applicant${r.count > 1 ? 's' : ''}` : 'No recipients selected');
      setSubject('');
      setBody('');
      setSms('');
      setSelected([]);
    } catch (e: any) { pushToast(e.message, 'err'); }
    setBusy(false);
  };

  return (
    <div className="glass-card rounded-xl p-4 space-y-3">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h3 className="font-bold">Bulk message</h3>
          <p className="text-[11px] text-slate-400">Send the same note to multiple applicants in one action.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => setSelected(rows.map((r) => r.id))} className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70">Select all</button>
          <button type="button" onClick={() => setSelected([])} className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-800/70">Clear</button>
        </div>
      </div>

      <div className="max-h-52 overflow-auto rounded-xl border border-slate-700 bg-slate-900/60">
        {rows.length ? rows.map((row) => (
          <label key={row.id} className="flex items-center gap-3 px-3 py-2 border-b border-slate-800 last:border-b-0 cursor-pointer hover:bg-slate-800/50">
            <input type="checkbox" checked={selected.includes(row.id)} onChange={() => toggle(row.id)} className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-brand-500" />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-slate-200 truncate">{row.full_name}</div>
              <div className="text-[11px] text-slate-400 truncate">{row.email} · {row.job_title}</div>
            </div>
            <span className="text-[10px] uppercase tracking-wide text-slate-400">{row.status}</span>
          </label>
        )) : <div className="px-3 py-4 text-sm text-slate-400">No applicants yet.</div>}
      </div>

      <div className="grid gap-2 md:grid-cols-[1fr_1fr]">
        <div className="md:col-span-2"><div className={label}>Subject</div><input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Interview reschedule" className={input} /></div>
        <div className="md:col-span-2"><div className={label}>Message</div><textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} placeholder="You can use {name}, {job}, {org}, {portal_url}" className={input + ' font-mono text-xs leading-relaxed'} /></div>
        <div className="md:col-span-2"><div className={label}>Optional SMS</div><input value={sms} onChange={(e) => setSms(e.target.value)} placeholder="Leave empty for no SMS" className={input} /></div>
      </div>

      <div className="flex justify-end">
        <button disabled={busy || !selected.length} onClick={send} className="btn-primary px-4 py-2 rounded-lg text-xs font-semibold disabled:opacity-50">{busy ? 'Sending…' : `Send to ${selected.length} selected`}</button>
      </div>
    </div>
  );
};

export const CommunicationPage: React.FC = () => {
  const isEd = useAuth().user?.role === 'ed'; // message templates and test sends are HR's; EDs plan interviews and message their applicants
  const [tab, setTab] = useState<'slots' | 'templates'>('slots');
  const [config, setConfig] = useState<NotifyConfig | null>(null);
  const [sampleName, setSampleName] = useState('');
  useEffect(() => { Engage.config().then(setConfig).catch(() => setConfig(null)); }, []);

  const pill = (ok: boolean | undefined, Icon: React.ElementType, text: string, warn?: string) => (
    <span title={warn} className={`inline-flex items-center gap-1.5 text-xs px-3 py-1 rounded-full border ${warn ? 'border-amber-500/40 bg-amber-500/10 text-amber-300' : ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-slate-600 bg-slate-800/60 text-slate-400'}`}>
      <Icon className="w-3.5 h-3.5" />{text}: {warn ? 'not connected' : ok ? 'on' : 'not configured'}
    </span>
  );
  const waWarn = config?.whatsapp && config.whatsapp_status && !config.whatsapp_status.connected ? config.whatsapp_status.detail : undefined;

  return (
    <div className="space-y-5">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">Interviews &amp; Messages</h1>
          <p className="text-sm text-slate-400">Offer interview times for candidates to book, and control the messages they receive when their status changes.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {pill(true, MessageSquareText, 'Portal inbox')}
          {pill(config?.email, Mail, 'Email')}
          {pill(config?.whatsapp, MessageCircle, config?.whatsapp_provider === 'openwa' && config.whatsapp ? 'WhatsApp (open-wa)' : 'WhatsApp', waWarn)}
          {pill(config?.sms, Smartphone, 'SMS')}
        </div>
      </div>
      {!isEd && config && (!config.email || !config.whatsapp) && (
        <p className="text-xs text-slate-400 rounded-xl border border-slate-700 bg-slate-900/40 px-4 py-2.5">
          Messages always appear in the candidate’s portal inbox. To also deliver them
          {!config.email && <> by <b>email</b> set SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM</>}
          {!config.email && !config.whatsapp && ';'}
          {!config.whatsapp && <> on <b>WhatsApp</b> set OPENWA_URL (open-wa) or the TWILIO_* settings</>}
          {' '}on the server (backend/.env), then restart it.
        </p>
      )}
      {waWarn && (
        <p className="text-xs text-amber-200 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 flex items-center gap-3 flex-wrap">
          <span className="flex-1">WhatsApp (open-wa): {waWarn}.</span>
          <button onClick={() => Engage.config().then(setConfig).catch(() => undefined)} className="px-3 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200">↻ Check again</button>
        </p>
      )}
      {!isEd && config && (config.email || config.whatsapp) && <DeliveryTest config={config} name={sampleName} setName={setSampleName} />}
      <BulkSendPanel />
      <div className="flex gap-1 rounded-xl bg-slate-900/60 p-1 w-fit">
        {(isEd ? ['slots'] as const : ['slots', 'templates'] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-4 py-2 rounded-lg text-sm font-semibold ${tab === t ? 'bg-brand-600 text-white' : 'text-slate-400 hover:text-white'}`}>{t === 'slots' ? 'Interview slots' : 'Message templates'}</button>
        ))}
      </div>
      {tab === 'slots' || isEd ? <SlotPlanner /> : <TemplateEditor config={config} sampleName={sampleName} />}
    </div>
  );
};

