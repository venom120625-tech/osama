import React from 'react';
import { Brand } from './Brand';

export const inputCls = 'w-full rounded-xl bg-slate-900/80 border border-slate-600/70 px-4 py-3 text-sm text-slate-100 placeholder-slate-400 focus:outline-none focus:border-emerald-400';

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="block text-xs font-semibold text-slate-200 space-y-1.5"><span>{label}</span>{children}</label>
);

/** Simple, centred sign-in / sign-up layout for the candidate application portal; background: a full-page image behind it. */
export const AuthShell: React.FC<{ title: string; subtitle: string; background?: string; eyebrow?: React.ReactNode; children: React.ReactNode }> = ({ title, subtitle, background, eyebrow, children }) => (
  <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center px-4 py-10">
    {background && (
      <div aria-hidden className="fixed inset-0 bg-cover bg-center" style={{ backgroundImage: `url(${background})` }}>
        {/* darkened so the form stays readable */}
        <div className="absolute inset-0 bg-slate-950/65" />
      </div>
    )}
    <div className="relative w-full flex flex-col items-center">
      <Brand className="mb-8" size={72} nameClass="text-2xl sm:text-3xl text-white drop-shadow" />
      <div className="w-full max-w-md rounded-2xl p-6 sm:p-8 bg-slate-900/80 backdrop-blur-md border border-slate-800 shadow-xl">
        {eyebrow}
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <p className="text-sm text-slate-400 mt-1 mb-6">{subtitle}</p>
        {children}
      </div>
      <p className="text-xs text-slate-400 mt-6 text-center">© {new Date().getFullYear()} National Disaster Management Authority, Government of Pakistan</p>
    </div>
  </div>
);
