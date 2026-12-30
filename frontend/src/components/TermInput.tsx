import React, { useMemo, useRef, useState } from 'react';
import type { TermGroup } from '../lib/jdKeywords';

const split = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
const MAX_SHOWN = 40;

/**
 * A comma-separated list box with a pick-list: terms show as chips, the list offers the suggested terms (filtered as you
 * type, ones already chosen here or in `exclude` left out) and anything typed can still be added. The value stays one
 * comma-separated string, as the form stores it.
 */
export const TermInput: React.FC<{ value: string; onChange: (v: string) => void; groups: TermGroup[]; exclude?: string[]; placeholder?: string }> = ({ value, onChange, groups, exclude = [], placeholder }) => {
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const chosen = useMemo(() => split(value), [value]);
  const options = useMemo(() => {
    const taken = new Set([...chosen, ...exclude].map((t) => t.toLowerCase()));
    const q = draft.trim().toLowerCase();
    const out: { term: string; group: string }[] = [];
    for (const g of groups) {
      let shown = 0;
      for (const t of g.items) {
        if (taken.has(t.toLowerCase()) || (q && !t.toLowerCase().includes(q)) || shown >= MAX_SHOWN) continue;
        out.push({ term: t, group: g.label }); shown++;
      }
    }
    // a matching suggestion comes first, so Enter picks it (no typos); a term of your own is the last choice
    if (q && !out.some((o) => o.term.toLowerCase() === q) && !taken.has(q)) out.push({ term: draft.trim(), group: 'Add your own' });
    return out;
  }, [groups, chosen, exclude, draft]);
  const add = (t: string) => {
    const v = t.trim().replace(/\s+/g, ' ');
    if (v && !chosen.some((c) => c.toLowerCase() === v.toLowerCase())) onChange([...chosen, v].join(', '));
    setDraft(''); setHi(0);
  };
  const remove = (t: string) => onChange(chosen.filter((c) => c !== t).join(', '));
  const keyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((i) => Math.min(i + 1, options.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' || e.key === ',') {
      if (e.key === 'Enter') e.preventDefault(); // never submits the form
      if (e.key === ',') e.preventDefault();
      if (open && options[hi] && draft.trim()) add(options[hi].term);
      else if (draft.trim()) add(draft);
    } else if (e.key === 'Backspace' && !draft && chosen.length) remove(chosen[chosen.length - 1]);
    else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
  };
  let lastGroup = '';
  return (
    <div className="relative mt-1 font-normal">
      <div onClick={() => input.current?.focus()} className="flex flex-wrap gap-1.5 items-center rounded-lg bg-slate-900/80 border border-slate-700 px-2 py-1.5 min-h-[38px] cursor-text focus-within:border-brand-500">
        {chosen.map((t) => (
          <span key={t} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-0.5 rounded-full text-xs bg-brand-600/25 text-brand-100">
            {t}
            <button type="button" onClick={() => remove(t)} title="Remove" className="w-4 h-4 rounded-full grid place-items-center hover:bg-white/10">×</button>
          </span>
        ))}
        <input ref={input} value={draft} placeholder={chosen.length ? '' : placeholder} className="flex-1 min-w-[140px] bg-transparent text-sm py-0.5 focus:outline-none"
          onChange={(e) => { setDraft(e.target.value); setOpen(true); setHi(0); }} onFocus={() => setOpen(true)}
          onBlur={() => { setOpen(false); if (draft.trim()) add(draft); }} onKeyDown={keyDown} />
      </div>
      {open && options.length > 0 && (
        <ul className="absolute z-20 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950 shadow-xl py-1 text-sm">
          {options.map((o, i) => {
            const head = o.group !== lastGroup ? (lastGroup = o.group) : '';
            return (
              <React.Fragment key={o.group + o.term}>
                {head && <li className="px-3 pt-2 pb-1 text-[10px] uppercase tracking-wide text-slate-500 select-none">{head}</li>}
                <li onMouseDown={(e) => { e.preventDefault(); add(o.term); input.current?.focus(); }} onMouseEnter={() => setHi(i)}
                  className={`px-3 py-1.5 cursor-pointer ${i === hi ? 'bg-brand-600/30 text-white' : 'text-slate-200'}`}>
                  {o.group === 'Add your own' ? <>Add “{o.term}”</> : o.term}
                </li>
              </React.Fragment>
            );
          })}
        </ul>
      )}
    </div>
  );
};
