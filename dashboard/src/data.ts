/**
 * Live data for the console.
 *
 * This module used to hold hardcoded fixtures, and thirteen views rendered
 * them directly — payments, occupancy, taxi, follow-ups and the rest showed
 * invented patients with a "demo data" banner over the top.
 *
 * The exports below are now empty at load and filled by `hydrate()` from
 * the API. They are declared with `let` rather than `const` deliberately:
 * ES module imports are live bindings, so every view that already does
 * `import { PAYMENTS } from './data'` sees the real data the moment
 * hydration completes, with no change to any renderer.
 *
 * Each adapter maps one API row to the shape its view expects. That
 * mapping lives here, in one place, rather than being spread through the
 * render functions — so when the console is later pointed at PostgreSQL
 * instead of the demo dataset, only this file needs to know.
 */

import { endpoints } from './api';

// ── Shapes the views consume ────────────────────────────────

export interface CaseRow {
  id: string; name: string; country: string; city: string | null;
  gender: string | null; condition: string; status: string; priority: string;
  persona: string; channel: string; referral_source: string; lastMsg: string;
  initials: string; color: string; room_number: string | null;
  rate_per_day: number | null; sla_breached: boolean;
  // Raw values, kept alongside the formatted ones. The journey view needs
  // real dates to sort and filter on, and the contact details to be
  // searchable; `lastMsg` is a relative phrase ("2 days ago") and cannot
  // be compared against anything.
  email: string | null; phone: string | null;
  created_at: string | null; last_message_at: string | null;
  arrival_request_date: string | null;
}

export interface BarDatum { label: string; value: number }

export interface JourneyStage {
  stage: string;
  entered: string;
  completed: string | null;
}

export interface PatientJourney {
  patient: string;
  country: string;
  caseId: string;
  currentStage: string;
  color: string;
  stages: JourneyStage[];
  // What the journey search matches on. Dates stay ISO here and are
  // formatted at the point of display, so a range comparison is a string
  // comparison and never depends on the reader's locale.
  email: string | null;
  phone: string | null;
  enquiredOn: string | null;
  arrivalOn: string | null;
  status: string;
  initials: string;
}

export interface StaffMember {
  id: string; name: string; email: string; phone: string;
  role: string; department: string; is_active: boolean;
}

// ── Live bindings ───────────────────────────────────────────

export let CASES: CaseRow[] = [];
export let PAYMENTS: Record<string, any>[] = [];
export let CONSULTATIONS: Record<string, any>[] = [];
export let TAXI_BOOKINGS: Record<string, any>[] = [];
export let OCCUPANCY: Record<string, any>[] = [];
export let FOLLOWUPS: Record<string, any>[] = [];
export let STAFF: StaffMember[] = [];
export let TEMPLATES: Record<string, any>[] = [];
export let AUTOMATIONS: Record<string, any>[] = [];
export let INTEGRATIONS: Record<string, any>[] = [];
export let SETTINGS: Record<string, any>[] = [];
export let AUDIT_LOGS: Record<string, any>[] = [];
export let KB_ITEMS: Record<string, any>[] = [];
export let LESSONS: Record<string, any>[] = [];
export let PATIENT_JOURNEYS: PatientJourney[] = [];

export let INSIGHTS_DATA: {
  conditions: BarDatum[];
  countries: BarDatum[];
  referrals: BarDatum[];
  conversionStages: { status: string; label: string; count: number; color: string }[];
  avgStay: number;
  avgResponseHrs: string;
  slaBreaches: number;
} = {
  conditions: [], countries: [], referrals: [], conversionStages: [],
  avgStay: 0, avgResponseHrs: '0', slaBreaches: 0,
};

/** True once at least one hydration has completed. */
export let hydrated = false;

// ── Formatting helpers ──────────────────────────────────────

function relative(iso?: string): string {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return String(iso);

  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;

  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;

  const days = Math.round(hours / 24);
  if (days < 14) return `${days} day${days === 1 ? '' : 's'} ago`;
  return `${Math.round(days / 7)} weeks ago`;
}

/** "12 Oct 2026", or an em dash when the date is absent. */
function shortDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "12 Oct 2026 · 14:30" for scheduled events. */
function dateTime(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return `${shortDate(value)} · ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

function toInitials(name?: string): string {
  return String(name || '?').split(/\s+/).slice(0, 2)
    .map((w) => w[0] || '').join('').toUpperCase();
}

const AVATAR_COLOURS = ['#8957e5', '#1f6feb', '#238636', '#d29922', '#da3633', '#0f766e'];
function colourFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLOURS[Math.abs(hash) % AVATAR_COLOURS.length];
}

/** Scales a set of counts to percentages of the largest, for bar widths. */
function toBars(rows: any[], labelKey: string, countKey = 'count'): BarDatum[] {
  const max = Math.max(1, ...rows.map((r) => Number(r[countKey]) || 0));
  return rows.map((r) => ({
    label: String(r[labelKey] ?? '—').replace(/_/g, ' '),
    value: Math.round(((Number(r[countKey]) || 0) / max) * 100),
  }));
}

// ── Adapters ────────────────────────────────────────────────

function adaptCase(c: any): CaseRow {
  return {
    id: c.id,
    name: c.name,
    country: c.country ?? '',
    city: c.city ?? null,
    gender: c.gender ?? null,
    condition: c.condition ?? c.health_condition ?? '',
    status: c.status,
    priority: c.priority ?? 'MEDIUM',
    persona: c.persona ?? '',
    channel: c.channel ?? 'EMAIL',
    referral_source: c.referral_source ?? '',
    lastMsg: relative(c.last_message_at ?? c.created_at),
    initials: c.initials || toInitials(c.name),
    color: c.color || colourFor(c.name || c.id),
    room_number: c.room_number ?? null,
    rate_per_day: c.rate_per_day ?? null,
    sla_breached: !!c.sla_breached,
    email: c.email ?? null,
    phone: c.phone ?? null,
    created_at: c.created_at ?? null,
    last_message_at: c.last_message_at ?? null,
    arrival_request_date: c.arrival_request_date ?? null,
  };
}

function adaptPayment(p: any) {
  return {
    id: p.id,
    patient: p.patient ?? p.name ?? 'Unknown',
    country: p.country ?? '',
    amount: p.amount_display ?? `₹${Number(p.amount || 0).toLocaleString('en-IN')}`,
    currency: p.currency ?? 'INR',
    ref: p.ref ?? p.transaction_ref ?? '—',
    method: p.method ?? p.payment_method ?? 'Unknown',
    confidence: Number(p.confidence ?? 0),
    detected: relative(p.detected_at),
    status: p.status,
    source: p.source ?? '',
    verified_by: p.verified_by ?? null,
  };
}

function adaptConsultation(c: any) {
  return {
    id: c.id,
    name: c.name,
    country: c.country ?? '',
    vaidya: c.vaidya_name ?? 'Unassigned',
    scheduled: dateTime(c.scheduled_at),
    duration: c.duration_minutes ?? 30,
    mode: c.mode ?? 'ZOOM',
    status: c.status,
    fee: Number(c.fee) ? `₹${Number(c.fee).toLocaleString('en-IN')}` : 'No charge',
    fee_collected: !!c.fee_collected,
    meeting_link: c.meeting_link ?? '',
    notes: c.notes ?? '',
  };
}

function adaptTaxi(t: any) {
  return {
    id: t.id,
    patient: t.patient,
    country: t.country ?? '',
    phone: t.phone ?? '—',
    pickup: t.pickup,
    flight: t.flight ?? '—',
    arrival: dateTime(t.arrival_at),
    // Raw, alongside the formatted one. The transfer list sorts by when
    // the aircraft lands and filters on a date range; a string reading
    // "11 Sept 2026 · 14:30" can do neither.
    arrivalAt: t.arrival_at ?? null,
    arrivalDay: isoDay(t.arrival_at),
    caseId: t.case_id ?? null,
    driver: t.driver ?? null,
    driverPhone: t.driver_phone ?? null,
    status: t.status,
    fare: t.fare_display ?? `₹${Number(t.fare || 0).toLocaleString('en-IN')}`,
    distance: t.distance ?? '',
  };
}

function adaptOccupancy(o: any) {
  const gross = (o.days || 0) * (o.rate_per_day || 0);
  const net = Math.round(gross * (1 - (o.discount_percent || 0) / 100));
  return {
    id: o.id,
    name: o.name,
    country: o.country ?? '',
    room: o.room_number,
    checkIn: shortDate(o.check_in),
    checkOut: o.check_out ? shortDate(o.check_out) : '—',
    rate: o.rate_per_day,
    discount: o.discount_percent ?? 0,
    days: o.days ?? null,
    // Nothing is earned from a guest who has not arrived, so an upcoming
    // stay contributes no revenue rather than its full projected value.
    revenue: o.status === 'ARRIVING' ? null : net,
    status: o.status,
  };
}

function adaptFollowup(f: any) {
  return {
    id: f.id,
    name: f.name,
    country: f.country ?? '',
    email: f.email ?? '',
    type: f.followup_type,
    scheduled: shortDate(f.scheduled_date),
    status: f.status,
    content: f.content ?? '',
    forwarded_to: f.forwarded_to ?? '',
  };
}

function adaptStaff(s: any): StaffMember {
  return {
    id: s.id,
    name: s.name,
    email: s.email,
    phone: s.phone ?? '—',
    role: s.role_label ?? s.role,
    department: String(s.department ?? '').replace(/^./, (c: string) => c.toUpperCase()),
    is_active: s.is_active !== false,
  };
}

function adaptAutomation(a: any) {
  return {
    id: a.id,
    name: a.name,
    trigger: a.trigger_event ?? '',
    status: a.is_active !== false,
    runs: a.run_count ?? 0,
    last_run: a.last_run_at ? relative(a.last_run_at) : 'Never',
  };
}

function adaptIntegration(i: any) {
  const detail =
    i.config?.email || i.config?.phone || i.config?.model ||
    i.config?.toll_free || i.config?.note || '';
  return {
    id: i.id,
    name: i.service_name,
    icon: i.icon ?? '🔌',
    service: String(i.service_name ?? '').toLowerCase(),
    status: i.status ?? (i.is_active ? 'connected' : 'not_configured'),
    detail,
    is_active: i.is_active !== false,
  };
}

function adaptAudit(a: any) {
  return {
    id: a.id,
    action: a.action_type,
    actor: a.actor,
    actorType: a.actor_type ?? 'SYSTEM',
    caseId: a.case_id ?? '—',
    patient: a.patient ?? '—',
    // Older rows stored details as a JSON blob; newer ones write a sentence.
    details: typeof a.details === 'string' && !a.details.startsWith('{')
      ? a.details
      : summariseJson(a.details),
    time: relative(a.created_at),
    icon: a.icon ?? '•',
  };
}

function summariseJson(raw: unknown): string {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return String(raw ?? '');
    return Object.entries(obj).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`).join(' · ');
  } catch {
    return String(raw ?? '');
  }
}

const KB_CATEGORY_ICONS: Record<string, string> = {
  About: '🏡', Programmes: '🎓', Accommodation: '🏠', Travel: '✈️',
  Treatment: '💊', Food: '🍲', Admission: '📋', Visa: '🛂', Family: '👨‍👩‍👧',
};

function adaptKnowledge(k: any) {
  return {
    icon: KB_CATEGORY_ICONS[k.category] ?? '📄',
    title: k.question,
    desc: k.answer,
    category: k.category,
    updated: `Used ${k.usage_count ?? 0} times in replies`,
  };
}

// ── Patient journey, derived from case status ───────────────
//
// The journey view previously rendered six hardcoded patients with
// hardcoded March dates. It is now derived from the real case list, so a
// case that moves shows up here, and a case that does not exist does not.

const JOURNEY_ORDER = [
  'inquiry', 'admission_evaluation', 'consultation_scheduled', 'consultation_completed',
  'booking', 'travel_preparation', 'airport_pickup', 'arrival', 'orientation',
  'treatment_stay', 'discharge', 'post_discharge_followup',
];

const STATUS_TO_STAGE: Record<string, string> = {
  new_inquiry: 'inquiry',
  qualified_inquiry: 'admission_evaluation',
  consultation_scheduled: 'consultation_scheduled',
  consultation_completed: 'consultation_completed',
  awaiting_payment: 'booking',
  payment_received: 'booking',
  booking_confirmed: 'booking',
  awaiting_travel_details: 'travel_preparation',
  taxi_booked: 'airport_pickup',
  arrived: 'arrival',
  treatment_stay: 'treatment_stay',
  discharged: 'discharge',
  post_discharge_followup: 'post_discharge_followup',
};

function buildJourney(c: any): PatientJourney {
  const currentStage = STATUS_TO_STAGE[c.status] ?? 'inquiry';
  const currentIndex = JOURNEY_ORDER.indexOf(currentStage);
  const started = shortDate(c.created_at);
  const latest = shortDate(c.last_message_at ?? c.created_at);

  const stages = JOURNEY_ORDER.slice(0, currentIndex + 1).map((stage, i) => ({
    stage,
    entered: i === 0 ? started : latest,
    // Everything before the current stage is behind them; the current one
    // is still open.
    completed: i < currentIndex ? latest : null,
  }));

  return {
    patient: c.name,
    country: c.country ?? '',
    caseId: c.id,
    currentStage,
    color: c.color || colourFor(c.name || c.id),
    stages,
    email: c.email ?? null,
    phone: c.phone ?? null,
    enquiredOn: isoDay(c.created_at),
    arrivalOn: isoDay(c.arrival_request_date),
    status: c.status,
    initials: c.initials || toInitials(c.name),
  };
}

/** The calendar day of a timestamp, as YYYY-MM-DD, for range comparison. */
function isoDay(value?: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${month}-${day}`;
}

// ── Hydration ───────────────────────────────────────────────

const FUNNEL_COLOURS = ['#1f6feb', '#8957e5', '#6e40c9', '#d29922', '#238636', '#2ea043'];

/**
 * Loads every collection the console renders.
 *
 * Settled rather than awaited as a group: one failing endpoint should
 * leave the other twelve views populated, not blank the whole console.
 * Failures are returned so the caller can surface them.
 */
export async function hydrate(): Promise<string[]> {
  const failures: string[] = [];

  const load = async <T>(label: string, fn: () => Promise<T>, apply: (data: T) => void) => {
    try {
      apply(await fn());
    } catch (err) {
      failures.push(label);
      // eslint-disable-next-line no-console
      console.warn(`[data] ${label} failed to load`, err);
    }
  };

  await Promise.all([
    load('cases', () => endpoints.cases(), (rows: any) => { CASES = (rows || []).map(adaptCase); }),
    load('payments', () => endpoints.payments(), (rows: any) => { PAYMENTS = (rows || []).map(adaptPayment); }),
    load('consultations', () => endpoints.consultations(), (rows: any) => { CONSULTATIONS = (rows || []).map(adaptConsultation); }),
    load('transfers', () => endpoints.taxi(), (rows: any) => { TAXI_BOOKINGS = (rows || []).map(adaptTaxi); }),
    load('occupancy', () => endpoints.occupancy(), (rows: any) => { OCCUPANCY = (rows || []).map(adaptOccupancy); }),
    load('follow-ups', () => endpoints.followups(), (rows: any) => { FOLLOWUPS = (rows || []).map(adaptFollowup); }),
    load('staff', () => endpoints.staff(), (rows: any) => { STAFF = (rows || []).map(adaptStaff); }),
    load('templates', () => endpoints.templates(), (rows: any) => { TEMPLATES = rows || []; }),
    load('automations', () => endpoints.automations(), (rows: any) => { AUTOMATIONS = (rows || []).map(adaptAutomation); }),
    load('integrations', () => endpoints.integrations(), (rows: any) => { INTEGRATIONS = (rows || []).map(adaptIntegration); }),
    load('settings', () => endpoints.settings(), (rows: any) => { SETTINGS = rows || []; }),
    load('audit log', () => endpoints.auditLogs(), (rows: any) => { AUDIT_LOGS = (rows || []).map(adaptAudit); }),
    load('lessons', () => endpoints.lessons(), (rows: any) => { LESSONS = rows || []; }),
    load('knowledge base', () => endpoints.knowledgeBase(), (rows: any) => {
      KB_ITEMS = (Array.isArray(rows) ? rows : []).map(adaptKnowledge);
    }),
    load('insights', () => endpoints.insights(), (data: any) => {
      INSIGHTS_DATA = {
        conditions: toBars(data.conditions || [], 'health_condition'),
        countries: toBars(data.countries || [], 'country'),
        referrals: toBars(data.referral_sources || [], 'referral_source'),
        // The status is carried through, not just the label. The pipeline
        // widget used to rebuild the status by lower-casing the label and
        // replacing spaces -- "Consultation booked" became
        // "consultation_booked", which is not a status any case has, so
        // three of the six stages always counted zero.
        conversionStages: (data.conversion_stages || []).map((s: any, i: number) => ({
          status: String(s.status ?? ''),
          label: s.label ?? String(s.status ?? '').replace(/_/g, ' '),
          count: Number(s.count ?? 0),
          color: FUNNEL_COLOURS[i % FUNNEL_COLOURS.length],
        })),
        avgStay: data.average_stay_days ?? 0,
        avgResponseHrs: String(data.avg_response_hours ?? '0'),
        slaBreaches: data.sla_breaches ?? 0,
      };
    }),
  ]);

  // Derived last: it reads the cases loaded above.
  // Every open case. This was capped at the first eight because each
  // journey rendered as a metre-tall card; six of the fourteen patients
  // were simply absent from the view, with nothing saying so.
  PATIENT_JOURNEYS = CASES.filter((c) => c.status !== 'closed').map(buildJourney);

  hydrated = true;
  return failures;
}
