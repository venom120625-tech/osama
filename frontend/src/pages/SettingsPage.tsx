import React, { useState, useEffect } from 'react';
import { apiService } from '../services/api';
import { activeJob, setActiveJob, useStore } from '../lib/store';
import { PART_KEYS, PART_LABELS, weightsFor } from '../lib/scorer';
import { useApplications } from '../components/AppsProvider';
import { CriteriaPanel, UniversityCriteriaPanel } from '../components/ScoringCriteriaPanels';
import {
  Settings,
  Trash2,
  Download,
  Moon,
  Sun,
  Palette,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Check,
  Scale
} from 'lucide-react';

export const SettingsPage: React.FC = () => {
  const store = useStore();
  const scoringJob = activeJob(store);
  const defaultWeights = weightsFor('');
  const { refresh: refreshApps } = useApplications();
  const [selectedTheme, setSelectedTheme] = useState<string>(() => {
    return localStorage.getItem('theme') || 'dark-modern';
  });

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem('theme');
    return saved !== 'light-mode';
  });

  // Toast & Loading States
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastType, setToastType] = useState<'success' | 'error'>('success');
  const [loadingHistory, setLoadingHistory] = useState<boolean>(false);
  const [loadingReports, setLoadingReports] = useState<boolean>(false);
  const [loadingLogs, setLoadingLogs] = useState<boolean>(false);

  // Theme Palettes List with color badges
  const themePalettes = [
    { id: 'dark-modern', name: 'Dark Modern Slate', bg: '#090d16', accent: '#0c8ee9' },
    { id: 'cyber-neon', name: 'Cyber Neon', bg: '#030712', accent: '#38bdf8' },
    { id: 'emerald-tech', name: 'Emerald Tech', bg: '#022c22', accent: '#10b981' },
    { id: 'purple-tech', name: 'Corporate Purple', bg: '#0f0716', accent: '#a855f7' },
    { id: 'light-mode', name: 'Clean Light Mode', bg: '#f8fafc', accent: '#0284c7' }
  ];

  // Apply Theme Immediately to documentElement & Persist to localStorage
  useEffect(() => {
    localStorage.setItem('theme', selectedTheme);
    document.documentElement.setAttribute('data-theme', selectedTheme);
  }, [selectedTheme]);

  const handleThemeChange = (newTheme: string) => {
    setSelectedTheme(newTheme);
    if (newTheme === 'light-mode') {
      setDarkMode(false);
    } else {
      setDarkMode(true);
    }
    showToast(`Theme updated to ${newTheme.replace('-', ' ').toUpperCase()}.`, 'success');
  };

  const handleDarkModeToggle = () => {
    if (darkMode) {
      setDarkMode(false);
      handleThemeChange('light-mode');
    } else {
      setDarkMode(true);
      handleThemeChange('dark-modern');
    }
  };

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Clear Upload History (DELETE /history & Reset Single Source of Truth Store)
  const handleClearHistory = async () => {
    if (!window.confirm("Are you sure you want to clear all upload history, candidates, analysis records, and reports?")) {
      return;
    }

    setLoadingHistory(true);
    try {
      await apiService.clearUploadHistory();
      showToast('All upload history, candidates, and reports cleared successfully.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Error clearing upload history.', 'error');
    } finally {
      setLoadingHistory(false);
    }
  };

  // Delete Generated Reports (DELETE /reports)
  const handleDeleteReports = async () => {
    setLoadingReports(true);
    try {
      const data = await apiService.deleteReports();
      showToast(data.message || 'Report files deleted from reports/ directory.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Error deleting report files.', 'error');
    } finally {
      setLoadingReports(false);
    }
  };

  // Download System Logs (GET /logs/download)
  const handleDownloadLogs = async () => {
    setLoadingLogs(true);
    try {
      await apiService.downloadSystemLogs();
      showToast('System logs downloaded successfully (ats_system.log).', 'success');
    } catch (err: any) {
      showToast(err.message || 'Error downloading system logs.', 'error');
    } finally {
      setLoadingLogs(false);
    }
  };


  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Toast Notification Banner */}
      {toastMessage && (
        <div
          className={`p-4 rounded-2xl border text-xs flex items-center gap-3 shadow-lg ${
            toastType === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
              : 'bg-rose-500/10 border-rose-500/40 text-rose-300'
          }`}
        >
          {toastType === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400 shrink-0" />
          )}
          <p className="font-bold">{toastMessage}</p>
        </div>
      )}

      {/* Page Header */}
      <div className="p-6 rounded-3xl glass-panel border border-slate-800 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-white flex items-center gap-2.5">
            <Settings className="w-6 h-6 text-brand-400" /> Settings & System Controls
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Scoring criteria, theme palette selection, and maintenance.
          </p>
        </div>
      </div>

      {/* Scoring criteria: the post's weightage and university preference, edited here and on the Candidates page */}
      <div className="space-y-4">
        <div className="p-6 rounded-3xl glass-card border border-brand-500/30 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-xs font-extrabold text-slate-200 uppercase tracking-wider flex items-center gap-2">
              <Scale className="w-4 h-4 text-brand-400" /> Candidate Scoring Criteria
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              {scoringJob
                ? `Changes apply to every candidate of ${scoringJob.title}, including later applicants, and are saved for all HR users.`
                : `No posts yet. New posts start with ${PART_KEYS.filter((k) => defaultWeights[k]).map((k) => `${PART_LABELS[k]} ${defaultWeights[k]}%`).join(' · ')}.`}
            </p>
          </div>
          <select
            value={scoringJob?.id || ''}
            onChange={(e) => setActiveJob(e.target.value)}
            disabled={!store.jobs.length}
            aria-label="Post whose scoring criteria are edited"
            className="rounded-lg bg-slate-900/80 border border-slate-700 px-3 py-2 text-xs disabled:opacity-50"
          >
            {!store.jobs.length && <option value="">Default scoring</option>}
            {store.jobs.map((job) => <option key={job.id} value={job.id}>{job.title}</option>)}
          </select>
        </div>
        {scoringJob && (
          <>
            <CriteriaPanel key={`w-${scoringJob.id}`} job={scoringJob} open onApplied={() => { void refreshApps(); }} />
            <UniversityCriteriaPanel key={`u-${scoringJob.id}`} job={scoringJob} open onApplied={() => { void refreshApps(); }} />
          </>
        )}
      </div>

      {/* 2. THEME PALETTE PREVIEW & APPEARANCE CONTROLS */}
      <div className="p-6 rounded-3xl glass-card border border-slate-800 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h3 className="text-xs font-extrabold text-slate-200 uppercase tracking-wider flex items-center gap-2">
            <Palette className="w-4 h-4 text-purple-400" /> Appearance & Theme System
          </h3>
          <span className="text-xs font-bold text-slate-400">Instant Global Switch</span>
        </div>

        {/* Dark Mode Switch Banner */}
        <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-slate-800 text-slate-300">
              {darkMode ? <Moon className="w-4 h-4 text-brand-400" /> : <Sun className="w-4 h-4 text-amber-400" />}
            </div>
            <div>
              <p className="text-xs font-extrabold text-white">Dark Mode</p>
              <p className="text-[11px] text-slate-400">Toggle dark / light application theme</p>
            </div>
          </div>

          <button
            onClick={handleDarkModeToggle}
            className={`w-12 h-6 rounded-full p-1 transition-colors ${
              darkMode ? 'bg-brand-600' : 'bg-slate-700'
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full bg-white transition-transform ${
                darkMode ? 'translate-x-6' : 'translate-x-0'
              }`}
            ></div>
          </button>
        </div>

        {/* Theme Palette Cards Grid */}
        <div className="space-y-3">
          <label className="text-xs font-extrabold text-white block">Theme Palettes</label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {themePalettes.map((p) => {
              const isSelected = selectedTheme === p.id;

              return (
                <div
                  key={p.id}
                  onClick={() => handleThemeChange(p.id)}
                  className={`p-4 rounded-2xl border cursor-pointer transition-all flex items-center justify-between ${
                    isSelected
                      ? 'bg-slate-900 border-brand-500 shadow-glow'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className="w-8 h-8 rounded-xl border border-slate-700 flex items-center justify-center font-bold text-xs"
                      style={{ backgroundColor: p.bg, color: p.accent }}
                    >
                      Aa
                    </div>
                    <div>
                      <p className="text-xs font-extrabold text-white">{p.name}</p>
                      <span className="text-[10px] text-slate-400 font-mono" style={{ color: p.accent }}>
                        {p.accent}
                      </span>
                    </div>
                  </div>

                  {isSelected && (
                    <div className="p-1 rounded-full bg-brand-500 text-white">
                      <Check className="w-3.5 h-3.5" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3. SYSTEM MAINTENANCE & REPORT ACTIONS */}
      <div className="p-6 rounded-3xl glass-card border border-slate-800 space-y-5">
        <h3 className="text-xs font-extrabold text-slate-200 uppercase tracking-wider flex items-center gap-2 border-b border-slate-800 pb-3">
          <Trash2 className="w-4 h-4 text-rose-400" /> Data Maintenance & Log Actions
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Clear Upload History */}
          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-white">Clear Upload History</h4>
              <p className="text-[11px] text-slate-400 mt-1">Remove uploaded candidate records, clear reports, and reset predictions.</p>
            </div>
            <button
              disabled={loadingHistory}
              onClick={handleClearHistory}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              {loadingHistory ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
              ) : (
                <Trash2 className="w-3.5 h-3.5 text-amber-400" />
              )}
              <span>{loadingHistory ? 'Clearing...' : 'Clear History'}</span>
            </button>
          </div>

          {/* Delete Reports */}
          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-white">Delete Generated Reports</h4>
              <p className="text-[11px] text-slate-400 mt-1">Delete all PDF and CSV files from reports/ folder.</p>
            </div>
            <button
              disabled={loadingReports}
              onClick={handleDeleteReports}
              className="w-full py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-rose-300 border border-rose-500/30 font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
            >
              {loadingReports ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-400" />
              ) : (
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              )}
              <span>{loadingReports ? 'Deleting...' : 'Delete Reports'}</span>
            </button>
          </div>

          {/* Download Logs */}
          <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 flex flex-col justify-between">
            <div>
              <h4 className="text-xs font-extrabold text-white">Download System Logs</h4>
              <p className="text-[11px] text-slate-400 mt-1">Export FastAPI server application execution logs.</p>
            </div>
            <button
              disabled={loadingLogs}
              onClick={handleDownloadLogs}
              className="w-full py-2.5 rounded-xl bg-brand-600 hover:bg-brand-500 disabled:opacity-50 text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 shadow-glow"
            >
              {loadingLogs ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{loadingLogs ? 'Downloading...' : 'Download Logs'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
