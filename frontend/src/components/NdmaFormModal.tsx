import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, Minus, Plus, X } from 'lucide-react';
import { formFromParsed } from '../lib/applicantForm';
import { exportWord, printElement } from '../lib/exportDoc';
import type { Candidate, Job } from '../lib/types';
import { NdmaFormSheet } from './NdmaFormSheet';

const PAGE_W = 794; // A4 width at 96 dpi: the form is drawn at paper size and shown zoomed
const DEFAULT_ZOOM = 0.9;
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 2.5;

/**
 * HR view of the official application form, full window: the applicant's own submission when there is one, otherwise
 * built from the CV. Opens at 90%; zoom buttons, and Full screen hides the browser's own bars too.
 */
export const NdmaFormModal: React.FC<{ job: Job; cands: Candidate[]; onClose: () => void }> = ({ job, cands, onClose }) => {
  const ref = useRef<HTMLDivElement>(null); // the forms themselves: printed and exported without the zoom
  const shell = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [full, setFull] = useState(false);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && !document.fullscreenElement && onClose();
    const fs = () => setFull(!!document.fullscreenElement);
    window.addEventListener('keydown', h);
    document.addEventListener('fullscreenchange', fs);
    document.body.style.overflow = 'hidden'; // only the form scrolls
    return () => {
      window.removeEventListener('keydown', h);
      document.removeEventListener('fullscreenchange', fs);
      document.body.style.overflow = '';
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [onClose]);

  const step = (d: number) => setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round((z + d) * 10) / 10)));
  const toggleFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void shell.current?.requestFullscreen?.().catch(() => undefined);
  };
  const who = cands.length === 1 ? cands[0].parsed.name || 'Applicant' : `${cands.length} candidates`;
  const btn = 'h-9 px-3 rounded-lg text-sm bg-slate-800 border border-slate-700 hover:bg-slate-700 inline-flex items-center gap-1.5 disabled:opacity-40';

  // rendered on <body>: opened from inside the candidate pop-up, whose blur effect would otherwise confine a fixed layer to it
  return createPortal(
    // clicks stay here: React passes them up to the candidate pop-up, whose backdrop click closes it
    <div ref={shell} role="dialog" aria-modal="true" aria-label={`NDMA application form: ${who}`} onClick={(e) => e.stopPropagation()} className="fixed inset-0 z-[60] bg-slate-950 flex flex-col">
      <div className="no-print shrink-0 border-b border-slate-800 bg-slate-900/95 px-3 sm:px-5 py-2.5 flex flex-wrap items-center gap-2">
        <div className="min-w-0 mr-auto">
          <div className="text-sm font-bold text-slate-100 truncate">NDMA Application Form · {who}</div>
          <div className="text-xs text-slate-400 truncate">{job.title}</div>
        </div>
        <div className="flex items-center gap-1" aria-label="Zoom">
          <button onClick={() => step(-0.1)} disabled={zoom <= MIN_ZOOM} title="Zoom out" className={btn}><Minus className="w-4 h-4" /></button>
          <button onClick={() => setZoom(DEFAULT_ZOOM)} title="Reset to 90%" className={`${btn} w-[4.5rem] justify-center tabular-nums`}>{Math.round(zoom * 100)}%</button>
          <button onClick={() => step(0.1)} disabled={zoom >= MAX_ZOOM} title="Zoom in" className={btn}><Plus className="w-4 h-4" /></button>
        </div>
        <button onClick={toggleFull} title={full ? 'Exit full screen' : 'Full screen'} className={btn}>
          {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}<span className="hidden sm:inline">{full ? 'Exit full screen' : 'Full screen'}</span>
        </button>
        <button onClick={() => printElement(ref.current)} className="btn-primary h-9 px-4 rounded-lg text-sm">🖨 Print / Save PDF</button>
        <button onClick={() => exportWord(ref.current?.innerHTML || '', `NDMA_Form_${cands.length === 1 ? cands[0].parsed.name : 'candidates'}`)} className={btn}>⬇ Word</button>
        <button onClick={onClose} title="Close (Esc)" className={btn}><X className="w-4 h-4" /><span className="hidden sm:inline">Close</span></button>
      </div>

      <div className="flex-1 overflow-auto py-6">
        <div style={{ zoom, width: PAGE_W, margin: '0 auto' }}>
          <div ref={ref} className="print-area">
            {cands.map((c) => (
              <div key={c.id} className="print-page" style={{ background: '#fff', borderRadius: 6, marginBottom: 16, overflow: 'hidden', boxShadow: '0 10px 40px rgba(0,0,0,.5)' }}>
                <NdmaFormSheet post={job.title} form={c.form || formFromParsed(c.parsed)} photo={c.photo} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
