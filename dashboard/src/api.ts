/**
 * AyuIQ Dashboard — API client.
 *
 * The dashboard previously made no network calls at all. Every view
 * rendered hardcoded fixtures from data.ts, and the "Approve & Send"
 * button removed a row from the DOM and showed a toast reading
 * "Response approved and queued for sending" — nothing was queued and no
 * patient received anything. Staff had no way to tell the difference.
 *
 * This module is the single place the dashboard talks to the server.
 *
 * Responsibilities:
 *   - hold the access/refresh tokens
 *   - attach Authorization to every request
 *   - transparently refresh an expired access token once, then retry
 *   - surface auth failure to the UI instead of failing silently
 */

const API_BASE = `${window.location.origin}/api/v1`;

const ACCESS_KEY = 'ayuiq.access_token';
const REFRESH_KEY = 'ayuiq.refresh_token';
const USER_KEY = 'ayuiq.user';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: string;
  department?: string;
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}

// ─────────────────────────────────────────────────────────────
// TOKEN STORAGE
//
// sessionStorage rather than localStorage: tokens are cleared when the
// browser tab closes, which matters on the shared machines at a reception
// desk. Access tokens are short-lived (15m) and refreshed as needed.
// ─────────────────────────────────────────────────────────────

function readToken(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeToken(key: string, value: string | null): void {
  try {
    if (value === null) sessionStorage.removeItem(key);
    else sessionStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable in private modes; the session then lasts
    // only as long as the page.
  }
}

export function getAccessToken(): string | null {
  return readToken(ACCESS_KEY);
}

export function getCurrentUser(): AuthUser | null {
  const raw = readToken(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function isAuthenticated(): boolean {
  return !!getAccessToken();
}

function storeSession(accessToken: string, refreshToken: string, user: AuthUser): void {
  writeToken(ACCESS_KEY, accessToken);
  writeToken(REFRESH_KEY, refreshToken);
  writeToken(USER_KEY, JSON.stringify(user));
}

export function clearSession(): void {
  writeToken(ACCESS_KEY, null);
  writeToken(REFRESH_KEY, null);
  writeToken(USER_KEY, null);
}

// ─────────────────────────────────────────────────────────────
// AUTH LIFECYCLE
// ─────────────────────────────────────────────────────────────

type AuthListener = () => void;
const authFailureListeners: AuthListener[] = [];

/** Registers a callback for when the session can no longer be renewed. */
export function onAuthFailure(fn: AuthListener): void {
  authFailureListeners.push(fn);
}

function notifyAuthFailure(): void {
  clearSession();
  authFailureListeners.forEach((fn) => fn());
}

export async function login(email: string, password: string): Promise<AuthUser> {
  const response = await fetch(`${API_BASE}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new ApiError(body.error || 'Sign in failed', response.status, body);
  }

  storeSession(body.access_token, body.refresh_token, body.user);
  return body.user as AuthUser;
}

export async function logout(): Promise<void> {
  try {
    await request('/auth/logout', { method: 'POST' });
  } catch {
    // Signing out locally must succeed even if the server call does not.
  }
  clearSession();
}

// Only one refresh may be in flight at a time. Without this, several
// concurrent 401s each trigger their own refresh and all but one of the
// resulting tokens is discarded — and rotating refresh tokens would
// invalidate the session outright.
let refreshInFlight: Promise<boolean> | null = null;

async function refreshAccessToken(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    const refreshToken = readToken(REFRESH_KEY);
    if (!refreshToken) return false;

    try {
      const response = await fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      });

      if (!response.ok) return false;

      const body = await response.json();
      if (!body.access_token) return false;

      writeToken(ACCESS_KEY, body.access_token);
      if (body.refresh_token) writeToken(REFRESH_KEY, body.refresh_token);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

// ─────────────────────────────────────────────────────────────
// CORE REQUEST
// ─────────────────────────────────────────────────────────────

async function request<T>(
  path: string,
  options: RequestInit = {},
  isRetry = false
): Promise<T> {
  const token = getAccessToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch (err) {
    // Network failure, not an API error. Distinguishing the two matters:
    // "the server said no" and "we could not reach the server" call for
    // different actions from the person at the desk.
    throw new ApiError(
      'Cannot reach the AyuIQ server. Check your connection.',
      0,
      { cause: String(err) }
    );
  }

  if (response.status === 401 && !isRetry) {
    const refreshed = await refreshAccessToken();
    if (refreshed) return request<T>(path, options, true);

    notifyAuthFailure();
    throw new ApiError('Your session has expired. Please sign in again.', 401, null);
  }

  if (response.status === 204) return undefined as T;

  const body = await response.json().catch(() => null);

  if (!response.ok) {
    const message = (body && (body.error as string)) || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, body);
  }

  return body as T;
}

/**
 * POSTs and reads a newline-delimited JSON stream, handing each object to
 * `onEvent` as it arrives. Same sign-in, refresh and error handling as
 * `request`; resolves when the server closes the stream.
 */
async function streamRequest(
  path: string,
  data: unknown,
  onEvent: (event: Record<string, unknown>) => void,
  signal?: AbortSignal,
  isRetry = false
): Promise<void> {
  const token = getAccessToken();
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method: 'POST', headers, body: JSON.stringify(data), signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError('Cannot reach the AyuIQ server. Check your connection.', 0, { cause: String(err) });
  }

  if (response.status === 401 && !isRetry) {
    if (await refreshAccessToken()) return streamRequest(path, data, onEvent, signal, true);
    notifyAuthFailure();
    throw new ApiError('Your session has expired. Please sign in again.', 401, null);
  }
  if (!response.ok || !response.body) {
    const body = await response.json().catch(() => null);
    const message = (body && (body.error as string)) || `Request failed (${response.status})`;
    throw new ApiError(message, response.status, body);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffered = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffered += decoder.decode(value, { stream: true });
    let newline = buffered.indexOf('\n');
    while (newline >= 0) {
      const line = buffered.slice(0, newline).trim();
      buffered = buffered.slice(newline + 1);
      if (line) onEvent(JSON.parse(line) as Record<string, unknown>);
      newline = buffered.indexOf('\n');
    }
  }
}

export const api = {
  get:   <T>(path: string) => request<T>(path),
  post:  <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'POST', body: data === undefined ? undefined : JSON.stringify(data) }),
  put:   <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'PUT', body: data === undefined ? undefined : JSON.stringify(data) }),
  patch: <T>(path: string, data?: unknown) =>
    request<T>(path, { method: 'PATCH', body: data === undefined ? undefined : JSON.stringify(data) }),
  del:   <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  stream: streamRequest,
};

// ─────────────────────────────────────────────────────────────
// TYPED ENDPOINTS
//
// Named for what staff are doing, not for the URL shape, so a route
// change is a one-line edit here rather than a hunt through the views.
// ─────────────────────────────────────────────────────────────

export interface DashboardStats {
  high_priority: number;
  medium_priority: number;
  pending_approvals: number;
  sla_breaches: number;
  upcoming_arrivals: number;
  unread_notifications: number;
  active_patients: number;
  pending_followups: number;
}

export interface CaseSummary {
  id: string;
  name: string;
  country?: string;
  city?: string;
  health_condition?: string;
  status: string;
  priority: string;
  channel?: string;
  sla_breached?: boolean;
  updated_at?: string;
}

export interface DraftReply {
  id: string;
  case_id: string;
  ai_generated_content: string;
  status: string;
  created_at?: string;

  // Written by the autonomy engine when the draft is generated.
  // 'escalate' means the AI declined to answer and a human must.
  confidence_score?: number | null;
  autonomy_tier?: 'auto_send' | 'suggest' | 'escalate';
  decision_reasons?: string[];

  // Joined from patients/cases by GET /drafts.
  name?: string;
  country?: string;
  health_condition?: string;
  priority?: string;
  channel?: string;
}

export interface ApprovalResult {
  success: boolean;
  delivered: boolean;
  channel?: string;
  message_id?: string;
  was_edited: boolean;
  /** Lessons this edit suggested. Proposals only — none are in force yet. */
  lessons_proposed?: Array<{ id: string; scope: string; kind: string; instruction: string }>;
}

/**
 * An answer to an operational question.
 *
 * `structured` false means the model ignored the schema; `answer` then
 * holds its prose and the console renders that instead. The panel must
 * handle both, because a fallback that renders nothing is worse than one
 * that renders a paragraph.
 */
export interface AnswerItem {
  title: string;
  meta: string | null;
  details: string[];
}

export interface OperationsAnswer {
  question: string;
  structured: boolean;
  headline: string | null;
  items: AnswerItem[];
  note: string | null;
  /** Plain-text form of the whole answer. Always present. */
  answer: string;
  ms: number;
  /**
   * The product that answered — not the model behind it. Which model
   * served a request belongs in the logs and on the Integrations screen,
   * both behind staff authentication, not on an operational panel.
   */
  engine: string;
}

export interface HandoverSection {
  title: string;
  lines: string[];
}

export interface ShiftHandover {
  structured: boolean;
  summary: string | null;
  sections: HandoverSection[];
  /** Plain-text form, for copying into an email or a message. */
  briefing: string;
  generated_at: string;
  ms: number;
  engine: string;
}

export const endpoints = {
  health:        () => api.get<{ status: string; mode: string; ai: string }>('/health'),
  stats:         () => api.get<DashboardStats>('/dashboard/stats'),
  cases:         (query = '') => api.get<CaseSummary[]>(`/cases${query}`),
  caseDetail:    (id: string) => api.get<Record<string, unknown>>(`/cases/${id}`),
  drafts:        () => api.get<DraftReply[]>('/drafts'),

  /** Files a case entered by hand (phone, walk-in, referral). */
  createCase:    (body: Record<string, string>) =>
    api.post<{ success: boolean; id: string }>('/cases', body),

  /**
   * Approves a draft AND delivers it. The endpoint reports `delivered`
   * separately from `success`, because approval used to update the record
   * without sending anything — callers must check delivery explicitly.
   */
  approveDraft:  (id: string, editedContent?: string) =>
    api.post<ApprovalResult>(`/drafts/${id}/approve`,
      editedContent ? { edited_content: editedContent } : {}),

  rejectDraft:   (id: string, reason?: string) =>
    api.post<{ success: boolean }>(`/drafts/${id}/reject`, { reason }),

  // ── Views wired up for the operational console ────────────
  payments:      () => api.get<Record<string, unknown>[]>('/payments'),
  verifyPayment: (id: string) => api.post<{ success: boolean }>(`/payments/${id}/verify`, {}),

  consultations: () => api.get<Record<string, unknown>[]>('/operations/consultations'),
  taxi:          () => api.get<Record<string, unknown>[]>('/operations/taxi'),
  lessons:       () => api.get<Record<string, any>[]>('/admin/lessons'),
  reviewLesson:  (id: string, approve: boolean) =>
    api.post<{ success: boolean; status: string }>(`/admin/lessons/${id}/review`, { approve }),
  assignDriver:  (id: string, driver_name: string, driver_phone: string) =>
    api.patch<{ success: boolean }>(`/operations/taxi/${id}`, { driver_name, driver_phone }),

  occupancy:       () => api.get<Record<string, unknown>[]>('/operations/occupancy'),
  occupancyReport: () => api.get<Record<string, unknown>>('/operations/occupancy/report'),

  followups:      () => api.get<Record<string, unknown>[]>('/operations/followups'),
  sendFollowup:   (id: string) =>
    api.patch<{ success: boolean }>(`/operations/followups/${id}`, { status: 'SENT' }),

  staff:         () => api.get<Record<string, unknown>[]>('/admin/staff'),
  templates:     () => api.get<Record<string, unknown>[]>('/admin/templates'),
  automations:   () => api.get<Record<string, unknown>[]>('/admin/automations'),
  toggleAutomation: (id: string, is_active: boolean) =>
    api.patch<{ success: boolean }>(`/admin/automations/${id}`, { is_active }),
  integrations:  () => api.get<Record<string, unknown>[]>('/admin/integrations'),
  settings:      () => api.get<Record<string, unknown>[]>('/admin/settings'),
  saveSetting:   (key: string, value: string) =>
    api.patch<{ success: boolean }>(`/admin/settings/${key}`, { value }),
  auditLogs:     () => api.get<Record<string, unknown>[]>('/admin/audit-logs'),
  insights:      () => api.get<Record<string, any>>('/admin/insights'),
  knowledgeBase: () => api.get<Record<string, unknown>[]>('/admin/knowledge-base'),

  rooms:         () => api.get<Record<string, unknown>[]>('/roomsys/'),
  bookings:      () => api.get<Record<string, unknown>[]>('/roomsys/bookings'),
  roomsReport:   () => api.get<Record<string, unknown>>('/roomsys/reports/occupancy'),
  confirmBooking: (id: string) =>
    api.patch<{ success: boolean }>(`/roomsys/bookings/${id}/confirm`, {}),

  // ── Live Agent Console ────────────────────────────────────
  agentScenarios: () => api.get<Record<string, any>[]>('/agent/scenarios'),
  agentSimulate:  (body: Record<string, unknown>) =>
    api.post<Record<string, any>>('/agent/simulate', body),
  agentAsk:       (question: string) =>
    api.post<OperationsAnswer>('/agent/ask', { question }),
  agentBriefing:  () =>
    api.get<ShiftHandover>('/agent/briefing'),

  demoReset:     () => api.post<{ success: boolean; message: string }>('/demo/reset', {}),

  notifications: () => api.get<Record<string, unknown>[]>('/admin/notifications'),
  markNotificationRead: (id: string) =>
    api.patch<{ success: boolean }>(`/admin/notifications/${id}/read`),
  markAllNotificationsRead: () =>
    api.patch<{ success: boolean; updated: number }>('/admin/notifications/read-all'),
};
