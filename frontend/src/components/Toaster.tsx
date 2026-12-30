import React, { useEffect, useState } from 'react';

interface Toast { id: number; msg: string; kind: 'ok' | 'warn' | 'err' }

export const Toaster: React.FC = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => {
    const h = (e: Event) => {
      const { msg, kind } = (e as CustomEvent).detail;
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, msg, kind }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
    };
    window.addEventListener('tl-toast', h);
    return () => window.removeEventListener('tl-toast', h);
  }, []);
  const color = { ok: 'border-emerald-500/50 text-emerald-300', warn: 'border-amber-500/50 text-amber-300', err: 'border-rose-500/50 text-rose-300' };
  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] space-y-2 w-max max-w-[92vw] pointer-events-none">
      {toasts.map((t) => (
        <div key={t.id} className={`glass-panel rounded-xl border px-4 py-2.5 text-sm shadow-lg text-center ${color[t.kind]}`}>{t.msg}</div>
      ))}
    </div>
  );
};
