import { useCallback, useEffect, useState } from 'react';
import { http } from './http';

/** A wing of the organisation; each Executive Director account and each post belongs to one. */
export interface Wing { id: number; name: string; user_count: number; post_count: number }

/** Designations of staff accounts (the server accepts the same list). */
export const DESIGNATIONS = ['Executive Director', 'Senior Manager', 'Manager', 'Deputy Manager', 'Assistant Manager'];

export const Wings = {
  list: () => http<Wing[]>('/api/wings'),
  create: (name: string) => http<Wing>('/api/wings', { method: 'POST', body: { name } }),
  rename: (id: number, name: string) => http(`/api/wings/${id}`, { method: 'PUT', body: { name } }),
  remove: (id: number) => http(`/api/wings/${id}`, { method: 'DELETE' }),
};

/** The wings, loaded when the component mounts; call reload() after changing them. */
export function useWings() {
  const [wings, setWings] = useState<Wing[]>([]);
  const reload = useCallback(() => Wings.list().then(setWings).catch(() => setWings([])), []);
  useEffect(() => { void reload(); }, [reload]);
  const wingName = useCallback((id?: number | null) => wings.find((w) => w.id === id)?.name, [wings]);
  return { wings, reload, wingName };
}
