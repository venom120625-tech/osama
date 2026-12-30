import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { parseFile } from '../lib/extract';
import { activeJob, addCandidate, findDuplicate, getState, pushToast, useStore } from '../lib/store';

const MAX_FILES = 100;
const OK = /\.(pdf|docx|txt)$/i;
const MAX_STORED_FILE = 4 * 1024 * 1024; // keep the original-file capture well under serverless request-body limits

const readAsDataUrl = (f: File): Promise<string> => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result as string);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(f);
});

async function readEntry(entry: any, out: File[]): Promise<void> {
  if (entry.isFile) {
    const f: File = await new Promise((res, rej) => entry.file(res, rej));
    out.push(f);
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    // readEntries returns batches; loop until empty
    for (;;) {
      const batch: any[] = await new Promise((res, rej) => reader.readEntries(res, rej));
      if (!batch.length) break;
      for (const e of batch) await readEntry(e, out);
    }
  }
}

export const CvUploadPage: React.FC = () => {
  const store = useStore();
  const job = activeJob(store);
  const [referred, setReferred] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [log, setLog] = useState<{ ok: boolean | null; text: string }[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);

  if (!job) {
    return (
      <div className="glass-card rounded-2xl p-10 text-center">
        <p className="text-4xl mb-3">📤</p>
        <h2 className="text-xl font-bold mb-2">Create a post first</h2>
        <p className="text-slate-400 mb-5">CVs are scored against the active post of a job advertisement.</p>
        <Link to="/advertisements" className="btn-primary inline-block px-5 py-2.5 rounded-xl text-sm font-semibold">Go to Advertisements</Link>
      </div>
    );
  }

  const process = async (all: File[]) => {
    let files = all.filter((f) => OK.test(f.name));
    const skipped = all.length - files.length;
    if (files.length > MAX_FILES) {
      pushToast(`Only the first ${MAX_FILES} files will be processed`, 'warn');
      files = files.slice(0, MAX_FILES);
    }
    if (!files.length) return pushToast('No PDF/DOCX/TXT files found', 'warn');
    setBusy(true);
    setLog(skipped ? [{ ok: null, text: `Ignored ${skipped} unsupported file(s)` }] : []);
    setProgress({ done: 0, total: files.length });
    let added = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      try {
        const { text, parsed } = await parseFile(f, 12000);
        const current = getState().jobs.find((j) => j.id === job.id)!;
        const dup = findDuplicate(current, parsed);
        if (dup) {
          setLog((l) => [...l, { ok: null, text: `${f.name} — skipped, duplicate of ${dup.parsed.name}` }]);
        } else {
          const cvFile = f.size <= MAX_STORED_FILE ? await readAsDataUrl(f).catch(() => undefined) : undefined;
          const c = addCandidate(job.id, f.name, text, parsed, referred.trim(), cvFile);
          added++;
          setLog((l) => [...l, { ok: true, text: `${f.name} — ${parsed.name} scored ${c?.result.total}/100` }]);
        }
      } catch (e: any) {
        setLog((l) => [...l, { ok: false, text: `${f.name} — ${e.message || 'error'}` }]);
      }
      setProgress({ done: i + 1, total: files.length });
    }
    setBusy(false);
    pushToast(`${added} CV(s) added to ${job.title}`);
  };

  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const items = Array.from(e.dataTransfer.items || []);
    const entries = items.map((i) => (i as any).webkitGetAsEntry?.()).filter(Boolean);
    const out: File[] = [];
    if (entries.length) for (const en of entries) await readEntry(en, out);
    else out.push(...Array.from(e.dataTransfer.files));
    process(out);
  };

  const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-2xl font-extrabold">Upload CVs</h1>
        <p className="text-sm text-slate-400">Scoring against <span className="text-brand-300 font-semibold">{job.title}</span>. Parsing happens in your browser — nothing is uploaded.</p>
      </div>

      <label className="block text-xs font-semibold">Referred / Recommended By (optional, applies to this batch)
        <input value={referred} onChange={(e) => setReferred(e.target.value)} className="w-full mt-1 rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm" />
      </label>

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={onDrop}
        className={`rounded-2xl border-2 border-dashed p-10 text-center transition ${drag ? 'border-brand-400 bg-brand-500/10' : 'border-slate-700 glass-card'}`}
      >
        <p className="text-4xl mb-2">📄</p>
        <p className="font-semibold mb-1">Drag & drop CVs or whole folders here</p>
        <p className="text-xs text-slate-400 mb-4">PDF, DOCX or TXT · up to {MAX_FILES} files · 12s per file</p>
        <div className="flex justify-center gap-3">
          <button disabled={busy} onClick={() => fileInput.current?.click()} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold disabled:opacity-50">Browse Files</button>
          <button disabled={busy} onClick={() => dirInput.current?.click()} className="px-4 py-2 rounded-xl text-sm bg-slate-800 border border-slate-700 disabled:opacity-50">📁 Select Folder</button>
        </div>
        <input ref={fileInput} type="file" multiple accept=".pdf,.docx,.txt" hidden onChange={(e) => { process(Array.from(e.target.files || [])); e.target.value = ''; }} />
        <input ref={dirInput} type="file" multiple hidden {...({ webkitdirectory: '' } as any)} onChange={(e) => { process(Array.from(e.target.files || [])); e.target.value = ''; }} />
      </div>

      {progress.total > 0 && (
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <div className="flex justify-between text-xs"><span>{progress.done} / {progress.total}</span><span>{pct}%</span></div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-brand-500 transition-all" style={{ width: pct + '%' }} /></div>
          <ul className="max-h-64 overflow-auto text-xs space-y-1">
            {log.map((l, i) => (
              <li key={i} className={l.ok === true ? 'text-emerald-400' : l.ok === false ? 'text-rose-400' : 'text-amber-300'}>
                {l.ok === true ? '✓' : l.ok === false ? '✗' : '↷'} {l.text}
              </li>
            ))}
          </ul>
          {!busy && <Link to="/candidates" className="inline-block text-xs text-brand-300 underline">View candidates →</Link>}
        </div>
      )}
    </div>
  );
};
