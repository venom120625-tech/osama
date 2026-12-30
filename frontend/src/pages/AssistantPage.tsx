import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bot, Check, ChevronRight, Copy, GitBranch, Mic, Paperclip, SendHorizontal, ShieldAlert, Sparkles, Trophy, User, X } from 'lucide-react';
import { ringColor } from '../components/CandidateCard';
import { CandidateModal } from '../components/CandidateModal';
import { extractText } from '../lib/extract';
import { http } from '../lib/http';
import { activeJob, pushToast, useStore } from '../lib/store';
import { SHORTLIST_STAGES, type Candidate } from '../lib/types';

interface Msg { role: 'user' | 'assistant'; content: string; error?: boolean; at: number }
interface Attachment { name: string; text: string }

const MAX_FILES = 5;
const MAX_CHARS = 12000; // text kept per attached file
const MAX_CANDIDATES = 20; // candidates sent to the AI (top by score)
const ATTACH_CHARS_EACH = 2000; // portion of each attachment sent to the AI

const QUICK: { group: string; icon: React.ElementType; tone: string; prompts: string[] }[] = [
  { group: 'Ranking', icon: Trophy, tone: 'text-amber-300 bg-amber-500/15', prompts: ['Rank the top 5 candidates and explain why.', 'Who is the best fit for this role?', 'Compare the top 3 candidates.'] },
  { group: 'Screening', icon: ShieldAlert, tone: 'text-rose-300 bg-rose-500/15', prompts: ['Which candidates are missing critical required skills?', 'Who has the most relevant experience?', 'Summarise the weaknesses of the lowest-scoring candidates.'] },
  { group: 'Pipeline', icon: GitBranch, tone: 'text-sky-300 bg-sky-500/15', prompts: ['Who should I shortlist next?', 'Give me a summary of the current pipeline.', 'Which rejected or on-hold candidates deserve a second look?'] },
];

const SR: any = typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : null;

const clean = (s: string) => s.replace(/[   ]/g, ' ').replace(/[‑‐]/g, '-');
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');

// ---------------------------------------------------------------- reply renderer (no HTML injection)

const INLINE = /\[\[cand:([^|\]]+)\|([^\]]+)\]\]|\*\*(.+?)\*\*|(?<![\w*])\*(?!\s)([^*\n]+?)\*(?![\w*])|`([^`]+)`/g;

function CandChip({ id, name, byId, onOpen }: { id: string; name: string; byId: Map<string, Candidate>; onOpen: (id: string) => void }) {
  const c = byId.get(id);
  if (!c) return <b className="text-slate-100">{name}</b>;
  return (
    <button data-open-cand={id} onClick={() => onOpen(id)} title="Open profile" className="inline-flex items-center gap-1.5 align-middle rounded-full pl-1 pr-2 py-0.5 bg-brand-500/15 border border-brand-500/30 hover:bg-brand-500/25 transition text-brand-200 font-semibold">
      <span className="w-5 h-5 rounded-full grid place-items-center text-[9px] font-bold text-white" style={{ background: ringColor(c.result.total) }}>{initials(c.parsed.name)}</span>
      {name}
      <span className="text-[10px] px-1.5 rounded-full font-bold" style={{ color: ringColor(c.result.total), background: ringColor(c.result.total) + '22' }}>{c.result.total}</span>
    </button>
  );
}

function inline(s: string, byId: Map<string, Candidate>, onOpen: (id: string) => void, key: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of s.matchAll(INLINE)) {
    const at = m.index ?? 0;
    if (at > last) out.push(<React.Fragment key={`${key}t${n++}`}>{s.slice(last, at)}</React.Fragment>);
    if (m[1]) out.push(<CandChip key={`${key}c${n++}`} id={m[1]} name={m[2]} byId={byId} onOpen={onOpen} />);
    else if (m[3]) out.push(<strong key={`${key}b${n++}`} className="font-semibold text-white">{inline(m[3], byId, onOpen, `${key}b${n}-`)}</strong>);
    else if (m[4]) out.push(<em key={`${key}i${n++}`} className="text-slate-300 not-italic font-medium">{m[4]}</em>);
    else if (m[5]) out.push(<code key={`${key}k${n++}`} className="px-1 rounded bg-slate-900 text-brand-200 text-[12px]">{m[5]}</code>);
    last = at + m[0].length;
  }
  if (last < s.length) out.push(<React.Fragment key={`${key}e`}>{s.slice(last)}</React.Fragment>);
  return out;
}

type Line = { indent: number; kind: 'num' | 'bullet' | 'text' | 'h' | 'hr' | 'table'; text: string; num?: string; rows?: string[][] };

function parseLines(raw: string): Line[] {
  const lines = clean(raw).split('\n');
  const out: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('|')) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      i--;
      out.push({ indent: 0, kind: 'table', text: '', rows });
      continue;
    }
    if (/^-{3,}$/.test(t)) { out.push({ indent: 0, kind: 'hr', text: '' }); continue; }
    const h = t.match(/^#{1,4}\s+(.*)$/);
    if (h) { out.push({ indent: 0, kind: 'h', text: h[1] }); continue; }
    const li = line.match(/^(\s*)([-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      const isNum = /^\d/.test(li[2]);
      out.push({ indent: Math.floor(li[1].replace(/\t/g, '  ').length / 2), kind: isNum ? 'num' : 'bullet', num: isNum ? li[2].replace(/[.)]/, '') : undefined, text: li[3] });
      continue;
    }
    out.push({ indent: 0, kind: 'text', text: t });
  }
  return out;
}

function Reply({ text, byId, onOpen }: { text: string; byId: Map<string, Candidate>; onOpen: (id: string) => void }) {
  const lines = parseLines(text);
  const R = (s: string, k: string) => inline(s, byId, onOpen, k);
  const blocks: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (l.kind === 'h') { blocks.push(<h4 key={i} className="pt-1 text-[13px] font-bold tracking-wide text-brand-200 flex items-center gap-2"><span className="w-1 h-4 rounded bg-brand-400" />{R(l.text, `h${i}`)}</h4>); continue; }
    if (l.kind === 'hr') { blocks.push(<hr key={i} className="border-slate-700/70" />); continue; }
    if (l.kind === 'table' && l.rows?.length) {
      const [head, ...body] = l.rows;
      blocks.push(
        <div key={i} className="overflow-x-auto rounded-xl border border-slate-700">
          <table className="w-full text-xs">
            <thead className="bg-slate-900/70 text-slate-300"><tr>{head.map((c, k) => <th key={k} className="px-3 py-2 text-left font-semibold">{R(c, `th${i}${k}`)}</th>)}</tr></thead>
            <tbody>{body.map((r, ri) => <tr key={ri} className="border-t border-slate-800 odd:bg-slate-900/30">{r.map((c, k) => <td key={k} className="px-3 py-2">{R(c, `td${i}${ri}${k}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (l.kind === 'num' && l.indent === 0) {
      // ranking card: a numbered item plus any indented lines under it
      const kids: Line[] = [];
      let j = i + 1;
      while (j < lines.length && lines[j].indent > 0) { kids.push(lines[j]); j++; }
      blocks.push(
        <div key={i} className="flex gap-3 rounded-xl border border-slate-700/80 bg-slate-900/40 p-3">
          <div className="w-7 h-7 shrink-0 rounded-lg bg-gradient-to-br from-brand-500 to-indigo-500 grid place-items-center text-xs font-extrabold text-white shadow">{l.num}</div>
          <div className="min-w-0 space-y-1.5">
            <div className="font-medium leading-snug">{R(l.text, `n${i}`)}</div>
            {kids.length > 0 && (
              <ul className="space-y-1 text-[13px] text-slate-300">
                {kids.map((k, ki) => <li key={ki} className="flex gap-2"><span className="mt-2 w-1 h-1 rounded-full bg-slate-500 shrink-0" /><span>{R(k.text, `nk${i}${ki}`)}</span></li>)}
              </ul>
            )}
          </div>
        </div>,
      );
      i = j - 1;
      continue;
    }
    if (l.kind === 'bullet' || l.kind === 'num') {
      blocks.push(<div key={i} className="flex gap-2" style={{ paddingLeft: l.indent * 14 }}><span className="mt-2 w-1.5 h-1.5 rounded-full bg-brand-400 shrink-0" /><span>{R(l.text, `b${i}`)}</span></div>);
      continue;
    }
    blocks.push(<p key={i}>{R(l.text, `p${i}`)}</p>);
  }
  return <div className="space-y-2.5 text-sm leading-relaxed">{blocks}</div>;
}

// ---------------------------------------------------------------- page

const Typing = () => (
  <div className="flex items-center gap-1 px-1 py-1.5">
    {[0, 1, 2].map((d) => <span key={d} className="w-2 h-2 rounded-full bg-brand-400 animate-bounce" style={{ animationDelay: `${d * 0.15}s` }} />)}
  </div>
);

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export const AssistantPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [files, setFiles] = useState<Attachment[]>([]);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [listening, setListening] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const rec = useRef<any>(null);

  useEffect(() => { scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' }); }, [msgs, busy]);

  const cands = job?.candidates || [];
  const byId = useMemo(() => new Map(cands.map((c) => [c.id, c])), [cands]);
  const avg = cands.length ? Math.round(cands.reduce((a, c) => a + c.result.total, 0) / cands.length) : 0;
  const shortCount = cands.filter((c) => SHORTLIST_STAGES.includes(c.stage)).length;

  const buildContext = () => {
    if (!job) return '';
    // Kept compact on purpose: the AI provider's free tier limits tokens per minute.
    const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
    const top = [...cands].sort((a, b) => b.result.total - a.result.total).slice(0, MAX_CANDIDATES);
    return JSON.stringify({
      job: { title: job.title, minExperience: job.minExperience, education: job.education, requiredSkills: job.required, niceToHave: job.nice.slice(0, 8) },
      totalCandidates: cands.length,
      shownCandidates: top.length,
      candidates: top.map((c) => ({
        id: c.id, name: c.parsed.name, status: c.stage, score: c.result.total,
        experienceYears: c.parsed.experienceYears,
        matched: c.result.matchedRequired, missing: c.result.missingRequired,
        strengths: c.result.strengths.slice(0, 2).map((s) => cut(s, 70)),
        weaknesses: c.result.weaknesses.slice(0, 2).map((s) => cut(s, 70)),
        ...(c.aiEval ? { aiVerdict: c.aiEval.verdict, aiConcerns: c.aiEval.concerns.slice(0, 2).map((s) => cut(s, 70)) } : {}),
      })),
      attachments: files.map((f) => ({ name: f.name, text: f.text.slice(0, ATTACH_CHARS_EACH) })),
    });
  };

  const send = async (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || busy) return;
    if (!job) return pushToast('Create a job first', 'warn');
    const next: Msg[] = [...msgs, { role: 'user', content: text, at: Date.now() }];
    setMsgs(next);
    setInput('');
    if (area.current) area.current.style.height = 'auto';
    setBusy(true);
    try {
      const history = next.filter((m) => !m.error).slice(-16).map(({ role, content }) => ({ role, content }));
      const r = await http<{ reply: string }>('/api/assistant', { method: 'POST', body: { messages: history, context: buildContext() } });
      setMsgs((m) => [...m, { role: 'assistant', content: r.reply || '(no answer)', at: Date.now() }]);
    } catch (e: any) {
      setMsgs((m) => [...m, { role: 'assistant', content: e.message || 'Something went wrong.', error: true, at: Date.now() }]);
    }
    setBusy(false);
  };

  const attach = async (list: FileList | File[]) => {
    const arr = Array.from(list);
    if (files.length + arr.length > MAX_FILES) return pushToast(`You can attach up to ${MAX_FILES} files`, 'warn');
    const added: Attachment[] = [];
    for (const f of arr) {
      try { added.push({ name: f.name, text: (await extractText(f)).slice(0, MAX_CHARS) }); }
      catch (e: any) { pushToast(`${f.name}: ${e.message}`, 'err'); }
    }
    setFiles((p) => [...p, ...added]);
  };

  const toggleVoice = () => {
    if (!SR) return;
    if (listening) { rec.current?.stop(); return; }
    const r = new SR();
    r.lang = 'en-US';
    r.interimResults = false;
    r.onresult = (e: any) => setInput((v) => (v ? v + ' ' : '') + e.results[0][0].transcript);
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    rec.current = r;
    setListening(true);
    r.start();
  };

  const copy = async (i: number, text: string) => {
    try { await navigator.clipboard.writeText(clean(text).replace(/\[\[cand:[^|\]]+\|([^\]]+)\]\]/g, '$1')); setCopied(i); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard blocked */ }
  };

  if (!job) {
    return <div className="glass-card rounded-2xl p-10 text-center text-slate-400">Create a job advertisement with its posts first. <Link to="/advertisements" className="text-brand-300 underline">Advertisements</Link></div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-500 via-indigo-500 to-purple-500 grid place-items-center shadow-lg shadow-brand-500/30"><Sparkles className="w-6 h-6 text-white" /></div>
        <div>
          <h1 className="text-2xl font-extrabold leading-tight">AI Assistant</h1>
          <p className="text-sm text-slate-400">Ask about candidates for <span className="text-brand-300 font-medium">{job.title}</span>. Answers use only your data.{cands.length > MAX_CANDIDATES && <span className="text-slate-500"> Sees the top {MAX_CANDIDATES} of {cands.length} by score.</span>}</p>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_310px]">
        {/* chat */}
        <section
          className="rounded-3xl border border-slate-700/70 bg-gradient-to-b from-slate-900/70 to-slate-900/30 backdrop-blur flex flex-col h-[74vh] relative overflow-hidden shadow-xl"
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => { e.preventDefault(); setDrag(false); attach(e.dataTransfer.files); }}
        >
          {drag && <div className="absolute inset-0 z-10 bg-brand-500/20 border-2 border-dashed border-brand-400 rounded-3xl grid place-items-center text-brand-100 font-semibold">Drop files to attach</div>}
          <div className="flex justify-between items-center px-5 py-3 border-b border-slate-800/80">
            <div className="flex items-center gap-2 text-sm font-semibold"><span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />NDMA HR Assistant</div>
            <button onClick={() => { setMsgs([]); setFiles([]); }} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800/80 border border-slate-700 hover:border-slate-500">New chat</button>
          </div>

          <div ref={scroller} className="flex-1 overflow-auto px-5 py-5 space-y-5">
            {!msgs.length && (
              <div className="h-full flex flex-col items-center justify-center text-center gap-5">
                <div className="w-16 h-16 rounded-3xl bg-gradient-to-br from-brand-500/30 to-purple-500/30 border border-brand-500/30 grid place-items-center"><Bot className="w-8 h-8 text-brand-300" /></div>
                <div><div className="text-lg font-bold">How can I help with your hiring?</div><div className="text-sm text-slate-400">Try one of these, or ask your own question.</div></div>
                <div className="grid sm:grid-cols-3 gap-2 w-full max-w-2xl">
                  {QUICK.map((g) => (
                    <button key={g.group} onClick={() => send(g.prompts[0])} className="text-left rounded-2xl border border-slate-700 bg-slate-900/50 hover:border-brand-500 p-3 transition">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2 py-0.5 rounded-full ${g.tone}`}><g.icon className="w-3 h-3" />{g.group}</span>
                      <div className="text-xs text-slate-300 mt-2 leading-snug">{g.prompts[0]}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {msgs.map((m, i) => (
              <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'flex-row-reverse' : ''}`}>
                <div className={`w-8 h-8 rounded-xl shrink-0 grid place-items-center ${m.role === 'user' ? 'bg-slate-700' : 'bg-gradient-to-br from-brand-500 to-purple-500'}`}>
                  {m.role === 'user' ? <User className="w-4 h-4 text-slate-200" /> : <Bot className="w-4 h-4 text-white" />}
                </div>
                <div className={`max-w-[86%] ${m.role === 'user' ? 'items-end' : ''} flex flex-col gap-1`}>
                  <div className={`rounded-2xl px-4 py-3 ${m.role === 'user' ? 'bg-gradient-to-br from-brand-600 to-indigo-600 text-white text-sm rounded-tr-md shadow-lg shadow-brand-600/20' : m.error ? 'bg-rose-500/10 border border-rose-500/30 text-rose-200 text-sm rounded-tl-md' : 'bg-slate-800/60 border border-slate-700/80 rounded-tl-md'}`}>
                    {m.role === 'user' || m.error ? m.content : <Reply text={m.content} byId={byId} onOpen={setOpenId} />}
                  </div>
                  <div className={`flex items-center gap-2 text-[10px] text-slate-500 px-1 ${m.role === 'user' ? 'justify-end' : ''}`}>
                    {time(m.at)}
                    {m.role === 'assistant' && !m.error && (
                      <button onClick={() => copy(i, m.content)} className="inline-flex items-center gap-1 hover:text-slate-300">{copied === i ? <><Check className="w-3 h-3 text-emerald-400" />Copied</> : <><Copy className="w-3 h-3" />Copy</>}</button>
                    )}
                  </div>
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex gap-3">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-brand-500 to-purple-500 grid place-items-center"><Bot className="w-4 h-4 text-white" /></div>
                <div className="rounded-2xl rounded-tl-md bg-slate-800/60 border border-slate-700/80 px-4 py-2"><Typing /></div>
              </div>
            )}
          </div>

          {files.length > 0 && (
            <div className="px-5 pb-2 flex flex-wrap gap-2">
              {files.map((f, i) => <span key={i} className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700"><Paperclip className="w-3 h-3" />{f.name}<button onClick={() => setFiles((p) => p.filter((_, k) => k !== i))} className="text-slate-400 hover:text-white"><X className="w-3 h-3" /></button></span>)}
            </div>
          )}

          <div className="p-4 pt-2">
            <div className="flex items-end gap-2 rounded-2xl border border-slate-700 bg-slate-950/60 focus-within:border-brand-500 transition px-2 py-2">
              <button onClick={() => fileInput.current?.click()} title="Attach PDF, DOCX or TXT" className="w-9 h-9 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 grid place-items-center shrink-0"><Paperclip className="w-4 h-4" /></button>
              <input ref={fileInput} type="file" hidden multiple accept=".pdf,.docx,.txt" onChange={(e) => { if (e.target.files) attach(e.target.files); e.target.value = ''; }} />
              {SR && <button onClick={toggleVoice} title="Voice dictation" className={`w-9 h-9 rounded-xl grid place-items-center shrink-0 ${listening ? 'bg-rose-600 text-white animate-pulse' : 'text-slate-400 hover:text-white hover:bg-slate-800'}`}><Mic className="w-4 h-4" /></button>}
              <textarea
                ref={area}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onInput={(e) => { const t = e.currentTarget; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; }}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder="Ask about your candidates…"
                className="flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder-slate-500 max-h-36"
              />
              <button onClick={() => send()} disabled={busy || !input.trim()} className="h-9 px-4 rounded-xl bg-gradient-to-br from-brand-500 to-indigo-600 text-white text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 shadow-lg shadow-brand-600/30">Send <SendHorizontal className="w-4 h-4" /></button>
            </div>
            <div className="text-[10px] text-slate-500 mt-1.5 px-1">Enter to send · Shift+Enter for a new line · AI can make mistakes — verify before deciding.</div>
          </div>
        </section>

        {/* rail */}
        <aside className="space-y-4">
          <section className="rounded-3xl border border-slate-700/70 bg-gradient-to-br from-brand-900/40 to-slate-900/40 p-4">
            <div className="text-[10px] font-bold tracking-wider text-brand-300 mb-1">ACTIVE JOB</div>
            <div className="text-sm font-semibold mb-3 leading-snug">{job.title}</div>
            <div className="grid grid-cols-3 gap-2 text-center">
              {[['CVs', cands.length, 'text-sky-300'], ['Short', shortCount, 'text-emerald-300'], ['Avg', avg, 'text-amber-300']].map(([l, v, c]) => (
                <div key={l as string} className="rounded-xl bg-slate-950/50 border border-slate-800 py-2.5"><div className={`text-xl font-extrabold ${c}`}>{v}</div><div className="text-[10px] text-slate-400">{l}</div></div>
              ))}
            </div>
          </section>
          {QUICK.map((g) => (
            <section key={g.group} className="rounded-3xl border border-slate-700/70 bg-slate-900/40 p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300"><span className={`w-6 h-6 rounded-lg grid place-items-center ${g.tone}`}><g.icon className="w-3.5 h-3.5" /></span>{g.group}</div>
              {g.prompts.map((p) => (
                <button key={p} disabled={busy} onClick={() => send(p)} className="w-full group flex items-center justify-between gap-2 text-left text-xs px-3 py-2.5 rounded-xl bg-slate-950/40 border border-slate-800 hover:border-brand-500 hover:bg-brand-500/5 disabled:opacity-50 transition">
                  <span>{p}</span><ChevronRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-brand-300 shrink-0" />
                </button>
              ))}
            </section>
          ))}
        </aside>
      </div>
      {openId && <CandidateModal jobId={job.id} candId={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
};
