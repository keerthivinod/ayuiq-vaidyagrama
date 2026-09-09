import './style.css';
// Fixtures for the views not yet wired to the API. Each such view renders
// a visible "demo data" banner — see UNCONNECTED_VIEWS below.
// DRAFT_APPROVALS and NOTIFICATIONS are gone from this list because the
// approvals queue and notification drawer now read live data.
import {
  CASES, PAYMENTS, CONSULTATIONS, TAXI_BOOKINGS,
  OCCUPANCY, FOLLOWUPS, STAFF, TEMPLATES, AUTOMATIONS,
  INTEGRATIONS, SETTINGS, INSIGHTS_DATA, AUDIT_LOGS,
} from './data';
import { endpoints, ApiError, type CaseSummary, type DraftReply } from './api';
import { initAuthGate, renderUserBadge, escapeHtml } from './auth-ui';

// ============================================================
// LIVE DATA
//
// This dashboard previously made no network calls at all: every view
// rendered fixtures from data.ts, and "Approve & Send" removed a row from
// the DOM and showed a success toast without contacting the server. Staff
// had no way to tell demo data from real patients.
//
// The supervision loop — dashboard, cases, approvals, notifications — now
// reads from the API. Views still backed by fixtures render a visible
// banner saying so, so nothing is mistaken for live patient data.
// ============================================================

const live: {
  cases: CaseSummary[];
  drafts: DraftReply[];
  notifications: Record<string, any>[];
  connected: boolean;
} = { cases: [], drafts: [], notifications: [], connected: false };

/** Renders the "demo data" banner into a view that is not yet wired up. */
function demoBanner(what: string): string {
  return `<div class="demo-banner" style="
      background:#fff4e5;border:1px solid #ffd8a8;color:#8a5a00;
      padding:10px 14px;border-radius:8px;margin-bottom:16px;font-size:13px">
      <strong>Demo data.</strong> ${escapeHtml(what)} is not yet connected to the
      live database. Figures here are illustrative and must not be used for
      clinical or financial decisions.
    </div>`;
}

/** Surfaces a load failure in the view rather than leaving it blank. */
function errorPanel(message: string, retryFn?: string): string {
  return `<div style="
      background:#fdecec;border:1px solid #f5c2c2;color:#9b1c1c;
      padding:14px;border-radius:8px;font-size:13px">
      <strong>Could not load.</strong> ${escapeHtml(message)}
      ${retryFn ? `<button class="btn btn-sm" style="margin-left:10px" onclick="${retryFn}">Retry</button>` : ''}
    </div>`;
}

function describeError(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Unexpected error.';
}

/** Relative time for API timestamps, e.g. "14 mins ago". */
function timeAgo(iso?: string): string {
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '';
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min${mins === 1 ? '' : 's'} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function initials(name?: string): string {
  return String(name || '?').split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
}

const AVATAR_COLOURS = ['#8957e5', '#1f6feb', '#238636', '#d29922', '#da3633', '#0f766e'];
function avatarColour(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLOURS[Math.abs(hash) % AVATAR_COLOURS.length];
}

// ============================================================
// NAVIGATION
// ============================================================

const VIEW_TITLES: Record<string, string> = {
  dashboard:'Dashboard', cases:'Case Management', approvals:'AI Draft Approvals',
  payments:'Payment Monitoring', journey:'Patient Journey', consultations:'Consultation Management',
  taxi:'Taxi Coordination', occupancy:'Occupancy & Revenue', followups:'Post-Discharge Follow-ups',
  insights:'Operational Analytics', knowledge:'Knowledge Base', templates:'Response Templates',
  automations:'Automations', staff:'Staff Management', integrations:'Integrations',
  audit:'Audit Log', settings:'System Settings',
};

export function navigateTo(view: string) {
  document.querySelectorAll<HTMLElement>('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll<HTMLElement>('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`view-${view}`)?.classList.add('active');
  document.getElementById(`nav-${view}`)?.classList.add('active');
  const titleEl = document.getElementById('page-title');
  if (titleEl) titleEl.textContent = VIEW_TITLES[view] || view;
  // Render the target view
  const renders: Record<string, () => void> = {
    dashboard: renderDashboard, cases: () => renderCases(), approvals: renderApprovals,
    payments: renderPayments, journey: renderJourney, consultations: renderConsultations,
    taxi: renderTaxi, occupancy: renderOccupancy, followups: renderFollowups,
    insights: renderInsights, knowledge: renderKnowledge, templates: renderTemplates,
    automations: renderAutomations, staff: renderStaff, integrations: renderIntegrations,
    audit: () => renderAuditLog(), settings: renderSettings,
  };
  renders[view]?.();
  markUnconnected(view);
}

document.querySelectorAll<HTMLElement>('.nav-item').forEach(item => {
  item.addEventListener('click', (e) => { e.preventDefault(); const v = item.dataset.view; if (v) navigateTo(v); });
});
document.getElementById('menu-toggle')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.toggle('open');
});

// ============================================================
// UTILITIES
// ============================================================

function updateClock() {
  const el = document.getElementById('live-time');
  if (el) el.textContent = new Date().toLocaleString('en-IN', { hour:'2-digit', minute:'2-digit', second:'2-digit', day:'numeric', month:'short', year:'numeric' });
}
setInterval(updateClock, 1000);
updateClock();

export function toast(message: string, type: 'success'|'error'|'warning' = 'success') {
  let c = document.querySelector('.toast-container');
  if (!c) { c = document.createElement('div'); c.className = 'toast-container'; document.body.appendChild(c); }
  const t = document.createElement('div');
  t.className = `toast ${type === 'error' ? 'error' : type === 'warning' ? 'warning' : ''}`;
  t.textContent = message;
  c.appendChild(t);
  setTimeout(() => t.remove(), 4000);
}

function exportCSV(data: Record<string, unknown>[], filename: string) {
  if (!data.length) return;
  const headers = Object.keys(data[0]).join(',');
  const rows = data.map(r => Object.values(r).map(v => `"${String(v).replace(/"/g,'""')}"`).join(','));
  const blob = new Blob([headers + '\n' + rows.join('\n')], { type:'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click();
}

function channelIcon(ch: string) { return { EMAIL:'📧', WHATSAPP:'💬', VOICE_CALL:'📞', WEBSITE_FORM:'🌐', WALK_IN:'🚶', SOCIAL_MEDIA:'📱', REFERRAL:'🤝' }[ch] || '📧'; }
function priorityBadge(p: string) { return `<span class="badge badge-${p.toLowerCase()}">${p}</span>`; }
function statusPill(s: string) { return `<span class="status-pill ${s}">${s.replace(/_/g,' ')}</span>`; }

// ============================================================
// NOTIFICATIONS
// ============================================================

async function loadNotifications() {
  try {
    live.notifications = await endpoints.notifications();
  } catch (err) {
    // A notification drawer that silently shows nothing is worse than one
    // that says it could not load: unread escalations would look like none.
    const list = document.getElementById('notif-list');
    if (list) list.innerHTML = errorPanel(describeError(err), 'loadNotifications()');
    return;
  }
  renderNotifications();
}

function renderNotifications() {
  const list = document.getElementById('notif-list');
  if (!list) return;

  if (live.notifications.length === 0) {
    list.innerHTML = '<div class="notif-item"><div class="notif-body">No notifications.</div></div>';
  } else {
    list.innerHTML = live.notifications.map(n => `
      <div class="notif-item ${n.is_read ? 'read' : ''} ${n.priority === 'HIGH' || n.priority === 'URGENT' ? 'notif-urgent' : ''}">
        <div class="notif-title">${escapeHtml(n.title)}</div>
        <div class="notif-body">${escapeHtml(n.body)}</div>
        <div class="notif-time">${timeAgo(n.sent_at)}</div>
      </div>`).join('');
  }

  const unread = live.notifications.filter(n => !n.is_read).length;
  const badge = document.getElementById('notif-count');
  if (badge) { badge.textContent = String(unread); badge.style.display = unread > 0 ? 'inline-block' : 'none'; }
}

document.getElementById('notification-bell')?.addEventListener('click', () => {
  const drawer = document.getElementById('notif-drawer')!;
  const opening = drawer.style.display === 'none';
  drawer.style.display = opening ? 'block' : 'none';
  if (opening) loadNotifications();
});

document.getElementById('notif-mark-all')?.addEventListener('click', async () => {
  try {
    await endpoints.markAllNotificationsRead();
    await loadNotifications();
    toast('All notifications marked as read');
  } catch (err) {
    // Previously this only mutated the in-memory array, so the badge
    // cleared while the server still held them unread — they reappeared
    // on the next page load with no explanation.
    toast(`Could not mark as read: ${describeError(err)}`, 'warning');
  }
});

// ============================================================
// DASHBOARD
// ============================================================

async function renderDashboard() {
  const setText = (id: string, value: string | number) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(value);
  };

  let stats;
  try {
    // One authoritative call rather than counting fixture arrays. The old
    // version derived every KPI from data.ts, so the SLA-breach tile and
    // the pending-approval count were fiction.
    [stats, live.cases, live.drafts] = await Promise.all([
      endpoints.stats(),
      endpoints.cases('?limit=50'),
      endpoints.drafts(),
    ]);
    live.connected = true;
  } catch (err) {
    live.connected = false;
    const feed = document.getElementById('live-feed');
    if (feed) feed.innerHTML = errorPanel(describeError(err), 'renderDashboard()');
    return;
  }

  setText('kpi-high', stats.high_priority);
  setText('kpi-medium', stats.medium_priority);
  setText('kpi-sla', stats.sla_breaches);
  setText('kpi-pending', stats.pending_approvals);
  setText('kpi-arrivals', stats.upcoming_arrivals);
  setText('kpi-followups', stats.pending_followups);
  setText('kpi-active', stats.active_patients);
  setText('kpi-payment', PAYMENTS.length); // payments view not yet wired

  setText('badge-cases', live.cases.length);
  setText('badge-approvals', stats.pending_approvals);
  setText('badge-payments', PAYMENTS.length);
  setText('badge-taxi', TAXI_BOOKINGS.filter(t => t.status === 'requested').length);
  setText('badge-followups', stats.pending_followups);

  // An SLA breach means a patient has waited past the promised response
  // window with no reply. It leads the feed regardless of recency.
  const ordered = [...live.cases].sort((a, b) => Number(!!b.sla_breached) - Number(!!a.sla_breached));

  const feed = document.getElementById('live-feed')!;
  feed.innerHTML = ordered.length === 0
    ? '<div class="feed-item"><div class="feed-body">No open cases.</div></div>'
    : ordered.slice(0, 8).map(c => `
      <div class="feed-item ${c.sla_breached ? 'sla-breach' : ''}" style="cursor:pointer" onclick="openCase('${escapeHtml(c.id)}')">
        <div class="feed-avatar" style="background:${avatarColour(c.id)}">${escapeHtml(initials(c.name))}</div>
        <div class="feed-body">
          <div class="feed-name">${escapeHtml(c.name)}${c.sla_breached ? ' <span class="sla-tag">SLA</span>' : ''}<span class="feed-country">${escapeHtml(c.country || '')}</span></div>
          <div class="feed-preview">${escapeHtml(c.health_condition || 'No condition recorded')} · ${escapeHtml(c.channel || '')}</div>
        </div>
        <div class="feed-meta">
          <span class="feed-time">${timeAgo(c.updated_at)}</span>
          ${priorityBadge(c.priority || 'MEDIUM')}
        </div>
      </div>`).join('');

  const stages = document.getElementById('pipeline-stages');
  if (stages) {
    // Funnel counts come from the live case set rather than a fixture.
    const counts = new Map<string, number>();
    for (const c of live.cases) counts.set(c.status, (counts.get(c.status) || 0) + 1);

    stages.innerHTML = INSIGHTS_DATA.conversionStages.map(stage => {
      const count = counts.get(stage.label.toLowerCase().replace(/ /g, '_')) ?? 0;
      return `
        <div class="pipeline-stage">
          <div class="stage-dot" style="background:${stage.color}"></div>
          <div class="stage-label">${escapeHtml(stage.label)}</div>
          <div class="stage-count">${count}</div>
        </div>`;
    }).join('');
  }
}

// ============================================================
// CASES TABLE
// ============================================================

async function renderCases(filterStatus = '', filterPriority = '', filterChannel = '', search = '') {
  const container = document.getElementById('cases-table-container');
  if (!container) return;

  // Filtering happens server-side so the browser never holds more of the
  // patient register than the person is actually looking at.
  const params = new URLSearchParams();
  if (filterStatus) params.set('status', filterStatus);
  if (filterPriority) params.set('priority', filterPriority);
  if (filterChannel) params.set('channel', filterChannel);
  if (search) params.set('search', search);
  params.set('limit', '100');

  try {
    live.cases = await endpoints.cases(`?${params.toString()}`);
  } catch (err) {
    container.innerHTML = errorPanel(describeError(err), 'applyFilters()');
    return;
  }

  if (live.cases.length === 0) {
    container.innerHTML = '<p style="padding:24px;color:var(--text-muted)">No cases match these filters.</p>';
    return;
  }

  container.innerHTML = `
    <table class="cases-table">
      <thead><tr>
        <th>Patient</th><th>Country / City</th><th>Condition</th><th>Channel</th>
        <th>Priority</th><th>Status</th><th>Last Update</th>
      </tr></thead>
      <tbody>
        ${live.cases.map(c => `
          <tr onclick="openCase('${escapeHtml(c.id)}')" class="${c.sla_breached ? 'sla-row' : ''}">
            <td class="patient-name">
              <div style="display:flex;align-items:center;gap:8px">
                <div class="feed-avatar" style="background:${avatarColour(c.id)};width:28px;height:28px;font-size:11px">${escapeHtml(initials(c.name))}</div>
                ${escapeHtml(c.name)}${c.sla_breached ? ' <span class="sla-tag">SLA</span>' : ''}
              </div>
            </td>
            <td>${escapeHtml(c.country || '')}<br><span style="color:var(--text-muted);font-size:11px">${escapeHtml(c.city || '')}</span></td>
            <td>${escapeHtml(c.health_condition || '')}</td>
            <td>${channelIcon(c.channel || '')} ${escapeHtml(c.channel || '')}</td>
            <td>${priorityBadge(c.priority || 'MEDIUM')}</td>
            <td>${statusPill(c.status)}</td>
            <td style="color:var(--text-muted)">${timeAgo(c.updated_at)}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

function applyFilters() {
  const status = (document.getElementById('filter-status') as HTMLSelectElement)?.value;
  const priority = (document.getElementById('filter-priority') as HTMLSelectElement)?.value;
  const channel = (document.getElementById('filter-channel') as HTMLSelectElement)?.value;
  const search = (document.getElementById('case-search') as HTMLInputElement)?.value;
  renderCases(status, priority, channel, search);
}

document.getElementById('filter-status')?.addEventListener('change', applyFilters);
document.getElementById('filter-priority')?.addEventListener('change', applyFilters);
document.getElementById('filter-channel')?.addEventListener('change', applyFilters);
document.getElementById('case-search')?.addEventListener('input', applyFilters);
document.getElementById('export-cases-btn')?.addEventListener('click', () => {
  // Exports what is currently on screen. This previously exported the
  // demo fixtures regardless of what the user was looking at.
  if (live.cases.length === 0) { toast('Nothing to export.', 'warning'); return; }
  exportCSV(live.cases as unknown as Record<string, unknown>[], 'vaidyagrama_cases.csv');
});

// ============================================================
// APPROVALS
// ============================================================

async function renderApprovals() {
  const container = document.getElementById('approvals-list');
  if (!container) return;

  try {
    live.drafts = await endpoints.drafts();
  } catch (err) {
    container.innerHTML = errorPanel(describeError(err), 'renderApprovals()');
    return;
  }

  if (live.drafts.length === 0) {
    container.innerHTML = '<p style="padding:24px;color:var(--text-muted)">No drafts awaiting review.</p>';
    return;
  }

  container.innerHTML = live.drafts.map(d => {
    const confidence = typeof d.confidence_score === 'number' ? Math.round(d.confidence_score) : null;

    // Confidence and tier are what the autonomy engine decided. Showing
    // them lets staff calibrate how closely to read a draft instead of
    // treating every one identically — an 'escalate' draft is one the AI
    // itself judged unsafe to send, and needs the most scrutiny.
    const confidenceTag = confidence === null
      ? ''
      : `<span class="ai-tag" title="Autonomy confidence score">Confidence ${confidence}%</span>`;

    const tierTag = d.autonomy_tier === 'escalate'
      ? '<span class="ai-tag" style="background:#fdecec;color:#9b1c1c" title="The AI declined to answer this — a human reply is required">AI escalated</span>'
      : '';

    const reasons = Array.isArray(d.decision_reasons) && d.decision_reasons.length > 0
      ? `<details style="margin-top:8px;font-size:12px;color:var(--text-muted)">
           <summary style="cursor:pointer">Why this score?</summary>
           <ul style="margin:6px 0 0 18px">${d.decision_reasons.map(r => `<li>${escapeHtml(r)}</li>`).join('')}</ul>
         </details>`
      : '';

    return `
    <div class="approval-card" id="approval-${escapeHtml(d.id)}">
      <div class="approval-header">
        <div>
          <div class="approval-patient">
            ${priorityBadge(d.priority || 'MEDIUM')} ${escapeHtml(d.name || 'Unknown patient')}
            ${d.country ? `· ${escapeHtml(d.country)}` : ''}
          </div>
          <div class="approval-meta">
            ${escapeHtml(d.health_condition || 'No condition recorded')} · via ${escapeHtml(d.channel || 'unknown channel')} · generated ${timeAgo(d.created_at)}
          </div>
        </div>
        <div class="ai-tags">${tierTag}${confidenceTag}</div>
      </div>
      <div class="approval-body">
        <div class="draft-label">AI Draft Response</div>
        <div class="draft-content" id="draft-view-${escapeHtml(d.id)}" style="white-space:pre-wrap">${escapeHtml(d.ai_generated_content)}</div>
        <textarea class="draft-editable" id="draft-edit-${escapeHtml(d.id)}" style="display:none">${escapeHtml(d.ai_generated_content)}</textarea>
        <div class="approval-actions">
          <button class="btn btn-primary" onclick="approveReply('${escapeHtml(d.id)}')">Approve &amp; Send</button>
          <button class="btn" onclick="editReply('${escapeHtml(d.id)}')">Edit Draft</button>
          <button class="btn btn-danger" onclick="rejectReply('${escapeHtml(d.id)}')">Reject</button>
        </div>
        ${reasons}
      </div>
    </div>`;
  }).join('');
}

(window as any).approveReply = async (id: string) => {
  const card = document.getElementById(`approval-${id}`);
  const buttons = card?.querySelectorAll<HTMLButtonElement>('button') ?? [];
  buttons.forEach(b => { b.disabled = true; });

  const approveBtn = buttons[0];
  if (approveBtn) approveBtn.textContent = 'Sending…';

  // If the draft was edited, send the edited text — not the original.
  const editor = document.getElementById(`draft-edit-${id}`) as HTMLTextAreaElement | null;
  const view = document.getElementById(`draft-view-${id}`);
  const wasEdited = editor && view && (editor.style.display !== 'none' || editor.dataset.dirty === '1');
  const content = wasEdited ? editor!.value : undefined;

  try {
    const result = await endpoints.approveDraft(id, content);

    // The API reports delivery separately from success, because approval
    // used to update the record without contacting the patient at all.
    // The card is only removed once the message has actually gone out.
    if (result.delivered) {
      card?.remove();
      toast(`Sent to patient via ${result.channel || 'their preferred channel'}.`);
      renderDashboard();
    } else {
      buttons.forEach(b => { b.disabled = false; });
      if (approveBtn) approveBtn.textContent = 'Approve & Send';
      toast('Approved, but delivery did not complete. The draft stays in the queue.', 'warning');
    }
  } catch (err) {
    buttons.forEach(b => { b.disabled = false; });
    if (approveBtn) approveBtn.textContent = 'Approve & Send';

    // The draft must remain visible on failure. Removing it optimistically
    // would leave a patient with no reply and no one aware of it.
    toast(`Not sent: ${describeError(err)}`, 'warning');
  }
};

(window as any).rejectReply = async (id: string) => {
  const reason = window.prompt('Why is this draft being rejected? (helps the AI improve)') ?? undefined;
  if (reason === undefined) return; // cancelled

  const card = document.getElementById(`approval-${id}`);
  try {
    await endpoints.rejectDraft(id, reason);
    card?.remove();
    toast('Draft rejected. Please reply to this patient manually.', 'warning');
    renderDashboard();
  } catch (err) {
    toast(`Could not reject: ${describeError(err)}`, 'warning');
  }
};

(window as any).editReply = (id: string) => {
  const view = document.getElementById(`draft-view-${id}`);
  const edit = document.getElementById(`draft-edit-${id}`) as HTMLTextAreaElement;
  if (!view || !edit) return;

  if (view.style.display !== 'none') {
    view.style.display = 'none';
    edit.style.display = 'block';
    edit.focus();
  } else {
    edit.dataset.dirty = '1';
    view.style.display = 'block';
    view.textContent = edit.value;
    edit.style.display = 'none';
    toast('Draft updated. Click Approve & Send to deliver it.', 'warning');
  }
};

// ============================================================
// PAYMENTS
// ============================================================

function renderPayments() {
  const container = document.getElementById('payments-list')!;
  container.innerHTML = PAYMENTS.map(p => `
    <div class="payment-card">
      <div class="payment-icon">💳</div>
      <div class="payment-body">
        <div class="payment-patient">${p.patient} · ${p.country}</div>
        <div class="payment-ref">${p.method} · Ref: ${p.ref}</div>
        <div style="display:flex;align-items:center;gap:10px;margin-top:6px">
          <span class="badge badge-green">AI Confidence: ${Math.round(p.confidence*100)}%</span>
          <span style="font-size:11px;color:var(--text-muted)">Detected ${p.detected}</span>
        </div>
      </div>
      <div>
        <div class="payment-amount">${p.amount}</div>
        <div class="payment-conf">${p.currency}</div>
      </div>
      <div class="payment-actions">
        <button class="btn btn-primary btn-sm" onclick="verifyPayment('${p.id}')">✅ Verify</button>
        <button class="btn btn-danger btn-sm" onclick="rejectPayment('${p.id}')">✕ Flag</button>
      </div>
    </div>`).join('');
}

(window as any).verifyPayment = (id: string) => toast(`Payment ${id} verified. Case status → payment_received.`);
(window as any).rejectPayment = (id: string) => toast(`Payment ${id} flagged for review.`, 'warning');

// ============================================================
// PATIENT JOURNEY
// ============================================================

const JOURNEY_STAGES = ['inquiry','admission_evaluation','consultation_scheduled','consultation_completed','booking','travel_preparation','airport_pickup','arrival','orientation','treatment_stay','discharge','post_discharge_followup'];
const JOURNEY_LABELS: Record<string,string> = {
  inquiry:'Inquiry', admission_evaluation:'Admission Evaluation', consultation_scheduled:'Consultation Scheduled',
  consultation_completed:'Consultation Done', booking:'Booking', travel_preparation:'Travel Preparation',
  airport_pickup:'Airport Pickup', arrival:'Arrival', orientation:'Orientation',
  treatment_stay:'Treatment Stay', discharge:'Discharge', post_discharge_followup:'Post-Discharge Follow-up',
};
const JOURNEY_ICONS: Record<string,string> = {
  inquiry:'📩', admission_evaluation:'🩺', consultation_scheduled:'📅', consultation_completed:'✅',
  booking:'📋', travel_preparation:'✈️', airport_pickup:'🚕', arrival:'🏥',
  orientation:'🧭', treatment_stay:'🧘', discharge:'🏠', post_discharge_followup:'📬',
};

const PATIENT_JOURNEYS = [
  { patient:'Akira Tanaka', country:'🇯🇵 JP', caseId:'C004', currentStage:'travel_preparation', color:'#238636', stages:[{stage:'inquiry',entered:'Feb 28',completed:'Feb 28'},{stage:'admission_evaluation',entered:'Mar 1',completed:'Mar 3'},{stage:'consultation_scheduled',entered:'Mar 3',completed:'Mar 3'},{stage:'consultation_completed',entered:'Mar 3',completed:'Mar 4'},{stage:'booking',entered:'Mar 3',completed:'Mar 8'},{stage:'travel_preparation',entered:'Mar 8',completed:null}] },
  { patient:'Fatima Al-Rashid', country:'🇦🇪 UAE', caseId:'C007', currentStage:'travel_preparation', color:'#d29922', stages:[{stage:'inquiry',entered:'Mar 2',completed:'Mar 2'},{stage:'consultation_scheduled',entered:'Mar 3',completed:'Mar 4'},{stage:'consultation_completed',entered:'Mar 4',completed:'Mar 5'},{stage:'booking',entered:'Mar 5',completed:'Mar 9'},{stage:'travel_preparation',entered:'Mar 9',completed:null}] },
  { patient:'Anke Petersen', country:'🇩🇪 DE', caseId:'C009', currentStage:'airport_pickup', color:'#238636', stages:[{stage:'inquiry',entered:'Feb 20',completed:'Feb 20'},{stage:'booking',entered:'Feb 24',completed:'Feb 28'},{stage:'travel_preparation',entered:'Feb 28',completed:'Mar 8'},{stage:'airport_pickup',entered:'Mar 12',completed:null}] },
  { patient:'James Wright', country:'🇦🇺 AU', caseId:'C010', currentStage:'treatment_stay', color:'#1f6feb', stages:[{stage:'inquiry',entered:'Feb 10',completed:'Feb 10'},{stage:'booking',entered:'Feb 14',completed:'Feb 18'},{stage:'travel_preparation',entered:'Feb 18',completed:'Mar 1'},{stage:'airport_pickup',entered:'Mar 5',completed:'Mar 5'},{stage:'arrival',entered:'Mar 5',completed:'Mar 5'},{stage:'orientation',entered:'Mar 6',completed:'Mar 6'},{stage:'treatment_stay',entered:'Mar 6',completed:null}] },
  { patient:'Keiko Yamamoto', country:'🇯🇵 JP', caseId:'C011', currentStage:'post_discharge_followup', color:'#d29922', stages:[{stage:'inquiry',entered:'Feb 1',completed:'Feb 1'},{stage:'booking',entered:'Feb 5',completed:'Feb 10'},{stage:'arrival',entered:'Feb 15',completed:'Feb 15'},{stage:'treatment_stay',entered:'Feb 15',completed:'Mar 8'},{stage:'discharge',entered:'Mar 8',completed:'Mar 8'},{stage:'post_discharge_followup',entered:'Mar 15',completed:null}] },
  { patient:'Margaret Sullivan', country:'🇬🇧 UK', caseId:'C001', currentStage:'inquiry', color:'#8957e5', stages:[{stage:'inquiry',entered:'Mar 12',completed:null}] },
];

function renderJourney() {
  const container = document.getElementById('journey-content')!;
  container.innerHTML = `<div class="journey-grid">${PATIENT_JOURNEYS.map(p => {
    const completedCount = p.stages.filter(s => s.completed).length;
    const progress = Math.round((completedCount / JOURNEY_STAGES.length) * 100);
    return `
      <div class="journey-card">
        <div class="journey-card-header">
          <div style="display:flex;align-items:center;gap:10px">
            <div class="feed-avatar" style="background:${p.color};width:36px;height:36px;font-size:13px">${p.patient.split(' ').map(n=>n[0]).join('')}</div>
            <div>
              <div class="journey-patient-name">${p.patient}</div>
              <div class="journey-patient-meta">${p.country} · Case #${p.caseId}</div>
            </div>
          </div>
          <div class="journey-progress">
            <div class="journey-progress-bar"><div class="journey-progress-fill" style="width:${progress}%;background:${p.color}"></div></div>
            <span class="journey-progress-text">${progress}%</span>
          </div>
        </div>
        <div class="journey-timeline">
          ${JOURNEY_STAGES.map((stage, i) => {
            const sd = p.stages.find(s => s.stage === stage);
            const isCompleted = !!sd?.completed;
            const isCurrent = stage === p.currentStage && !sd?.completed;
            let cls = 'pending';
            if (isCompleted) cls = 'completed';
            else if (isCurrent) cls = 'current';
            return `
              <div class="journey-step ${cls}">
                <div class="journey-step-connector ${i === 0 ? 'first' : ''}"></div>
                <div class="journey-step-dot ${cls}">${isCompleted ? '✓' : isCurrent ? JOURNEY_ICONS[stage] : ''}</div>
                <div class="journey-step-content">
                  <div class="journey-step-label">${JOURNEY_LABELS[stage]}</div>
                  <div class="journey-step-date">${sd ? `${sd.entered}${sd.completed ? ' → '+sd.completed : ' · In progress'}` : '—'}</div>
                </div>
              </div>`;
          }).join('')}
        </div>
      </div>`;
  }).join('')}</div>`;
}

// ============================================================
// CONSULTATIONS
// ============================================================

function renderConsultations() {
  const container = document.getElementById('consultations-content')!;
  const modeIcon: Record<string,string> = { ZOOM:'📹', WHATSAPP_VIDEO:'💬', GOOGLE_MEET:'📅', SKYPE:'💻', ONSITE:'🏥' };
  container.innerHTML = `
    <table class="cases-table">
      <thead><tr>
        <th>Patient</th><th>Vaidya</th><th>Scheduled</th><th>Mode</th><th>Duration</th><th>Status</th><th>Fee</th><th>Actions</th>
      </tr></thead>
      <tbody>
        ${CONSULTATIONS.map(c => `
          <tr>
            <td>${c.name} <span style="color:var(--text-muted);font-size:11px">${c.country}</span></td>
            <td>${c.vaidya}</td>
            <td style="font-size:12px">${c.scheduled}</td>
            <td>${modeIcon[c.mode] || '📅'} ${c.mode.replace(/_/g,' ')}</td>
            <td>${c.duration} min</td>
            <td><span class="status-pill ${c.status.toLowerCase()}">${c.status}</span></td>
            <td>
              ${c.fee}<br>
              <span style="font-size:11px;color:${c.fee_collected?'var(--accent-green-light)':'var(--text-muted)'}">
                ${c.fee_collected?'✅ Collected':'⏳ Pending'}
              </span>
            </td>
            <td>
              ${c.status === 'SCHEDULED' ? `
                <button class="btn btn-sm" onclick="toast('Opening meeting link...')">🔗 Join</button>
                <button class="btn btn-sm" onclick="toast('Marked as completed','success')">✅ Done</button>
              ` : c.notes ? `<span class="consult-notes">${c.notes}</span>` : '—'}
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

document.getElementById('new-consult-btn')?.addEventListener('click', () => {
  toast('Consultation scheduler opening... (Connect API to enable)', 'warning');
});

// ============================================================
// TAXI
// ============================================================

function renderTaxi() {
  const container = document.getElementById('taxi-content')!;
  container.innerHTML = `<div class="taxi-grid">${TAXI_BOOKINGS.map(t => `
    <div class="taxi-card ${t.status}">
      <div class="taxi-card-header">
        <div class="taxi-status-badge ${t.status}">${t.status === 'booked' ? '🚕 Booked' : t.status === 'dispatched' ? '📍 Dispatched' : '⏳ Requested'}</div>
        <span style="font-size:11px;color:var(--text-muted)">#${t.id}</span>
      </div>
      <div class="taxi-patient"><strong>${t.patient}</strong> · ${t.country}<br><span style="font-size:12px;color:var(--text-muted)">${t.phone}</span></div>
      <div class="taxi-details">
        <div class="taxi-detail-row"><span class="taxi-detail-icon">✈️</span><span class="taxi-detail-text">${t.flight} · ${t.arrival}</span></div>
        <div class="taxi-detail-row"><span class="taxi-detail-icon">📍</span><span class="taxi-detail-text">${t.pickup} · ${t.distance}</span></div>
        <div class="taxi-detail-row"><span class="taxi-detail-icon">💰</span><span class="taxi-detail-text">Est. fare: ${t.fare}</span></div>
        ${t.driver ? `<div class="taxi-detail-row driver-info"><span class="taxi-detail-icon">👤</span><span class="taxi-detail-text"><strong>${t.driver}</strong> · ${t.driverPhone}</span></div>` : ''}
      </div>
      <div class="taxi-actions">
        ${t.status === 'requested' ? `
          <button class="btn btn-primary btn-sm" onclick="assignDriver('${t.id}')">👤 Assign Driver</button>
          <button class="btn btn-danger btn-sm" onclick="toast('Taxi cancelled','warning')">✕ Cancel</button>` :
        t.status === 'booked' ? `
          <button class="btn btn-gold btn-sm" onclick="dispatchTaxi('${t.id}')">📍 Dispatch Now</button>
          <button class="btn btn-sm" onclick="toast('Reminder sent to ${t.patient}')">📱 Send Reminder</button>` :
        `<button class="btn btn-primary btn-sm" onclick="confirmArrival('${t.id}')">✅ Confirm Arrival</button>`}
      </div>
    </div>`).join('')}</div>`;
}

(window as any).assignDriver = (id: string) => toast(`Driver assignment opened for taxi #${id} (Demo)`);
(window as any).dispatchTaxi = (id: string) => toast(`🚕 Taxi #${id} dispatched!`);
(window as any).confirmArrival = (_id: string) => toast(`✅ Patient picked up. Status → patient_arrived.`);

// ============================================================
// OCCUPANCY & REVENUE
// ============================================================

function renderOccupancy() {
  const totalRevenue = OCCUPANCY.reduce((s,o) => s + (o.revenue||0), 0);
  const totalDays = OCCUPANCY.reduce((s,o) => s + (o.days||0), 0);
  const occupied = OCCUPANCY.filter(o => !o.checkOut || o.checkOut === '—').length;

  const summaryEl = document.getElementById('occupancy-summary')!;
  summaryEl.innerHTML = `
    <div class="occ-kpi"><div class="occ-kpi-value">₹${totalRevenue.toLocaleString('en-IN')}</div><div class="occ-kpi-label">Total Revenue (Shown)</div></div>
    <div class="occ-kpi"><div class="occ-kpi-value">${totalDays}</div><div class="occ-kpi-label">Total Patient Days</div></div>
    <div class="occ-kpi"><div class="occ-kpi-value">${occupied}</div><div class="occ-kpi-label">Currently Occupied</div></div>
    <div class="occ-kpi"><div class="occ-kpi-value">${OCCUPANCY.length}</div><div class="occ-kpi-label">Total Records</div></div>`;

  const container = document.getElementById('occupancy-content')!;
  container.innerHTML = `
    <table class="cases-table">
      <thead><tr>
        <th>Patient</th><th>Country</th><th>Room</th><th>Check-In</th><th>Check-Out</th><th>Rate/Day</th><th>Discount</th><th>Days</th><th>Revenue</th>
      </tr></thead>
      <tbody>
        ${OCCUPANCY.map(o => `
          <tr>
            <td>${o.name}</td>
            <td>${o.country}</td>
            <td><strong>${o.room}</strong></td>
            <td>${o.checkIn}</td>
            <td>${o.checkOut || '<span style="color:var(--accent-green-light)">Active</span>'}</td>
            <td>₹${o.rate.toLocaleString('en-IN')}</td>
            <td>${o.discount}%</td>
            <td>${o.days || '<span style="color:var(--text-muted)">Ongoing</span>'}</td>
            <td style="color:var(--accent-green-light);font-weight:600">${o.revenue ? '₹'+o.revenue.toLocaleString('en-IN') : '—'}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

document.getElementById('export-occupancy-btn')?.addEventListener('click', () => exportCSV(OCCUPANCY as unknown as Record<string,unknown>[], 'vaidyagrama_occupancy.csv'));

// ============================================================
// FOLLOW-UPS
// ============================================================

function renderFollowups() {
  const container = document.getElementById('followups-content')!;
  const typeIcon: Record<string,string> = { WELFARE_CHECK:'💚', ANNUAL_REMINDER:'📅', MEDICINE_REQUEST:'💊', CONSULTATION_FOLLOWUP:'🩺', GENERAL:'📬' };
  container.innerHTML = `
    <table class="cases-table">
      <thead><tr>
        <th>Patient</th><th>Country</th><th>Type</th><th>Scheduled</th><th>Status</th><th>Content</th><th>Forwarded To</th><th>Actions</th>
      </tr></thead>
      <tbody>
        ${FOLLOWUPS.map(f => `
          <tr>
            <td>${f.name}</td>
            <td>${f.country}</td>
            <td>${typeIcon[f.type]||'📬'} ${f.type.replace(/_/g,' ')}</td>
            <td>${f.scheduled}</td>
            <td><span class="status-pill ${f.status.toLowerCase()}">${f.status}</span></td>
            <td style="max-width:200px;font-size:12px">${f.content}</td>
            <td style="font-size:11px;color:var(--text-muted)">${f.forwarded_to||'—'}</td>
            <td>
              ${f.status==='PENDING' ? `<button class="btn btn-primary btn-sm" onclick="sendFollowup('${f.id}')">📤 Send</button>` : '—'}
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

(window as any).sendFollowup = (id: string) => toast(`Follow-up ${id} queued for sending.`);
document.getElementById('new-followup-btn')?.addEventListener('click', () => { toast('Manual follow-up creation — connect API to enable.', 'warning'); });

// ============================================================
// ANALYTICS / INSIGHTS
// ============================================================

function renderInsights() {
  const container = document.getElementById('insights-content')!;
  container.innerHTML = `
    <div class="insights-grid">
      <div class="insight-card">
        <div class="insight-title">Top Health Conditions</div>
        ${INSIGHTS_DATA.conditions.map(c => `<div class="bar-row"><div class="bar-label">${c.label}</div><div class="bar-track"><div class="bar-fill" style="width:${c.value}%"></div></div><div class="bar-value">${c.value}%</div></div>`).join('')}
      </div>
      <div class="insight-card">
        <div class="insight-title">Inquiries by Country</div>
        ${INSIGHTS_DATA.countries.map(c => `<div class="bar-row"><div class="bar-label">${c.label}</div><div class="bar-track"><div class="bar-fill" style="width:${c.value*4.5}%;background:linear-gradient(90deg,var(--accent-purple),var(--accent-blue))"></div></div><div class="bar-value">${c.value}%</div></div>`).join('')}
      </div>
      <div class="insight-card">
        <div class="insight-title">Referral Sources</div>
        ${INSIGHTS_DATA.referrals.map(r => `<div class="bar-row"><div class="bar-label">${r.label}</div><div class="bar-track"><div class="bar-fill" style="width:${r.value*3.5}%;background:linear-gradient(90deg,var(--accent-green-light),var(--accent-blue))"></div></div><div class="bar-value">${r.value}</div></div>`).join('')}
      </div>
      <div class="insight-card">
        <div class="insight-title">Conversion Funnel</div>
        ${INSIGHTS_DATA.conversionStages.map(s => `<div class="bar-row"><div class="bar-label">${s.label}</div><div class="bar-track"><div class="bar-fill" style="width:${(s.count/58)*100}%;background:${s.color}"></div></div><div class="bar-value">${s.count}</div></div>`).join('')}
      </div>
      <div class="insight-card">
        <div class="insight-title">Key Metrics</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-top:12px">
          <div class="metric-box"><div class="metric-val">${INSIGHTS_DATA.avgStay}<span style="font-size:14px">d</span></div><div class="metric-label">Avg Stay Duration</div></div>
          <div class="metric-box"><div class="metric-val">${INSIGHTS_DATA.avgResponseHrs}<span style="font-size:14px">h</span></div><div class="metric-label">Avg First Response</div></div>
          <div class="metric-box"><div class="metric-val" style="color:var(--accent-red)">${INSIGHTS_DATA.slaBreaches}</div><div class="metric-label">SLA Breaches (Month)</div></div>
          <div class="metric-box"><div class="metric-val" style="color:var(--accent-green-light)">${Math.round((8/58)*100)}%</div><div class="metric-label">Booking Conversion</div></div>
        </div>
      </div>
    </div>`;
}

// ============================================================
// KNOWLEDGE BASE
// ============================================================

const KB_ITEMS = [
  { icon:'🏡', title:'About Vaidyagrama', desc:'NABH-accredited, 40+ acres, Coimbatore, Tamil Nadu–Kerala border.', updated:'Updated 2 days ago' },
  { icon:'💊', title:'Treatments & Therapies', desc:'Full Panchakarma list — Abhyanga, Sirodhara, Virechana, Nasya, Vasti and 18 more.', updated:'Updated 1 week ago' },
  { icon:'🏥', title:'Conditions Treated', desc:'Back pain, arthritis, psoriasis, diabetes, stress, weight, sciatica, skin, neurological, cancer support.', updated:'Updated 3 days ago' },
  { icon:'📋', title:'Admission Policies', desc:'What to bring, clothing etiquette, diet rules, items not allowed, international traveller extras.', updated:'Updated 3 days ago' },
  { icon:'❓', title:'FAQ — Patients', desc:'45 frequently asked questions about treatments, conditions, and Ayurveda.', updated:'Updated 5 days ago' },
  { icon:'📅', title:'Consultation Process', desc:'Free 15-min chat, paid 30-min session. Online via Zoom/Meet/WhatsApp/Skype.', updated:'Updated 1 week ago' },
  { icon:'✈️', title:'Travel Information', desc:'Airports (Coimbatore 34km ₹1,300 · Kochi 141km ₹5,000), visa info (medical visa required), weather.', updated:'Updated 3 days ago' },
  { icon:'🎓', title:'Programs & Retreats', desc:'Ayurveda Stay, Summer Retreat, Wellness Retreat, Diabetes Care, Stay+Work, Paricharaka.', updated:'Updated 1 week ago' },
];

function renderKnowledge() {
  document.getElementById('knowledge-content')!.innerHTML = `
    <div class="kb-grid">
      ${KB_ITEMS.map(k => `<div class="kb-item"><div class="kb-icon">${k.icon}</div><div class="kb-title">${k.title}</div><div class="kb-desc">${k.desc}</div><div class="kb-updated">${k.updated}</div></div>`).join('')}
    </div>`;
}

// ============================================================
// TEMPLATES
// ============================================================

function renderTemplates() {
  const container = document.getElementById('templates-content')!;
  container.innerHTML = `
    <div class="template-grid">
      ${TEMPLATES.map(t => `
        <div class="template-card">
          <div class="template-header">
            <div>
              <div class="template-name">${t.name}</div>
              <div class="template-category">${t.category}</div>
            </div>
            <span class="badge ${t.is_active ? 'badge-green' : 'badge-low'}">${t.is_active ? 'Active' : 'Inactive'}</span>
          </div>
          <div class="template-subject">Subject: <em>${t.subject}</em></div>
          <div class="template-preview">${t.body.substring(0,100)}...</div>
          <div class="template-actions">
            <button class="btn btn-sm" onclick="editTemplate('${t.id}')">✏️ Edit</button>
            <button class="btn btn-sm" onclick="toast('Template duplicated.')">📋 Duplicate</button>
          </div>
        </div>`).join('')}
    </div>`;
}

(window as any).editTemplate = (id: string) => toast(`Template editor for ${id} — connect API to enable`, 'warning');
document.getElementById('new-template-btn')?.addEventListener('click', () => toast('New template creation — connect API to enable.', 'warning'));

// ============================================================
// AUTOMATIONS
// ============================================================

function renderAutomations() {
  const container = document.getElementById('automations-content')!;
  container.innerHTML = `
    <div class="auto-list">
      ${AUTOMATIONS.map(a => `
        <div class="auto-card">
          <div class="auto-toggle">
            <label class="toggle-switch">
              <input type="checkbox" ${a.status ? 'checked' : ''} onchange="toggleAutomation('${a.id}',this.checked)">
              <span class="toggle-slider"></span>
            </label>
          </div>
          <div class="auto-body">
            <div class="auto-name">${a.name}</div>
            <div class="auto-trigger">⚡ Trigger: ${a.trigger}</div>
          </div>
          <div class="auto-stats">
            <span class="auto-runs">▶ Ran ${a.runs}×</span>
            <span class="auto-last">Last: ${a.last_run}</span>
          </div>
        </div>`).join('')}
    </div>`;
}

(window as any).toggleAutomation = (id: string, active: boolean) => toast(`Automation ${id} ${active ? 'enabled' : 'disabled'}.`);

// ============================================================
// STAFF
// ============================================================

function renderStaff() {
  const container = document.getElementById('staff-content')!;
  container.innerHTML = `
    <table class="cases-table">
      <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th>Role</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>
        ${STAFF.map(s => `
          <tr>
            <td><div style="display:flex;align-items:center;gap:8px"><div class="feed-avatar" style="background:#1f6feb;width:28px;height:28px;font-size:11px">${s.name.split(' ').map(n=>n[0]).join('')}</div>${s.name}</div></td>
            <td>${s.email}</td>
            <td>${s.phone}</td>
            <td>${s.role}</td>
            <td><span class="ai-tag">${s.department}</span></td>
            <td><span class="status-pill ${s.is_active ? 'booking_confirmed' : 'closed'}">${s.is_active ? 'Active' : 'Inactive'}</span></td>
            <td>
              <button class="btn btn-sm" onclick="toast('Staff editor for ${s.name}','warning')">✏️ Edit</button>
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

document.getElementById('new-staff-btn')?.addEventListener('click', () => toast('New staff form — connect API to enable.', 'warning'));

// ============================================================
// INTEGRATIONS
// ============================================================

function renderIntegrations() {
  const container = document.getElementById('integrations-content')!;
  container.innerHTML = `
    <div class="integration-grid">
      ${INTEGRATIONS.map(i => `
        <div class="integration-card ${i.is_active ? 'connected' : 'disconnected'}">
          <div class="integration-icon">${i.icon}</div>
          <div class="integration-body">
            <div class="integration-name">${i.name}</div>
            <div class="integration-detail">${i.detail}</div>
            <div class="integration-status ${i.is_active ? 'ok' : 'err'}">
              ${i.is_active ? '● Connected' : '○ Not Configured'}
            </div>
          </div>
          <div class="integration-actions">
            <button class="btn btn-sm" onclick="configureIntegration('${i.service}')">⚙️ Configure</button>
            ${i.is_active ? `<button class="btn btn-sm" onclick="toast('Connection test passed ✅')">🔧 Test</button>` : ''}
          </div>
        </div>`).join('')}
    </div>`;
}

(window as any).configureIntegration = (service: string) => toast(`Configure ${service} — add API keys in .env and restart server.`, 'warning');

// ============================================================
// AUDIT LOG
// ============================================================

function renderAuditLog(filterType = '') {
  let data = AUDIT_LOGS;
  if (filterType) data = data.filter(a => a.action === filterType);
  document.getElementById('audit-content')!.innerHTML = `
    <div class="audit-table-wrap">
      <table class="audit-table">
        <thead><tr><th>⬤</th><th>Action</th><th>Patient</th><th>Actor</th><th>Details</th><th>Time</th></tr></thead>
        <tbody>
          ${data.map(a => `
            <tr class="audit-row ${a.actorType.toLowerCase()}">
              <td class="audit-icon">${a.icon}</td>
              <td><span class="audit-action-badge ${a.action}">${a.action.replace(/_/g,' ')}</span></td>
              <td class="audit-patient">${a.patient} <span class="audit-case">#${a.caseId}</span></td>
              <td><span class="audit-actor-badge ${a.actorType.toLowerCase()}">${a.actorType}</span> ${a.actor}</td>
              <td class="audit-details">${a.details}</td>
              <td class="audit-time">${a.time}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

document.getElementById('audit-filter-type')?.addEventListener('change', () => {
  renderAuditLog((document.getElementById('audit-filter-type') as HTMLSelectElement).value);
});
document.getElementById('export-audit-btn')?.addEventListener('click', () => exportCSV(AUDIT_LOGS as unknown as Record<string,unknown>[], 'vaidyagrama_audit.csv'));

// ============================================================
// SETTINGS
// ============================================================

function renderSettings() {
  const container = document.getElementById('settings-content')!;
  container.innerHTML = `
    <div class="settings-list">
      ${SETTINGS.map(s => `
        <div class="setting-row">
          <div class="setting-info">
            <div class="setting-label">${s.label}</div>
            <div class="setting-desc">${s.description}</div>
          </div>
          <div class="setting-control">
            ${s.value === 'true' || s.value === 'false'
              ? `<label class="toggle-switch"><input type="checkbox" ${s.value==='true'?'checked':''} onchange="saveSetting('${s.key}',this.checked)"><span class="toggle-slider"></span></label>`
              : `<div style="display:flex;align-items:center;gap:8px">
                  <input class="setting-input" type="text" value="${s.value}" id="setting-${s.key}" />
                  ${s.unit ? `<span class="setting-unit">${s.unit}</span>` : ''}
                  <button class="btn btn-sm" onclick="saveSetting('${s.key}',document.getElementById('setting-${s.key}').value)">Save</button>
                </div>`}
          </div>
        </div>`).join('')}
    </div>`;
}

(window as any).saveSetting = (key: string, val: string|boolean) => toast(`Setting "${key}" updated to "${val}".`);

// ============================================================
// CASE DETAIL MODAL
// ============================================================

(window as any).openCase = (id: string) => {
  const c = CASES.find(x => x.id === id); if (!c) return;
  const journey = PATIENT_JOURNEYS.find(j => j.caseId === id);
  const taxi = TAXI_BOOKINGS.find(t => t.patient === c.name);
  const consult = CONSULTATIONS.find(co => co.name === c.name);

  document.getElementById('modal-body')!.innerHTML = `
    <div style="display:flex;align-items:center;gap:14px;margin-bottom:20px">
      <div class="feed-avatar" style="background:${c.color};width:46px;height:46px;font-size:17px">${c.initials}</div>
      <div>
        <div style="font-size:19px;font-weight:700;font-family:var(--font-serif);color:var(--text-primary)">${c.name}</div>
        <div style="color:var(--text-muted);font-size:13px">${c.country} · ${c.city} · Case #${c.id}</div>
      </div>
      ${priorityBadge(c.priority)}
      ${c.sla_breached ? '<span class="sla-tag" style="margin-left:8px">⚠️ SLA Breach</span>' : ''}
    </div>
    <div class="modal-section">
      <div class="modal-section-title">Case Details</div>
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Status</div><div class="detail-value">${statusPill(c.status)}</div></div>
        <div class="detail-item"><div class="detail-label">Persona</div><div class="detail-value">${c.persona}</div></div>
        <div class="detail-item"><div class="detail-label">Condition</div><div class="detail-value">${c.condition}</div></div>
        <div class="detail-item"><div class="detail-label">Channel</div><div class="detail-value">${channelIcon(c.channel)} ${c.channel}</div></div>
        <div class="detail-item"><div class="detail-label">Referral</div><div class="detail-value">${(c.referral_source||'').replace(/_/g,' ')}</div></div>
        <div class="detail-item"><div class="detail-label">Gender</div><div class="detail-value">${c.gender||'—'}</div></div>
        ${c.room_number ? `<div class="detail-item"><div class="detail-label">Room</div><div class="detail-value">${c.room_number}</div></div>` : ''}
        ${c.rate_per_day ? `<div class="detail-item"><div class="detail-label">Rate/Day</div><div class="detail-value">₹${c.rate_per_day.toLocaleString('en-IN')}</div></div>` : ''}
      </div>
    </div>
    ${journey ? `
    <div class="modal-section">
      <div class="modal-section-title">Patient Journey</div>
      <div class="modal-journey-timeline">
        ${JOURNEY_STAGES.map(stage => {
          const sd = journey.stages.find(s => s.stage === stage);
          const isCompleted = !!sd?.completed;
          const isCurrent = stage === journey.currentStage && !sd?.completed;
          let cls = 'pending';
          if (isCompleted) cls = 'completed'; else if (isCurrent) cls = 'current';
          return `<div class="modal-journey-step ${cls}">
            <span class="modal-journey-dot ${cls}">${isCompleted?'✓':isCurrent?'●':'○'}</span>
            <span class="modal-journey-label">${JOURNEY_LABELS[stage]}</span>
            <span class="modal-journey-date">${sd?sd.entered:''}</span>
          </div>`;
        }).join('')}
      </div>
    </div>` : ''}
    ${consult ? `
    <div class="modal-section">
      <div class="modal-section-title">Consultation</div>
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Vaidya</div><div class="detail-value">${consult.vaidya}</div></div>
        <div class="detail-item"><div class="detail-label">Scheduled</div><div class="detail-value">${consult.scheduled}</div></div>
        <div class="detail-item"><div class="detail-label">Mode</div><div class="detail-value">${consult.mode}</div></div>
        <div class="detail-item"><div class="detail-label">Status</div><div class="detail-value">${consult.status}</div></div>
        ${consult.notes ? `<div class="detail-item" style="grid-column:1/-1"><div class="detail-label">Notes</div><div class="detail-value">${consult.notes}</div></div>` : ''}
      </div>
    </div>` : ''}
    ${taxi ? `
    <div class="modal-section">
      <div class="modal-section-title">Taxi Details</div>
      <div class="detail-grid">
        <div class="detail-item"><div class="detail-label">Pickup</div><div class="detail-value">${taxi.pickup}</div></div>
        <div class="detail-item"><div class="detail-label">Flight</div><div class="detail-value">${taxi.flight}</div></div>
        <div class="detail-item"><div class="detail-label">Arrival</div><div class="detail-value">${taxi.arrival}</div></div>
        <div class="detail-item"><div class="detail-label">Driver</div><div class="detail-value">${taxi.driver||'Not assigned'}</div></div>
        <div class="detail-item"><div class="detail-label">Status</div><div class="detail-value"><span class="taxi-status-badge ${taxi.status}">${taxi.status}</span></div></div>
      </div>
    </div>` : ''}
    <div class="modal-section">
      <div class="modal-section-title">Quick Actions</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" onclick="toast('Changing status...','warning')">🔄 Change Status</button>
        <button class="btn btn-sm" onclick="navigateTo('consultations')">🩺 Book Consultation</button>
        <button class="btn btn-sm" onclick="navigateTo('taxi')">🚕 Arrange Taxi</button>
        <button class="btn btn-sm" onclick="navigateTo('occupancy')">🏠 Assign Room</button>
        <button class="btn btn-sm" onclick="navigateTo('approvals')">✍️ View Drafts</button>
      </div>
    </div>`;

  document.getElementById('case-modal')!.style.display = 'flex';
};

document.getElementById('modal-close')?.addEventListener('click', () => { document.getElementById('case-modal')!.style.display = 'none'; });
document.getElementById('case-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) (e.currentTarget as HTMLElement).style.display = 'none'; });

// Make navigateTo available globally for onclick handlers
(window as any).navigateTo = navigateTo;
(window as any).renderDashboard = renderDashboard;
(window as any).renderApprovals = renderApprovals;
(window as any).applyFilters = applyFilters;
(window as any).loadNotifications = loadNotifications;

// ============================================================
// DEMO-DATA DISCLOSURE
//
// These views still render fixtures from data.ts. Each gets a visible
// banner so nobody mistakes illustrative numbers for live patient,
// clinical or financial data. Remove a view's entry as it is wired up.
// ============================================================

const UNCONNECTED_VIEWS: Record<string, { container: string; label: string }> = {
  payments:      { container: 'payments-list',     label: 'Payment monitoring' },
  journey:       { container: 'journey-container',  label: 'Patient journey' },
  consultations: { container: 'consultations-list', label: 'Consultation management' },
  taxi:          { container: 'taxi-list',          label: 'Taxi coordination' },
  occupancy:     { container: 'occupancy-container', label: 'Occupancy and revenue' },
  followups:     { container: 'followups-list',     label: 'Post-discharge follow-ups' },
  insights:      { container: 'insights-container', label: 'Operational analytics' },
  knowledge:     { container: 'knowledge-list',     label: 'Knowledge base' },
  templates:     { container: 'templates-list',     label: 'Response templates' },
  automations:   { container: 'automations-list',   label: 'Automations' },
  staff:         { container: 'staff-list',         label: 'Staff management' },
  integrations:  { container: 'integrations-list',  label: 'Integrations' },
  audit:         { container: 'audit-list',         label: 'Audit log' },
};

function markUnconnected(view: string) {
  const spec = UNCONNECTED_VIEWS[view];
  if (!spec) return;

  const container = document.getElementById(spec.container);
  if (!container || container.querySelector('.demo-banner')) return;

  container.insertAdjacentHTML('afterbegin', demoBanner(spec.label));
}

// ============================================================
// INIT
//
// Nothing renders until a session exists. The console previously showed
// the full staff interface — cases, patient details, payments, audit
// log — to anyone who opened the page, with no sign-in of any kind.
// ============================================================

async function startConsole() {
  renderUserBadge(document.getElementById('user-badge'));

  await Promise.all([
    renderDashboard(),
    renderApprovals(),
    loadNotifications(),
  ]);
  renderCases();
  renderPayments();

  // Poll the supervision surface so an escalation raised while a
  // coordinator is looking at another view still reaches them.
  window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      renderDashboard();
      loadNotifications();
    }
  }, 60_000);
}

initAuthGate(() => { startConsole(); });
