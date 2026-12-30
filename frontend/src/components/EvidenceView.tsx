import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Crosshair, Info } from 'lucide-react';
import { EV_COLOR, EV_LABEL, EV_ORDER, segment, type EvCriterion, type EvItem, type EvKey, type Piece, type Rule } from '../lib/evidence';

// Shows where in a CV each part of the screening score came from: marked words, a colour legend you can switch on and
// off, and previous / next buttons that walk through the marks.

export interface Focus { key: EvKey; /** only these marks (rule terms); none: every mark of the criterion */ marks?: string[]; n: number }

const SEP = '\u0002', PAIR = '\u0001';

export function markStyle(h: Rule): React.CSSProperties {
  const c = EV_COLOR[h.key];
  // universities stand out: bold, and a stronger fill (top-ranked ones are solid, merely recognised ones dashed)
  const uni = h.key === 'university';
  // bold is for universities only: every other mark keeps normal weight, even inside the CV's own bold headings
  const base = { '--ev-c': c, borderRadius: 3, padding: '0 1px', color: 'inherit', fontWeight: uni ? 700 : 400 } as React.CSSProperties;
  switch (h.kind) {
    case 'related': return { ...base, background: `${c}${uni ? '30' : '14'}`, borderBottom: `2px dashed ${c}` };
    case 'approx': return { ...base, background: `${c}14`, textDecoration: `underline wavy ${c}`, textUnderlineOffset: 3 };
    case 'quote': return { ...base, background: `${c}30`, outline: `2px solid ${c}` };
    default: return { ...base, background: `${c}${uni ? '55' : '38'}`, borderBottom: `2px solid ${c}` };
  }
}

/** The style of a marked piece: its leading criterion's colour, and bold whenever a university is among its causes. */
const pieceStyle = (hits: Rule[]): React.CSSProperties => ({ ...markStyle(hits[0]), ...(hits.some((h) => h.key === 'university') ? { fontWeight: 700 } : {}) });

const KIND_NOTE: Record<Rule['kind'], string> = {
  exact: 'found as written',
  related: 'counted, but not the wanted term itself (adjacent skill, or a role not relevant to the post)',
  approx: 'a similar word one letter away — check it is really the same thing',
  quote: 'quoted by the AI evaluation',
};

function markTitle(hits: Rule[]): string {
  return hits.map((h) => `${EV_LABEL[h.key]}: ${h.term.length > 60 ? h.term.slice(0, 57) + '…' : h.term} — ${h.note || KIND_NOTE[h.kind]}`).join('\n');
}
const markData = (hits: Rule[]) => hits.map((h) => `${h.key}${PAIR}${h.term}`).join(SEP);

const piecesToNodes = (pieces: Piece[]) => pieces.map((p, i) => (p.hits.length
  ? <mark key={i} className="ev" style={pieceStyle(p.hits)} title={markTitle(p.hits)} data-hits={markData(p.hits)}>{p.text}</mark>
  : <React.Fragment key={i}>{p.text}</React.Fragment>));

/** Text with its evidence marked. */
export const Marked: React.FC<{ text: string; rules: Rule[]; active: ReadonlySet<EvKey> }> = React.memo(({ text, rules, active }) => {
  const pieces = useMemo(() => (active.size && rules.length ? segment(text, rules, active) : [{ text, hits: [] as Rule[] }]), [text, rules, active]);
  return <>{piecesToNodes(pieces)}</>;
});
Marked.displayName = 'Marked';

const cssText = (s: React.CSSProperties) => Object.entries(s).map(([k, v]) => `${k.startsWith('--') ? k : k.replace(/[A-Z]/g, (m) => '-' + m.toLowerCase())}:${typeof v === 'number' ? v + 'px' : v}`).join(';');

/** The same marking for the HTML of a converted Word file. Words split across formatting runs are not matched. */
export function markHtml(html: string, rules: Rule[], active: ReadonlySet<EvKey>): string {
  if (!active.size || !rules.length) return html;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) nodes.push(n as Text);
  for (const node of nodes) {
    const pieces = segment(node.data, rules, active);
    if (pieces.every((p) => !p.hits.length)) continue;
    const frag = doc.createDocumentFragment();
    for (const p of pieces) {
      if (!p.hits.length) { frag.append(p.text); continue; }
      const m = doc.createElement('mark');
      m.className = 'ev';
      m.setAttribute('style', cssText(pieceStyle(p.hits)));
      m.setAttribute('title', markTitle(p.hits));
      m.setAttribute('data-hits', markData(p.hits));
      m.textContent = p.text;
      frag.append(m);
    }
    node.replaceWith(frag);
  }
  return doc.body.innerHTML;
}

const fits = (el: HTMLElement, f: Focus | null) => {
  if (!f) return true;
  const hits = (el.dataset.hits || '').split(SEP);
  return hits.some((h) => { const [k, t] = h.split(PAIR); return k === f.key && (!f.marks || f.marks.includes(t)); });
};

/** Scroll only the CV's own scroll box, so the whole dialog does not jump around. */
function scrollIntoBox(mark: HTMLElement, root: HTMLElement) {
  let box: HTMLElement | null = mark.parentElement;
  while (box && box !== root.parentElement) {
    const oy = getComputedStyle(box).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && box.scrollHeight > box.clientHeight) break;
    box = box.parentElement;
  }
  if (!box || box === root.parentElement) return;
  const m = mark.getBoundingClientRect(), b = box.getBoundingClientRect();
  box.scrollTop += m.top - b.top - box.clientHeight / 2 + m.height / 2;
}

const SAMPLES: { label: string; style: React.CSSProperties; tip: string }[] = [
  { label: 'as written', style: { background: '#94a3b838', borderBottom: '2px solid #94a3b8' }, tip: KIND_NOTE.exact },
  { label: 'adjacent / not relevant', style: { background: '#94a3b814', borderBottom: '2px dashed #94a3b8' }, tip: KIND_NOTE.related },
  { label: 'similar word', style: { textDecoration: 'underline wavy #94a3b8', textUnderlineOffset: 3 }, tip: KIND_NOTE.approx },
];

export const EvidenceToolbar: React.FC<{
  counts: Record<EvKey, number>;
  hasAi: boolean;
  active: ReadonlySet<EvKey>;
  onActive: (s: Set<EvKey>) => void;
  focus: Focus | null;
  onClearFocus: () => void;
  viewerRef: React.RefObject<HTMLElement>;
  /** changes whenever the viewer shows something else (another view, other rules), so the mark count is re-read */
  viewKey: string;
}> = ({ counts, hasAi, active, onActive, focus, onClearFocus, viewerRef, viewKey }) => {
  const [cur, setCur] = useState(0);
  const [total, setTotal] = useState(0);
  const keys = EV_ORDER.filter((k) => k !== 'ai' || hasAi);

  const marks = useCallback(() => Array.from(viewerRef.current?.querySelectorAll<HTMLElement>('mark.ev') ?? []).filter((m) => fits(m, focus)), [viewerRef, focus]);
  const go = useCallback((i: number) => {
    const list = marks();
    viewerRef.current?.querySelectorAll('.ev-current').forEach((m) => m.classList.remove('ev-current'));
    if (!list.length || !viewerRef.current) { setTotal(list.length); return; }
    const k = ((i % list.length) + list.length) % list.length;
    list[k].classList.add('ev-current');
    scrollIntoBox(list[k], viewerRef.current);
    setCur(k); setTotal(list.length);
  }, [marks, viewerRef]);

  // after the viewer has drawn: count the marks and, when asked to show something, scroll to its first mark
  useEffect(() => {
    const t = setTimeout(() => { if (focus) go(0); else { setTotal(marks().length); setCur(0); } }, 0);
    return () => clearTimeout(t);
  }, [focus, active, viewKey, go, marks]);

  const toggle = (k: EvKey) => { const n = new Set(active); if (n.has(k)) n.delete(k); else n.add(k); onActive(n); };
  return (
    <div className="space-y-2 rounded-xl border border-slate-700 bg-slate-900/60 p-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">Highlight</span>
        {keys.map((k) => {
          const on = active.has(k);
          return (
            <button key={k} onClick={() => toggle(k)} title={on ? `Hide ${EV_LABEL[k]}` : `Show ${EV_LABEL[k]}`}
              className="text-[11px] px-2.5 py-1 rounded-full border flex items-center gap-1.5 transition-colors"
              style={on ? { borderColor: EV_COLOR[k], background: `${EV_COLOR[k]}26`, color: '#e2e8f0' } : { borderColor: '#334155', color: '#64748b' }}>
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: on ? EV_COLOR[k] : '#475569' }} />
              {EV_LABEL[k]} <b className="tabular-nums">{counts[k]}</b>
            </button>
          );
        })}
        <button onClick={() => onActive(new Set(keys))} className="text-[11px] text-brand-300 underline ml-1">All</button>
        <button onClick={() => onActive(new Set())} className="text-[11px] text-slate-400 underline">None</button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
        {focus && (
          <span className="inline-flex items-center gap-1 rounded-full border border-slate-600 px-2 py-0.5 text-slate-200">
            <Crosshair className="w-3 h-3" /> Showing {focus.marks?.length ? <b title={focus.marks.join(', ')}>{focus.marks.length > 2 ? `${focus.marks.length} ${EV_LABEL[focus.key].toLowerCase()}` : focus.marks.join(', ')}</b> : <b>{EV_LABEL[focus.key]}</b>}
            <button onClick={onClearFocus} title="Show every highlighted mark again" className="ml-1 text-slate-400 hover:text-white">×</button>
          </span>
        )}
        <span className="inline-flex items-center gap-1">
          <button onClick={() => go(cur - 1)} disabled={!total} title="Previous mark" className="w-6 h-6 rounded-md border border-slate-700 grid place-items-center disabled:opacity-30 hover:border-brand-500"><ChevronLeft className="w-3.5 h-3.5" /></button>
          <span className="tabular-nums min-w-[44px] text-center text-slate-300">{total ? `${cur + 1} / ${total}` : 'no marks'}</span>
          <button onClick={() => go(cur + 1)} disabled={!total} title="Next mark" className="w-6 h-6 rounded-md border border-slate-700 grid place-items-center disabled:opacity-30 hover:border-brand-500"><ChevronRight className="w-3.5 h-3.5" /></button>
        </span>
        <span className="inline-flex items-center gap-2 ml-auto">
          <Info className="w-3 h-3" />
          {SAMPLES.map((s) => <span key={s.label} title={s.tip} className="inline-flex items-center gap-1"><span style={{ ...s.style, padding: '0 6px', borderRadius: 3 }}>Ab</span>{s.label}</span>)}
        </span>
      </div>
    </div>
  );
};

const STATUS_ICON: Record<EvItem['status'], string> = { found: '✓', related: '≈', approx: '≈', missing: '✗', info: '•' };
const chipCls = (s: EvItem['status']) => ({
  found: 'text-emerald-200', related: 'text-amber-200 border-dashed', approx: 'text-amber-200 border-dashed', missing: 'border-rose-500/40 bg-rose-500/10 text-rose-300', info: 'border-slate-600 text-slate-300',
}[s]);

/** How one criterion was worked out, and what in the CV it was based on. Every item with a count jumps to its marks. */
export const EvidenceDetail: React.FC<{ crit: EvCriterion; onJump: (marks?: string[], key?: EvKey) => void }> = ({ crit, onJump }) => {
  const color = EV_COLOR[crit.key];
  const total = crit.items.reduce((n, i) => n + i.count, 0);
  const jumpable = (i: EvItem) => i.count > 0 && i.marks.length > 0;
  return (
    <div className="mt-2 rounded-lg border border-slate-700 bg-slate-900/50 p-3 space-y-2.5" style={{ borderLeft: `3px solid ${color}` }}>
      <p className="text-xs text-slate-200 leading-relaxed"><b className="text-slate-100">How it was worked out:</b> {crit.basis}</p>
      {crit.edited && <p className="text-[11px] text-amber-300">✎ This score was edited by hand. The automatic score for this criterion was {crit.autoPct}%; what follows explains the automatic one.</p>}
      {crit.layout === 'chips' && crit.items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {crit.items.map((i) => (
            <button key={i.term} disabled={!jumpable(i)} onClick={() => onJump(i.marks, i.key)}
              title={jumpable(i) ? `Show “${i.term}” in the CV${i.detail ? ` — ${i.detail}` : ''}` : i.status === 'missing' ? 'Not found in the CV' : i.detail}
              className={`text-[11px] px-2.5 py-1 rounded-full border enabled:hover:brightness-125 disabled:cursor-default ${chipCls(i.status)}`}
              style={i.status === 'found' ? { borderColor: `${color}88`, background: `${color}1f` } : i.status === 'related' || i.status === 'approx' ? { borderColor: `${color}88` } : undefined}>
              {STATUS_ICON[i.status]} {i.term}{i.status === 'related' && i.detail ? <span className="opacity-80"> ({i.detail.replace(' (counts half)', '')})</span> : null}{i.status === 'approx' && <span className="opacity-80"> (similar word)</span>}
              {i.count > 0 && <b className="ml-1 tabular-nums opacity-80">×{i.count}</b>}
            </button>
          ))}
        </div>
      )}
      {crit.layout === 'rows' && crit.items.length > 0 && (
        <div className="rounded-lg border border-slate-800 divide-y divide-slate-800 max-h-56 overflow-y-auto">
          {crit.items.map((i, n) => (
            <div key={n} className="flex items-start gap-2 px-3 py-1.5 text-xs">
              <span className={`mt-0.5 font-bold ${i.status === 'found' ? 'text-emerald-300' : i.status === 'missing' ? 'text-rose-300' : i.status === 'related' ? 'text-amber-300' : 'text-slate-400'}`}>{STATUS_ICON[i.status]}</span>
              <div className="min-w-0 flex-1"><div className="font-semibold break-words">{i.term}</div>{i.detail && <div className="text-slate-400 break-words">{i.detail}</div>}</div>
              {jumpable(i) && <button onClick={() => onJump(i.marks, i.key)} className="shrink-0 text-[11px] text-brand-300 underline">show in CV</button>}
            </div>
          ))}
        </div>
      )}
      {crit.items.some((i) => i.status === 'approx') && <p className="text-[11px] text-amber-300">≈ “similar word” means the CV has a word one letter away from the term, not the term itself — open it in the CV and check it is really the same thing.</p>}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">{total ? `${total} place${total === 1 ? '' : 's'} marked in the CV` : 'Nothing of this criterion to mark in the CV'}</span>
        {total > 0 && <button onClick={() => onJump(undefined)} className="text-xs px-3 py-1 rounded-lg border border-slate-600 hover:border-brand-500 flex items-center gap-1.5"><Crosshair className="w-3.5 h-3.5" /> Show all in CV</button>}
      </div>
    </div>
  );
};
