import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { homeFor, useAuth, type Role } from '../lib/auth';

export const RequireAuth: React.FC<{ roles: Role[]; children: React.ReactNode }> = ({ roles, children }) => {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) {
    return <div className="min-h-screen grid place-items-center bg-slate-950 text-slate-400 text-sm">Loading…</div>;
  }
  // signed-out visitors always start on the candidate sign-in; staff reach theirs from its low-key link, which keeps
  // `from` so they still land on the page they asked for
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <>{children}</>;
};
