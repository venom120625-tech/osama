import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { syncApplications, type AppRow } from '../lib/appsync';
import { pushToast } from '../lib/store';

interface Ctx {
  rows: AppRow[];
  loaded: boolean;
  offline: boolean;
  newCount: number; // applications still at the "new" (unreviewed) stage, leaving out those that failed the degree check
  refresh: () => Promise<number>; // returns how many new candidates were imported
}

const AppsCtx = createContext<Ctx>({ rows: [], loaded: false, offline: false, newCount: 0, refresh: async () => 0 });
export const useApplications = () => useContext(AppsCtx);

const POLL_MS = 30000;

/** Polls the applicant portal for HR/admin users, imports new applications, and announces new arrivals. */
export const AppsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [rows, setRows] = useState<AppRow[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [offline, setOffline] = useState(false);
  const seen = useRef<Set<number> | null>(null);

  const show = useCallback((r: AppRow[]) => {
    setRows(r);
    setOffline(false);
    if (seen.current) {
      const fresh = r.filter((x) => !seen.current!.has(x.id));
      if (fresh.length === 1) pushToast(`📥 New application: ${fresh[0].full_name} → ${fresh[0].job_title}`);
      else if (fresh.length > 1) pushToast(`📥 ${fresh.length} new applications received`);
    }
    seen.current = new Set(r.map((x) => x.id));
    setLoaded(true);
  }, []);

  const refresh = useCallback(async () => {
    try {
      // the list shows as soon as it arrives; new applications are imported and scored after that
      const { rows: r, added } = await syncApplications(show);
      show(r);
      return added;
    } catch {
      setOffline(true);
      setLoaded(true);
      return 0;
    }
  }, [show]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, POLL_MS);
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => { clearInterval(t); window.removeEventListener('focus', onFocus); };
  }, [refresh]);

  const newCount = rows.filter((r) => r.status === 'new' && r.eligibility !== 'not_eligible').length;
  return <AppsCtx.Provider value={{ rows, loaded, offline, newCount, refresh }}>{children}</AppsCtx.Provider>;
};
