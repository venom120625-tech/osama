// Client for candidate engagement: notifications, message templates, interview slots and documents.
import { http } from './http';

export interface Slot { id: number; starts_at: string; duration_min: number; location: string }
export interface HrSlot extends Slot { job_id: string; job_title: string; application_id: number | null; booked_by: string | null; booked_email: string | null }
export interface Template { subject: string; body: string; sms: string; enabled: boolean; wa_content_sid: string }
export interface NotifyConfig { email: boolean; sms: boolean; whatsapp: boolean; whatsapp_provider: 'openwa' | 'twilio'; whatsapp_status?: { connected: boolean; detail: string }; org: string; portal_url: string; placeholders: string[] }
export interface Notification {
  id: number; application_id: number | null; kind: string; subject: string; body: string; created_at: string;
  is_read?: number; job_title?: string; email_status?: string; sms_status?: string; whatsapp_status?: string; error?: string | null;
}
export type DocStatus = 'pending' | 'verified' | 'rejected';
export interface DocMeta { id: number; application_id: number; doc_type: string; label: string; file_name: string; size: number; status: DocStatus; review_note: string; reviewed_at: string | null; uploaded_at: string }

export const DOC_TYPES: Record<string, string> = {
  cnic: 'CNIC copy', degree: 'Degree / certificate', transcript: 'Transcript', experience: 'Experience letter', domicile: 'Domicile', other: 'Other',
};
/** Documents applicants are asked for; shown as a checklist in the portal. */
export const EXPECTED_DOCS = ['cnic', 'degree', 'experience'];

export const STAGE_LABEL: Record<string, string> = {
  shortlisted: 'Shortlisted', interview: 'Interview invitation', offer: 'Offer', hired: 'Hired / welcome', hold: 'On hold', rejected: 'Regret (not selected)',
};

export const DOC_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

/** DB timestamps: ISO with Z (slots) or 'YYYY-MM-DD HH:MM:SS' in UTC (everything else). */
export const parseWhen = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
export const fmtDateTime = (s: string) => parseWhen(s).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
export const fmtDate = (s: string) => parseWhen(s).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
/** A size limit: "2.2 MB", "5 MB". */
export const fmtMb = (n: number) => `${+(n / 1024 / 1024).toFixed(1)} MB`;

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('Could not read the file'));
    r.readAsDataURL(file);
  });
}

/** Open a stored document (data URL) in a new tab; browsers block navigating to data: URLs directly. */
export function openDataUrl(dataUrl: string, fileName: string) {
  const [head, b64] = dataUrl.split(',');
  const mime = head.match(/data:([^;]+)/)?.[1] || 'application/octet-stream';
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const w = window.open(url, '_blank');
  if (!w) {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const Engage = {
  config: () => http<NotifyConfig>('/api/portal/notify-config'),
  test: (phone: string, email: string, stage: string, name: string) => http<Record<'email' | 'whatsapp', { ok: boolean; to?: string; error?: string } | undefined>>('/api/portal/notify-test', { method: 'POST', body: { phone, stage, name, ...(email.trim() ? { email: email.trim() } : {}) } }),
  emailPreview: (subject: string, body: string) => http<{ html: string }>('/api/portal/email-preview', { method: 'POST', body: { subject, body } }),
  templates: () => http<Record<string, Template>>('/api/portal/templates'),
  saveTemplate: (stage: string, t: Template) => http(`/api/portal/templates/${stage}`, { method: 'PUT', body: t }),
  resetTemplate: (stage: string) => http<Template>(`/api/portal/templates/${stage}`, { method: 'DELETE' }),

  appNotifications: (appId: number) => http<Notification[]>(`/api/portal/applications/${appId}/notifications`),
  sendMessage: (appId: number, m: { subject: string; body: string; sms: string }) => http(`/api/portal/applications/${appId}/notify`, { method: 'POST', body: m }),
  bulkSendMessage: (applicationIds: number[], m: { subject: string; body: string; sms: string }) => http<{ count: number; sent: number; failed: number; missing: number[]; results: Array<{ application_id: number; ok: boolean; error?: string }> }>(`/api/portal/applications/notify`, { method: 'POST', body: { application_ids: applicationIds, ...m } }),
  myNotifications: () => http<Notification[]>('/api/portal/notifications/mine'),
  markRead: () => http('/api/portal/notifications/mine/read', { method: 'POST' }),

  slots: (jobId?: string) => http<HrSlot[]>(`/api/portal/slots${jobId ? `?job_id=${encodeURIComponent(jobId)}` : ''}`),
  createSlots: (body: { job_id: string; starts: string[]; duration_min: number; location: string }) => http<{ created: number; skipped: number }>('/api/portal/slots', { method: 'POST', body }),
  deleteSlot: (id: number) => http<{ notified: boolean }>(`/api/portal/slots/${id}`, { method: 'DELETE' }),
  mySlots: (appId: number) => http<{ can_book: boolean; booked: Slot | null; available: Slot[] }>(`/api/portal/applications/mine/${appId}/slots`),
  book: (appId: number, slotId: number) => http(`/api/portal/applications/mine/${appId}/book`, { method: 'POST', body: { slot_id: slotId } }),
  cancelBooking: (appId: number) => http(`/api/portal/applications/mine/${appId}/book`, { method: 'DELETE' }),

  myDocs: (appId: number) => http<DocMeta[]>(`/api/portal/applications/mine/${appId}/documents`),
  uploadDoc: (appId: number, body: { doc_type: string; file_name: string; data: string }) => http(`/api/portal/applications/mine/${appId}/documents`, { method: 'POST', body }),
  deleteMyDoc: (appId: number, docId: number) => http(`/api/portal/applications/mine/${appId}/documents/${docId}`, { method: 'DELETE' }),
  myDocFile: (appId: number, docId: number) => http<{ file_name: string; file_data: string }>(`/api/portal/applications/mine/${appId}/documents/${docId}`),
  appDocs: (appId: number) => http<DocMeta[]>(`/api/portal/applications/${appId}/documents`),
  docFile: (docId: number) => http<{ file_name: string; file_data: string }>(`/api/portal/documents/${docId}`),
  reviewDoc: (docId: number, status: DocStatus, note = '') => http(`/api/portal/documents/${docId}/review`, { method: 'PUT', body: { status, note } }),
};
