/**
 * Outreach & after-care — shared types, endpoints and small renderers.
 */

import { api, ApiError } from './api';
import { escapeHtml } from './auth-ui';

export { escapeHtml };

export type Track = 'prospect' | 'post_discharge';

export interface ReplyAnalysis {
  category: string;
  label: string;
  needs_doctor: boolean;
  urgency: 'urgent' | 'high' | 'normal';
  signals: string[];
  details: Record<string, unknown>;
}

export interface OutreachContact {
  id: string;
  track: Track;
  name: string | null;
  email: string | null;
  phone: string | null;
  country: string | null;
  city: string | null;
  source: string | null;
  source_kind: string;
  condition_hint: string | null;
  whatsapp_opt_in: boolean;
  vaidya_name: string | null;
  case_id: string | null;
  reply_case_id: string | null;
  stage: string;
  step_index: number;
  touches: number;
  next_due_at: string | null;
  last_contacted_at: string | null;
  last_reply_at: string | null;
  last_reply_label: string | null;
  last_reply_category: string | null;
  hold_reason: string | null;
  likelihood: number | null;
  likelihood_band: string | null;
  likelihood_label: string | null;
  likelihood_reasons: string[];
  details: Record<string, unknown>;
}

export interface OutreachMessage {
  id: string;
  contact_id: string;
  direction: 'out' | 'in';
  channel: 'email' | 'whatsapp' | null;
  step_key: string | null;
  step_label: string | null;
  subject: string | null;
  body: string;
  status: string;
  analysis: ReplyAnalysis | null;
  error: string | null;
  reviewed_by: string | null;
  created_at: string;
  sent_at: string | null;
  contact?: OutreachContact;
  local_time?: string;
  in_window?: boolean;
}

export interface OutreachSettings {
  enabled: boolean;
  mode: 'review' | 'auto';
  daily_total_limit: number;
  daily_new_limit: number;
  whatsapp_daily_limit: number;
  min_days_between: number;
  window_start_hour: number;
  window_end_hour: number;
}

export interface OutreachOverview {
  settings: OutreachSettings;
  today: { total: number; first_touch: number; whatsapp: number; limits: { total: number; first_touch: number; whatsapp: number } };
  counts: Record<string, number>;
  channels: { email: boolean; whatsapp: boolean; whatsapp_template: boolean };
}

export interface ImportSummary {
  created: number;
  already_known: number;
  opted_out_before: number;
  in_conversation: number;
  invalid: { row: number; reason: string }[];
}

export interface RoundSummary {
  enrolled: number;
  queued_for_review: number;
  sent: number;
  failed: number;
  held: number;
  waiting_for_daytime: number;
  deferred: Record<string, number>;
  paused: boolean;
  busy?: boolean;
}

export interface OutreachDeps {
  toast: (message: string, type?: 'success' | 'error' | 'warning') => void;
  openCase: (id: string) => void;
  refreshNotifications: () => void;
}

export const outreachApi = {
  overview: () => api.get<OutreachOverview>('/outreach/overview'),
  queue: () => api.get<OutreachMessage[]>('/outreach/queue'),
  replies: () => api.get<OutreachMessage[]>('/outreach/replies'),
  contacts: (q: { stage?: string; track?: string; search?: string }) => {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][]);
    return api.get<OutreachContact[]>(`/outreach/contacts${params.toString() ? `?${params}` : ''}`);
  },
  contact: (id: string) => api.get<{ contact: OutreachContact; messages: OutreachMessage[] }>(`/outreach/contacts/${encodeURIComponent(id)}`),
  run: () => api.post<RoundSummary>('/outreach/run'),
  send: (id: string, body?: string) => api.post<{ status: string }>(`/outreach/messages/${encodeURIComponent(id)}/send`, body === undefined ? {} : { body }),
  skip: (id: string) => api.post(`/outreach/messages/${encodeURIComponent(id)}/skip`, {}),
  reply: (id: string, text: string) => api.post<{ analysis: ReplyAnalysis; routed: string[]; contact: OutreachContact; case_id: string | null }>(
    `/outreach/contacts/${encodeURIComponent(id)}/reply`, { text }),
  control: (id: string, action: 'pause' | 'resume' | 'opt-out') => api.post(`/outreach/contacts/${encodeURIComponent(id)}/${action}`, {}),
  importList: (payload: { csv: string; source_kind: string; source: string; consent_confirmed: boolean }) =>
    api.post<ImportSummary>('/outreach/import', payload),
  saveSettings: (patch: Partial<OutreachSettings>) => api.patch<{ settings: OutreachSettings }>('/outreach/settings', patch),
};

export function describeError(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Something went wrong.';
}

// ── Vocabulary ──────────────────────────────────────────────

export const STAGES: Record<string, { label: string; tone: string }> = {
  queued:     { label: 'Not yet written to', tone: 'muted' },
  active:     { label: 'In sequence', tone: 'blue' },
  held:       { label: 'Needs your help', tone: 'gold' },
  snoozed:    { label: 'Checking back later', tone: 'gold' },
  replied:    { label: 'Replied', tone: 'green' },
  handed_off: { label: 'With the team', tone: 'green' },
  completed:  { label: 'Sequence finished', tone: 'muted' },
  opted_out:  { label: 'Opted out', tone: 'muted' },
  paused:     { label: 'Paused', tone: 'muted' },
  skipped:    { label: 'Already talking to us', tone: 'muted' },
};

export const CATEGORIES: Record<string, { icon: string; tone: string }> = {
  emergency:          { icon: '🚨', tone: 'red' },
  clinical_concern:   { icon: '🩺', tone: 'red' },
  medicine_request:   { icon: '💊', tone: 'blue' },
  wants_consultation: { icon: '🩺', tone: 'green' },
  ready_to_book:      { icon: '🌿', tone: 'green' },
  question:           { icon: '💬', tone: 'blue' },
  positive:           { icon: '🙏', tone: 'green' },
  not_now:            { icon: '⏳', tone: 'gold' },
  opt_out:            { icon: '✋', tone: 'muted' },
  wrong_person:       { icon: '✋', tone: 'muted' },
  unclear:            { icon: '💬', tone: 'muted' },
};

const STEP_NUMBER: Record<string, number> = {
  introduction: 1, gentle_follow_up: 2, helpful_note: 3, door_open: 4,
  welfare_check: 1, regimen_check: 2, progress_check: 3, annual_return: 4,
};

export const DETAIL_LABELS: Record<string, string> = {
  condition: 'Health', timeframe: 'When', duration_days: 'Days', companions: 'With', country: 'From',
  consultation_wanted: 'Wants a consultation',
};

// ── Small renderers ─────────────────────────────────────────

export function initialsOf(name: string | null): string {
  return (name || '?').split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
}

export function stepOf(message: OutreachMessage): string {
  if (message.step_key === 'checking_back') return 'Checking back';
  const n = message.step_key ? STEP_NUMBER[message.step_key] : undefined;
  return n ? `Note ${n} of 4 · ${message.step_label}` : (message.step_label || '');
}

export function when(iso: string | null, { future = false } = {}): string {
  if (!iso) return '—';
  const diff = new Date(iso).getTime() - Date.now();
  const abs = Math.abs(diff);
  const units: [number, string][] = [[86400000, 'day'], [3600000, 'hour'], [60000, 'minute']];
  for (const [ms, unit] of units) {
    if (abs >= ms) {
      const n = Math.round(abs / ms);
      const phrase = `${n} ${unit}${n > 1 ? 's' : ''}`;
      return diff > 0 || future ? `in ${phrase}` : `${phrase} ago`;
    }
  }
  return diff > 0 ? 'shortly' : 'just now';
}

export function trackTag(track: Track): string {
  return track === 'post_discharge'
    ? '<span class="or-tag or-tag-care">After-care</span>'
    : '<span class="or-tag">Prospect</span>';
}

export function stagePill(stage: string): string {
  const s = STAGES[stage] || { label: stage, tone: 'muted' };
  return `<span class="or-pill or-${s.tone}">${escapeHtml(s.label)}</span>`;
}

export function channelIcon(channel: string | null): string {
  if (channel === 'whatsapp') return '<span class="or-channel" title="WhatsApp">💬 WhatsApp</span>';
  if (channel === 'email') return '<span class="or-channel" title="Email">✉️ Email</span>';
  return '';
}

export function meter(contact: OutreachContact, { reasons = false } = {}): string {
  const score = contact.likelihood ?? 0;
  const band = contact.likelihood_band || 'unlikely';
  const why = reasons && contact.likelihood_reasons?.length
    ? `<ul class="or-reasons">${contact.likelihood_reasons.map((r) => `<li>${escapeHtml(r)}</li>`).join('')}</ul>`
    : '';
  return `
    <div class="or-meter or-band-${escapeHtml(band)}" title="${escapeHtml((contact.likelihood_reasons || []).join(' · '))}">
      <div class="or-meter-head"><span>${escapeHtml(contact.likelihood_label || 'Not scored')}</span><strong>${score}%</strong></div>
      <div class="or-meter-track"><div class="or-meter-fill" style="width:${Math.max(3, score)}%"></div></div>
      ${why}
    </div>`;
}

export function detailChips(details: Record<string, unknown> | null | undefined): string {
  const entries = Object.entries(details || {}).filter(([, v]) => v !== null && v !== undefined && v !== '');
  if (!entries.length) return '';
  return `<div class="or-details">${entries.map(([k, v]) => `
    <span class="or-detail"><em>${escapeHtml(DETAIL_LABELS[k] || k)}</em>${v === true ? '' : ` ${escapeHtml(String(v))}`}</span>`).join('')}
  </div>`;
}

export function categoryChip(analysis: ReplyAnalysis | null): string {
  if (!analysis) return '';
  const c = CATEGORIES[analysis.category] || CATEGORIES.unclear;
  return `<span class="or-pill or-${c.tone}">${c.icon} ${escapeHtml(analysis.label)}</span>`;
}

export function place(contact: OutreachContact): string {
  return [contact.city, contact.country].filter(Boolean).map((s) => escapeHtml(String(s))).join(', ') || '—';
}
