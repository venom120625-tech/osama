import React, { useEffect, useRef } from 'react';
import { formFromParsed } from '../lib/applicantForm';
import { exportWord, printElement } from '../lib/exportDoc';
import type { Candidate } from '../lib/types';
import { CvPreview } from './CvPreview';

/** HR view of the candidate's CV as a proper resume layout — printable and exportable, not just raw text. */
export const CvPreviewModal: React.FC<{ cands: Candidate[]; onClose: () => void }> = ({ cands, onClose }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[60] bg-black/70 overflow-auto p-4" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="max-w-3xl mx-auto my-4">
        <div className="no-print flex gap-2 justify-end mb-3">
          <button onClick={() => printElement(ref.current)} className="btn-primary px-4 py-2 rounded-lg text-sm">🖨 Print / Save PDF</button>
          <button onClick={() => exportWord(ref.current?.innerHTML || '', `CV_${cands.length === 1 ? cands[0].parsed.name : 'candidates'}`)} className="px-4 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700">⬇ Word</button>
          <button onClick={onClose} className="px-4 py-2 rounded-lg text-sm bg-slate-800 border border-slate-700">Close</button>
        </div>
        <div ref={ref} className="print-area">
          {cands.map((c) => (
            <div key={c.id} className="print-page" style={{ borderRadius: 6, marginBottom: 16, overflow: 'hidden' }}>
              <CvPreview form={c.form || formFromParsed(c.parsed)} photo={c.photo} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
