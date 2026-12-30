import React, { useCallback, useEffect, useState } from 'react';
import { ROLE_LABEL, useAuth, type AuthUser, type Role } from '../lib/auth';
import { http } from '../lib/http';
import { pushToast } from '../lib/store';
import { DESIGNATIONS, useWings, Wings, type Wing } from '../lib/wings';

const roleStyle: Record<Role, string> = {
  admin: 'bg-purple-500/15 text-purple-300',
  hr: 'bg-sky-500/15 text-sky-300',
  ed: 'bg-amber-500/15 text-amber-300',
  candidate: 'bg-slate-700/60 text-slate-300',
};
const ROLE_OPTIONS: [Role, string][] = [['hr', 'HR'], ['ed', 'Executive Director'], ['admin', 'Admin'], ['candidate', 'Candidate']];
const field = 'w-full rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-sm';
const cell = 'text-xs rounded-lg px-2 py-1 border border-slate-700 bg-slate-900/80 max-w-[11rem]';
const emptyForm = { full_name: '', email: '', password: '', role: 'hr' as Role, wing: '', designation: '' };

/** Wings of the organisation: each Executive Director belongs to one and sees only its posts. */
const WingsPanel: React.FC<{ wings: Wing[]; users: AuthUser[]; reload: () => void }> = ({ wings, users, reload }) => {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(true);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try { await fn(); pushToast(msg); reload(); return true; } catch (e: any) { pushToast(e.message, 'err'); return false; }
  };
  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim() && await run(() => Wings.create(name), 'Wing added')) setName('');
  };
  const withoutEd = wings.filter((w) => !users.some((u) => u.role === 'ed' && u.wing_id === w.id)).length;

  return (
    <div className="glass-card rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button onClick={() => setOpen((v) => !v)} className="text-left">
          <span className="font-bold">{open ? '▾' : '▸'} Wings</span>
          <span className="ml-2 text-xs text-slate-400">{wings.length} wing(s){withoutEd > 0 && <> · <span className="text-amber-300">{withoutEd} without an Executive Director</span></>}</span>
        </button>
        {open && (
          <form onSubmit={add} className="flex gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New wing name…" className={field + ' w-56'} />
            <button className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold whitespace-nowrap">+ Add wing</button>
          </form>
        )}
      </div>
      {open && (!wings.length ? (
        <p className="text-sm text-slate-400">No wings yet. Add each wing here, then create its Executive Director account below and assign posts to the wing in Advertisements.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {wings.map((w) => {
            const eds = users.filter((u) => u.role === 'ed' && u.wing_id === w.id);
            return (
              <div key={w.id} className="rounded-xl border border-slate-700/80 bg-slate-900/40 px-3 py-2.5 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm truncate">{w.name}</div>
                  <div className="text-xs truncate">{eds.length ? <span className="text-amber-200">ED: {eds.map((u) => u.full_name).join(', ')}</span> : <span className="text-slate-500">No Executive Director yet</span>}</div>
                  <div className="text-[11px] text-slate-500">{w.post_count} post(s) · {w.user_count} account(s)</div>
                </div>
                <button onClick={() => { const n = prompt('Rename wing:', w.name); if (n && n.trim() !== w.name) void run(() => Wings.rename(w.id, n), 'Wing renamed'); }} title="Rename" className="text-xs px-2 py-1 rounded-lg bg-slate-800 border border-slate-700">✏️</button>
                {!w.user_count && !w.post_count && <button onClick={() => { if (confirm(`Delete the wing “${w.name}”?`)) void run(() => Wings.remove(w.id), 'Wing deleted'); }} title="Delete" className="text-xs px-2 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300">🗑</button>}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};

export const UsersPage: React.FC = () => {
  const { user: me } = useAuth();
  const { wings, reload: reloadWings, wingName } = useWings();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [wingFilter, setWingFilter] = useState('all');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(async () => {
    try { setUsers(await http<AuthUser[]>('/api/users')); } catch (e: any) { pushToast(e.message, 'err'); }
    setLoading(false);
  }, []);
  useEffect(() => { load(); }, [load]);

  const patch = async (u: AuthUser, body: Record<string, unknown>, msg: string) => {
    try { await http(`/api/users/${u.id}`, { method: 'PATCH', body }); pushToast(msg); load(); reloadWings(); } catch (e: any) { pushToast(e.message, 'err'); }
  };
  const changeRole = (u: AuthUser, role: Role) => {
    if (role === 'ed' && !u.wing_id) return pushToast('Choose the wing first (Wing column), then make this account an Executive Director', 'warn');
    void patch(u, { role, ...(role === 'ed' && !u.designation ? { designation: 'Executive Director' } : {}) }, 'Role updated');
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.role === 'ed' && !form.wing) return pushToast('Choose the wing of this Executive Director', 'warn');
    const staff = form.role !== 'candidate';
    try {
      await http('/api/users', {
        method: 'POST',
        body: { full_name: form.full_name, email: form.email, password: form.password, role: form.role, wing_id: staff && form.wing ? Number(form.wing) : null, designation: staff ? form.designation : '' },
      });
      pushToast(`${ROLE_LABEL[form.role]} account created`);
      setForm(emptyForm);
      setCreating(false);
      load();
      reloadWings();
    } catch (err: any) { pushToast(err.message, 'err'); }
  };
  const setRole = (role: Role) => setForm({ ...form, role, designation: role === 'ed' && !form.designation ? 'Executive Director' : form.designation });

  const shown = users.filter((u) => (roleFilter === 'all' || u.role === roleFilter)
    && (wingFilter === 'all' || String(u.wing_id ?? '') === wingFilter)
    && `${u.full_name} ${u.email} ${u.designation}`.toLowerCase().includes(q.toLowerCase()));
  const count = (r: Role) => users.filter((u) => u.role === r).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">User Management</h1>
          <p className="text-sm text-slate-400">{users.length} accounts · {count('admin')} admin · {count('hr')} HR · {count('ed')} Executive Directors · {count('candidate')} candidates</p>
        </div>
        <button onClick={() => setCreating((v) => !v)} className="btn-primary px-4 py-2 rounded-xl text-sm font-semibold">{creating ? 'Cancel' : '+ New user'}</button>
      </div>

      {creating && (
        <form onSubmit={create} className="glass-card rounded-2xl p-5 grid gap-3 sm:grid-cols-2">
          <input required placeholder="Full name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className={field} />
          <input required type="email" placeholder="Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={field} />
          <input required type="password" placeholder="Temporary password (8+ chars, letters & numbers)" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={field} autoComplete="new-password" />
          <select value={form.role} onChange={(e) => setRole(e.target.value as Role)} className={field}>
            <option value="hr">HR Officer</option><option value="ed">Executive Director (one wing only)</option><option value="admin">Administrator</option><option value="candidate">Candidate</option>
          </select>
          {form.role !== 'candidate' && (
            <>
              <select value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className={field}>
                <option value="">— Designation —</option>
                {DESIGNATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
              </select>
              <select required={form.role === 'ed'} value={form.wing} onChange={(e) => setForm({ ...form, wing: e.target.value })} className={field}>
                <option value="">{form.role === 'ed' ? '— Choose the wing —' : '— Wing (optional) —'}</option>
                {wings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </>
          )}
          {form.role === 'ed' && <p className="sm:col-span-2 text-xs text-amber-200/80">An Executive Director sees and manages only the posts of their wing and those posts’ applications.{!wings.length && ' Add the wings first (Wings panel below).'}</p>}
          <div className="sm:col-span-2"><button className="btn-primary px-5 py-2 rounded-xl text-sm font-semibold">Create account</button></div>
        </form>
      )}

      <WingsPanel wings={wings} users={users} reload={reloadWings} />

      <div className="flex flex-wrap gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or designation…" className={field + ' max-w-xs'} />
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={field + ' max-w-[12rem]'}>
          <option value="all">All roles</option>{ROLE_OPTIONS.map(([r, l]) => <option key={r} value={r}>{l}</option>)}
        </select>
        <select value={wingFilter} onChange={(e) => setWingFilter(e.target.value)} className={field + ' max-w-[14rem]'}>
          <option value="all">All wings</option>{wings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
      </div>

      <div className="glass-card rounded-2xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-xs text-slate-400 text-left"><tr>{['User', 'Role', 'Wing', 'Designation', 'Status', 'Last login', 'Actions'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
          <tbody>
            {loading && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">Loading…</td></tr>}
            {shown.map((u) => {
              const self = u.id === me?.id;
              const staff = u.role !== 'candidate';
              return (
                <tr key={u.id} className="border-t border-slate-800">
                  <td className="px-4 py-3"><div className="font-semibold">{u.full_name}{self && <span className="ml-2 text-[10px] text-slate-500">(you)</span>}</div><div className="text-xs text-slate-400">{u.email}</div></td>
                  <td className="px-4">
                    <select value={u.role} disabled={self} onChange={(e) => changeRole(u, e.target.value as Role)} className={`text-xs rounded-lg px-2 py-1 border border-slate-700 ${roleStyle[u.role]}`}>
                      {ROLE_OPTIONS.map(([r, l]) => <option key={r} value={r} className="bg-slate-900 text-white">{l}</option>)}
                    </select>
                  </td>
                  <td className="px-4">
                    {staff ? (
                      <select value={u.wing_id ?? ''} onChange={(e) => patch(u, { wing_id: e.target.value ? Number(e.target.value) : null }, 'Wing updated')} className={cell}>
                        <option value="" disabled={u.role === 'ed'}>—</option>
                        {wings.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                        {u.wing_id && !wingName(u.wing_id) && <option value={u.wing_id}>…</option>}
                      </select>
                    ) : <span className="text-xs text-slate-600">—</span>}
                  </td>
                  <td className="px-4">
                    {staff ? (
                      <select value={u.designation} onChange={(e) => patch(u, { designation: e.target.value }, 'Designation updated')} className={cell}>
                        <option value="">—</option>
                        {DESIGNATIONS.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    ) : <span className="text-xs text-slate-600">—</span>}
                  </td>
                  <td className="px-4"><span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${u.is_active ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>{u.is_active ? 'Active' : 'Deactivated'}</span></td>
                  <td className="px-4 text-xs text-slate-400">{u.last_login ? new Date(u.last_login + 'Z').toLocaleString() : 'Never'}</td>
                  <td className="px-4">
                    <div className="flex flex-wrap gap-1.5 text-xs">
                      <button disabled={self} onClick={() => patch(u, { is_active: !u.is_active }, u.is_active ? 'Account deactivated' : 'Account activated')} className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-40">{u.is_active ? 'Deactivate' : 'Activate'}</button>
                      <button onClick={() => { const p = prompt(`New password for ${u.email} (8+ chars, letters & numbers):`); if (p) patch(u, { password: p }, 'Password reset'); }} className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700">Reset password</button>
                      <button disabled={self} onClick={async () => { if (!confirm(`Permanently delete ${u.email} and their applications?`)) return; try { await http(`/api/users/${u.id}`, { method: 'DELETE' }); pushToast('User deleted'); load(); reloadWings(); } catch (e: any) { pushToast(e.message, 'err'); } }} className="px-2.5 py-1 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 disabled:opacity-40">Delete</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {!loading && !shown.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">No users match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
};
