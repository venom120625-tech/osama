import React, { useEffect, useRef, useState } from 'react';
import { http } from '../lib/http';

// Google Identity Services: renders Google's own button and hands back a signed ID token ("credential").
const GSI_SRC = 'https://accounts.google.com/gsi/client';
let gsiLoad: Promise<void> | null = null;
let configLoad: Promise<string | null> | null = null;

const loadGsi = () =>
  (gsiLoad ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = GSI_SRC;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { gsiLoad = null; reject(new Error('Could not load Google sign-in')); };
    document.head.appendChild(s);
  }));

const loadClientId = () =>
  (configLoad ??= http<{ client_id: string | null }>('/api/auth/google/config', { auth: false })
    .then((r) => r.client_id)
    .catch(() => { configLoad = null; return null; }));

export const GoogleSignInButton: React.FC<{
  text?: 'signin_with' | 'signup_with' | 'continue_with';
  onCredential: (credential: string) => void;
  onError?: (message: string) => void;
}> = ({ text = 'continue_with', onCredential, onError }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;
  const errCb = useRef(onError);
  errCb.current = onError;

  useEffect(() => { loadClientId().then(setClientId); }, []);

  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    loadGsi()
      .then(() => {
        const g = (window as any).google?.accounts?.id;
        if (cancelled || !g || !ref.current) return;
        g.initialize({ client_id: clientId, callback: (r: { credential: string }) => cb.current(r.credential), ux_mode: 'popup' });
        g.renderButton(ref.current, { theme: 'filled_black', size: 'large', shape: 'pill', text, width: ref.current.offsetWidth || 320 });
      })
      .catch((e) => errCb.current?.(e.message));
    return () => { cancelled = true; };
  }, [clientId, text]);

  // Hidden entirely until the server says Google sign-in is configured.
  if (!clientId) return null;
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 text-xs text-slate-500"><span className="h-px flex-1 bg-slate-700" />or<span className="h-px flex-1 bg-slate-700" /></div>
      <div ref={ref} className="flex justify-center min-h-[44px]" />
    </div>
  );
};
