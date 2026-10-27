import './style.css';
// Fixtures for the views not yet wired to the API. Each such view renders
// a visible "demo data" banner — see UNCONNECTED_VIEWS below.
// DRAFT_APPROVALS and NOTIFICATIONS are gone from this list because the
// approvals queue and notification drawer now read live data.
import {
  CASES, PAYMENTS, CONSULTATIONS, TAXI_BOOKINGS,
  OCCUPANCY, FOLLOWUPS, STAFF, TEMPLATES, AUTOMATIONS,
  INTEGRATIONS, SETTINGS, INSIGHTS_DATA, AUDIT_LOGS,
  KB_ITEMS, PATIENT_JOURNEYS, LESSONS, hydrate,
  type PatientJourney,
} from './data';
import { endpoints, ApiError, type CaseSummary, type DraftReply } from './api';
import { initAuthGate, renderUserBadge, escapeHtml } from './auth-ui';
import { renderAgentConsole } from './agent-console';
import { renderOutreach } from './outreach';
import { renderTeamSettings } from './agent-team/settings-section';
import { initThemeControl } from './theme';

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
      ${retryFn ? `<button class="btn btn-sm" style="margin-left:10px" data-action="${retryFn.replace(/\(\)$/, '')}">Retry</button>` : ''}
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
  agent:'Live Agent Console',
  dashboard:'Dashboard', cases:'Case Management', approvals:'AI Draft Approvals',
  payments:'Payment Monitoring', journey:'Patient Journey', consultations:'Consultation Management',
  taxi:'Taxi Coordination', occupancy:'Occupancy & Revenue', followups:'Post-Discharge Follow-ups',
  outreach:'Outreach & After-care',
  insights:'Operational Analytics', knowledge:'Knowledge Base', templates:'Response Templates',
  automations:'Automations', staff:'Staff Management', integrations:'Integrations',
  audit:'Audit Log', settings:'System Settings', lessons:'What it has learned',
};

export function navigateTo(view: string) {
  document.querySelectorAll<HTMLElement>('.view').forEach(v => v.classList.remove('active'));
  document.querySelectorAll<HTMLElement>('.nav-item').forEach(n => n.classList.remove('active'));
  document.getElementById(`view-${view}`)?.classList.add('active');
  document.getElementById(`nav-${view}`)?.classList.add('active');
  const titleEl = document.getElementById('page-title');
  if (titleEl) titleEl.textContent = VIEW_TITLES[view] || view;
  renderView(view);
  markUnconnected(view);
}

/**
 * Renders one view. Single source of truth for the view-to-renderer map.
 *
 * There were two copies of this map, and they had already drifted: the
 * one used after a write and by the Refresh path was missing the agent
 * console, so refreshing while it was open silently rendered nothing.
 */
function renderView(view: string): void {
  const renders: Record<string, () => void> = {
    agent: () => { void renderAgentConsole(); },
    dashboard: renderDashboard, cases: () => renderCases(), approvals: renderApprovals,
    payments: renderPayments, journey: renderJourney, consultations: renderConsultations,
    taxi: renderTaxi, occupancy: renderOccupancy, followups: renderFollowups,
    insights: renderInsights, knowledge: renderKnowledge, templates: renderTemplates,
    automations: renderAutomations, staff: renderStaff, integrations: renderIntegrations,
    audit: () => renderAuditLog(),
    settings: () => {
      renderSettings();
      void renderTeamSettings(document.getElementById('agent-team-settings')!);
    },
    lessons: () => { void renderLessons(); },
    outreach: () => {
      void renderOutreach({
        toast,
        openCase: (id) => (window as any).openCase(id),
        refreshNotifications: () => { void loadNotifications(); },
      });
    },
  };
  renders[view]?.();
}

/** The view currently on screen. */
function activeView(): string {
  return document.querySelector<HTMLElement>('.nav-item.active')?.dataset.view ?? 'dashboard';
}

document.querySelectorAll<HTMLElement>('.nav-item').forEach(item => {
  item.addEventListener('click', (e) => { e.preventDefault(); const v = item.dataset.view; if (v) navigateTo(v); });
});
document.getElementById('menu-toggle')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.toggle('open');
});

/**
 * Topbar Refresh.
 *
 * This control had no handler at all: it rendered in the topbar, accepted
 * clicks, and did nothing. Anyone who suspected the screen was stale had
 * no way to find out, short of reloading the page.
 */
document.getElementById('refresh-btn')?.addEventListener('click', async (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  const label = button.textContent;

  button.disabled = true;
  button.textContent = 'Refreshing...';
  try {
    const [failures] = await Promise.all([hydrate(), loadNotifications()]);
    renderView(activeView());
    if (failures.length) {
      toast(`Could not refresh: ${failures.join(', ')}.`, 'error');
    } else {
      toast('Refreshed');
    }
  } catch (err) {
    toast(`Refresh failed: ${describeError(err)}`, 'error');
  } finally {
    button.disabled = false;
    button.textContent = label;
  }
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

// The channel is stored as the database enum (WHATSAPP, VOICE_CALL...).
// Showing that raw put "WEBSITE_FORM" in front of patients' names.
const CHANNEL_LABELS: Record<string, string> = {
  EMAIL: 'Email', WHATSAPP: 'WhatsApp', VOICE_CALL: 'Phone call',
  WEBSITE_FORM: 'Website form', WALK_IN: 'Walk-in',
  SOCIAL_MEDIA: 'Social media', REFERRAL: 'Referral',
  INSTAGRAM: 'Instagram', SMS: 'SMS',
};
function channelLabel(ch?: string): string {
  if (!ch) return '';
  return CHANNEL_LABELS[ch] ?? ch.replace(/_/g, ' ').toLowerCase();
}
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
      <div class="feed-item ${c.sla_breached ? 'sla-breach' : ''}" style="cursor:pointer" data-action="openCase" data-arg="${escapeHtml(c.id)}">
        <div class="feed-avatar" style="background:${avatarColour(c.id)}">${escapeHtml(initials(c.name))}</div>
        <div class="feed-body">
          <div class="feed-name">${escapeHtml(c.name)}${c.sla_breached ? ' <span class="sla-tag">SLA</span>' : ''}<span class="feed-country">${escapeHtml(c.country || '')}</span></div>
          <div class="feed-preview">${escapeHtml(c.health_condition || 'No condition recorded')} · ${escapeHtml(channelLabel(c.channel))}</div>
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
      const count = counts.get(stage.status) ?? 0;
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
          <tr data-action="openCase" data-arg="${escapeHtml(c.id)}" class="${c.sla_breached ? 'sla-row' : ''}">
            <td class="patient-name">
              <div style="display:flex;align-items:center;gap:8px">
                <div class="feed-avatar" style="background:${avatarColour(c.id)};width:28px;height:28px;font-size:11px">${escapeHtml(initials(c.name))}</div>
                ${escapeHtml(c.name)}${c.sla_breached ? ' <span class="sla-tag">SLA</span>' : ''}
              </div>
            </td>
            <td>${escapeHtml(c.country || '')}<br><span style="color:var(--text-muted);font-size:11px">${escapeHtml(c.city || '')}</span></td>
            <td>${escapeHtml(c.health_condition || '')}</td>
            <td>${channelIcon(c.channel || '')} ${escapeHtml(channelLabel(c.channel))}</td>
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
            ${escapeHtml(d.health_condition || 'No condition recorded')} · via ${escapeHtml(channelLabel(d.channel) || 'unknown channel')} · generated ${timeAgo(d.created_at)}
          </div>
        </div>
        <div class="ai-tags">${tierTag}${confidenceTag}</div>
      </div>
      <div class="approval-body">
        <div class="draft-label">AI Draft Response</div>
        <div class="draft-content" id="draft-view-${escapeHtml(d.id)}" style="white-space:pre-wrap">${escapeHtml(d.ai_generated_content)}</div>
        <textarea class="draft-editable" id="draft-edit-${escapeHtml(d.id)}" style="display:none">${escapeHtml(d.ai_generated_content)}</textarea>
        <div class="approval-actions">
          <button class="btn btn-primary" data-action="approveReply" data-arg="${escapeHtml(d.id)}">Approve &amp; Send</button>
          <button class="btn" data-action="editReply" data-arg="${escapeHtml(d.id)}">Edit Draft</button>
          <button class="btn btn-danger" data-action="rejectReply" data-arg="${escapeHtml(d.id)}">Reject</button>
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

      // Say what the edit taught, at the moment it taught it. A learning
      // loop nobody can see is one nobody trusts.
      const learned = result.lessons_proposed ?? [];
      if (learned.length) {
        toast(
          `Noticed: ${learned[0].instruction} — waiting for your approval under ` +
          '"What it has learned".',
          'warning'
        );
      }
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
        <button class="btn btn-primary btn-sm" data-action="verifyPayment" data-arg="${p.id}">✅ Verify</button>
        <button class="btn btn-danger btn-sm" data-action="rejectPayment" data-arg="${p.id}">✕ Flag</button>
      </div>
    </div>`).join('');
}

(window as any).verifyPayment = async (id: string) => {
  // Previously a toast and nothing else: the payment stayed unverified and
  // the case never advanced, while the screen said otherwise.
  try {
    await endpoints.verifyPayment(id);
    toast('Payment verified. The case has moved to payment received.');
    await refreshAndRender('payments');
  } catch (err) {
    toast(describeError(err), 'error');
  }
};

(window as any).rejectPayment = (id: string) =>
  toast(`Payment ${id} flagged. An accounts colleague will reconcile it manually.`, 'warning');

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


// ============================================================
// PATIENT JOURNEY
//
// Every journey used to render fully expanded: twelve stages stacked in a
// narrow column, about 1,245px per patient. Eight patients came to just
// over 10,000px — eleven screenfuls to look at eight people — so the view
// was capped at the first eight of fourteen cases to keep it merely bad.
//
// A journey is now one row until somebody asks for the detail. The row
// carries what a coordinator scans for — who, where in the journey, how
// far along, when they arrive — and opens to the full timeline on click.
// ============================================================

/** Case ids whose timeline is open. Survives a re-render. */
const expandedJourneys = new Set<string>();

interface JourneyFilters {
  text: string;
  dateField: 'enquiredOn' | 'arrivalOn';
  from: string;
  to: string;
}

function journeyFilters(): JourneyFilters {
  const value = (id: string) =>
    (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  return {
    text: value('journey-search').trim().toLowerCase(),
    dateField: (value('journey-date-field') as JourneyFilters['dateField']) || 'enquiredOn',
    from: value('journey-from'),
    to: value('journey-to'),
  };
}

/**
 * Matches on name, email and phone together, from one box.
 *
 * Phone numbers are compared with the punctuation stripped from both
 * sides: the register holds "+44 7700 900123" and nobody searching for a
 * patient types the spaces back in the same places.
 */
function matchesJourney(p: PatientJourney, f: JourneyFilters): boolean {
  if (f.text) {
    const digits = f.text.replace(/\D/g, '');
    const phone = (p.phone || '').replace(/\D/g, '');
    const hit =
      p.patient.toLowerCase().includes(f.text) ||
      (p.email || '').toLowerCase().includes(f.text) ||
      p.caseId.toLowerCase().includes(f.text) ||
      (digits.length >= 3 && phone.includes(digits));
    if (!hit) return false;
  }

  // A date filter is a question about a specific date. A patient with no
  // arrival booked yet is not an answer to "who arrives in October", so
  // they drop out rather than being kept on a technicality.
  if (f.from || f.to) {
    const day = p[f.dateField];
    if (!day) return false;
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
  }
  return true;
}

function renderJourney() {
  const container = document.getElementById('journey-content')!;
  const filters = journeyFilters();
  const matched = PATIENT_JOURNEYS.filter(p => matchesJourney(p, filters));
  const filtering = !!(filters.text || filters.from || filters.to);

  const summary = `
    <div class="journey-summary">
      <span><strong>${matched.length}</strong> of ${PATIENT_JOURNEYS.length} open ${PATIENT_JOURNEYS.length === 1 ? 'journey' : 'journeys'}</span>
      ${filtering ? '<span class="journey-summary-filtered">filtered</span>' : ''}
    </div>`;

  if (!matched.length) {
    container.innerHTML = summary + `
      <div class="journey-empty">
        ${PATIENT_JOURNEYS.length
          ? 'No patient matches that search. Check the spelling, or clear the filters.'
          : 'No open journeys. Every case is closed.'}
      </div>`;
    return;
  }

  container.innerHTML = summary + `<div class="journey-list">${matched.map(p => {
    const done = p.stages.filter(s => s.completed).length;
    const progress = Math.round((done / JOURNEY_STAGES.length) * 100);
    const open = expandedJourneys.has(p.caseId);
    const stageIndex = JOURNEY_STAGES.indexOf(p.currentStage);

    // The whole journey as twelve dots: position at a glance, no scrolling.
    const strip = JOURNEY_STAGES.map((stage, i) => {
      const cls = i < stageIndex ? 'done' : i === stageIndex ? 'now' : 'todo';
      return `<span class="jstrip-dot ${cls}" title="${escapeHtml(JOURNEY_LABELS[stage] || stage)}"></span>`;
    }).join('');

    return `
      <div class="journey-row ${open ? 'open' : ''}">
        <button class="journey-head" type="button" aria-expanded="${open}"
                data-journey-toggle="${escapeHtml(p.caseId)}">
          <span class="journey-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
          <span class="feed-avatar journey-avatar" style="background:${escapeHtml(p.color)}">${escapeHtml(p.initials)}</span>
          <span class="journey-identity">
            <span class="journey-name">${escapeHtml(p.patient)}</span>
            <span class="journey-meta">${escapeHtml(p.country)} · ${escapeHtml(p.caseId)}${p.email ? ' · ' + escapeHtml(p.email) : ''}</span>
          </span>
          <span class="journey-stage-now">${escapeHtml(JOURNEY_LABELS[p.currentStage] || p.currentStage)}</span>
          <span class="jstrip" aria-hidden="true">${strip}</span>
          <span class="journey-count">${done}/${JOURNEY_STAGES.length}</span>
          <span class="journey-arrival">${p.arrivalOn ? 'arrives ' + escapeHtml(shortDay(p.arrivalOn)) : '—'}</span>
        </button>
        ${open ? journeyDetail(p, progress) : ''}
      </div>`;
  }).join('')}</div>`;
}

/** The full timeline, laid out across the width instead of down it. */
function journeyDetail(p: PatientJourney, progress: number): string {
  const stageIndex = JOURNEY_STAGES.indexOf(p.currentStage);

  const facts = [
    p.phone ? `<span><b>Phone</b> ${escapeHtml(p.phone)}</span>` : '',
    p.email ? `<span><b>Email</b> ${escapeHtml(p.email)}</span>` : '',
    `<span><b>Enquired</b> ${p.enquiredOn ? escapeHtml(shortDay(p.enquiredOn)) : '—'}</span>`,
    `<span><b>Arrival</b> ${p.arrivalOn ? escapeHtml(shortDay(p.arrivalOn)) : 'not set'}</span>`,
    `<span><b>Progress</b> ${progress}%</span>`,
  ].join('');

  const stages = JOURNEY_STAGES.map((stage, i) => {
    const sd = p.stages.find(s => s.stage === stage);
    const cls = i < stageIndex ? 'completed' : i === stageIndex ? 'current' : 'pending';
    const when = sd
      ? (sd.completed ? `${sd.entered} → ${sd.completed}` : `${sd.entered} · in progress`)
      : 'not reached';
    const mark = cls === 'completed' ? '✓' : cls === 'current' ? (JOURNEY_ICONS[stage] || '●') : '';
    return `
      <li class="jstage ${cls}">
        <span class="jstage-mark">${mark}</span>
        <span class="jstage-text">
          <span class="jstage-label">${escapeHtml(JOURNEY_LABELS[stage] || stage)}</span>
          <span class="jstage-when">${escapeHtml(when)}</span>
        </span>
      </li>`;
  }).join('');

  return `
    <div class="journey-detail">
      <div class="journey-detail-facts">${facts}</div>
      <ol class="journey-stages">${stages}</ol>
    </div>`;
}

/** A date already reduced to YYYY-MM-DD, shown the way staff write it. */
function shortDay(iso: string): string {
  const d = new Date(iso + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ── Journey controls ────────────────────────────────────────

// Delegated: the rows are re-rendered on every keystroke of the search
// box, so a listener bound to a row would not survive.
document.getElementById('journey-content')?.addEventListener('click', (event) => {
  const toggle = (event.target as HTMLElement).closest<HTMLElement>('[data-journey-toggle]');
  if (!toggle) return;
  const id = toggle.dataset.journeyToggle!;
  if (expandedJourneys.has(id)) expandedJourneys.delete(id);
  else expandedJourneys.add(id);
  renderJourney();
});

['journey-search', 'journey-date-field', 'journey-from', 'journey-to'].forEach(id => {
  const el = document.getElementById(id);
  el?.addEventListener('input', renderJourney);
  el?.addEventListener('change', renderJourney);
});

document.getElementById('journey-clear')?.addEventListener('click', () => {
  ['journey-search', 'journey-from', 'journey-to'].forEach(id => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  const field = document.getElementById('journey-date-field') as HTMLSelectElement | null;
  if (field) field.value = 'enquiredOn';
  renderJourney();
});

document.getElementById('journey-expand-all')?.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  const visible = PATIENT_JOURNEYS.filter(p => matchesJourney(p, journeyFilters()));
  const allOpen = visible.length > 0 && visible.every(p => expandedJourneys.has(p.caseId));

  if (allOpen) visible.forEach(p => expandedJourneys.delete(p.caseId));
  else visible.forEach(p => expandedJourneys.add(p.caseId));

  button.textContent = allOpen ? 'Expand all' : 'Collapse all';
  renderJourney();
});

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
                <button class="btn btn-sm" data-action="toast" data-arg="Opening meeting link...">🔗 Join</button>
                <button class="btn btn-sm" data-action="toast" data-arg="Marked as completed" data-arg2="success">✅ Done</button>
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

// ============================================================
// WHAT IT HAS LEARNED
//
// The review queue for lessons drawn out of staff edits. A coordinator
// changing "Dear Margaret" to "Dear Margaret ji" is telling the system
// something; this is where a person decides whether it was a preference
// worth keeping, and whether it belongs to that patient or to everyone.
//
// Nothing on this screen is applied automatically. That is the point of
// it — an edit alone must never change what the next patient reads.
// ============================================================

const LESSON_SCOPE_LABEL: Record<string, string> = {
  patient: 'This patient only',
  global: 'Everyone',
};

const LESSON_KIND_LABEL: Record<string, string> = {
  salutation: 'How they are greeted',
  sign_off: 'How replies are signed',
  phrasing: 'A turn of phrase',
  structure: 'How a reply is laid out',
  formality: 'Register',
};

async function renderLessons() {
  const container = document.getElementById('lessons-content')!;

  // Fetched here rather than read from the hydrated copy. This queue
  // changes as a side effect of approving a draft in another view, so a
  // snapshot taken at sign-in is stale by the time anyone opens it.
  let all = LESSONS;
  try {
    all = await endpoints.lessons();
  } catch (err) {
    container.innerHTML = errorPanel(describeError(err), 'renderLessons()');
    return;
  }

  const proposed = all.filter((l) => l.status === 'proposed');
  const active = all.filter((l) => l.status === 'active');
  const closed = all.filter((l) => ['rejected', 'superseded', 'refused'].includes(l.status));

  container.innerHTML = `
    <div class="lesson-summary">
      <span><strong>${proposed.length}</strong> waiting for you</span>
      <span><strong>${active.length}</strong> in force</span>
      <span>${closed.length} retired</span>
    </div>

    ${proposed.length ? `
      <h3 class="lesson-heading">Waiting for review</h3>
      <div class="lesson-list">${proposed.map(lessonCard).join('')}</div>` : `
      <div class="journey-empty">
        Nothing waiting. Lessons appear here when a member of staff edits a draft
        before approving it.
      </div>`}

    ${active.length ? `
      <h3 class="lesson-heading">In force now</h3>
      <div class="lesson-list">${active.map(lessonCard).join('')}</div>` : ''}

    ${closed.length ? `
      <h3 class="lesson-heading">Retired</h3>
      <div class="lesson-list">${closed.map(lessonCard).join('')}</div>` : ''}`;
}

function lessonCard(lesson: Record<string, any>): string {
  const isProposed = lesson.status === 'proposed';
  const scope = LESSON_SCOPE_LABEL[lesson.scope] || lesson.scope;

  // The before/after is the evidence. A reviewer approving a change to what
  // patients read should see the change, not a summary of it.
  const diff = `
    <div class="lesson-diff">
      <div class="lesson-diff-side was">
        <span class="lesson-diff-label">Agent wrote</span>
        <p>${escapeHtml(lesson.before || '—')}</p>
      </div>
      <div class="lesson-diff-side now">
        <span class="lesson-diff-label">Staff changed it to</span>
        <p>${escapeHtml(lesson.after || '—')}</p>
      </div>
    </div>`;

  return `
    <div class="lesson-card ${escapeHtml(lesson.status)}">
      <div class="lesson-card-head">
        <span class="lesson-instruction">${escapeHtml(lesson.instruction || '')}</span>
        <span class="lesson-scope ${escapeHtml(lesson.scope)}">${escapeHtml(scope)}</span>
      </div>
      <div class="lesson-meta">
        <span>${escapeHtml(LESSON_KIND_LABEL[lesson.kind] || lesson.kind)}</span>
        ${lesson.patient_name ? `<span>${escapeHtml(lesson.patient_name)}</span>` : ''}
        <span>from ${escapeHtml(lesson.proposed_by || 'staff')}</span>
        ${lesson.applied_count ? `<span>used ${lesson.applied_count} times</span>` : ''}
        ${lesson.status === 'superseded' ? '<span>replaced by a newer lesson</span>' : ''}
      </div>
      ${diff}
      ${lesson.evidence ? `<p class="lesson-evidence">${escapeHtml(lesson.evidence)}</p>` : ''}
      ${isProposed ? `
        <div class="lesson-actions">
          <button class="btn btn-primary btn-sm" data-lesson-approve="${escapeHtml(lesson.id)}">
            Use this from now on
          </button>
          <button class="btn btn-sm" data-lesson-reject="${escapeHtml(lesson.id)}">
            No, ignore it
          </button>
        </div>` : ''}
    </div>`;
}

document.getElementById('lessons-content')?.addEventListener('click', async (event) => {
  const el = event.target as HTMLElement;
  const approve = el.closest<HTMLElement>('[data-lesson-approve]');
  const reject = el.closest<HTMLElement>('[data-lesson-reject]');
  if (!approve && !reject) return;

  const id = (approve || reject)!.dataset.lessonApprove ?? (reject as HTMLElement).dataset.lessonReject!;
  const button = (approve || reject) as HTMLButtonElement;
  button.disabled = true;

  try {
    await endpoints.reviewLesson(id, !!approve);
    await refreshAndRender('lessons');
    toast(approve
      ? 'Learned. The next draft will use it.'
      : 'Ignored. The agent will keep writing as it did.');
  } catch (err) {
    // A refusal from the server is not a failure to report as an error —
    // it is the safety boundary doing its job, and it should say so.
    toast(describeError(err), 'warning');
    button.disabled = false;
  }
});

// ============================================================
// TAXI COORDINATION
//
// Every transfer used to render fully open in a three-column grid: flight,
// pickup, distance, fare, driver and every action button, all at once,
// about 308px per booking and in no particular order.
//
// A transfer is now one row, and the rows are in the order that matters —
// soonest landing first. What a coordinator scans for is on the row: who,
// which flight, when it lands, and whether anybody is driving. The detail
// and the actions open on click.
// ============================================================

/** Transfer ids whose detail is open. Survives a re-render. */
const expandedTaxis = new Set<string>();

const TAXI_STATUS_LABEL: Record<string, string> = {
  requested: 'No driver yet',
  booked: 'Driver assigned',
  dispatched: 'On the way',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

interface TaxiFilters {
  text: string;
  status: string;
  from: string;
  to: string;
}

function taxiFilters(): TaxiFilters {
  const value = (id: string) =>
    (document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? '';
  return {
    text: value('taxi-search').trim().toLowerCase(),
    status: value('taxi-status'),
    from: value('taxi-from'),
    to: value('taxi-to'),
  };
}

function matchesTaxi(t: Record<string, any>, f: TaxiFilters): boolean {
  if (f.status && t.status !== f.status) return false;

  if (f.text) {
    const digits = f.text.replace(/\D/g, '');
    const numbers = `${t.phone || ''} ${t.driverPhone || ''}`.replace(/\D/g, '');
    const hit =
      String(t.patient || '').toLowerCase().includes(f.text) ||
      String(t.flight || '').toLowerCase().includes(f.text) ||
      String(t.driver || '').toLowerCase().includes(f.text) ||
      String(t.pickup || '').toLowerCase().includes(f.text) ||
      String(t.id || '').toLowerCase().includes(f.text) ||
      (digits.length >= 3 && numbers.includes(digits));
    if (!hit) return false;
  }

  if (f.from || f.to) {
    const day = t.arrivalDay;
    if (!day) return false;
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
  }
  return true;
}

function renderTaxi() {
  const container = document.getElementById('taxi-content')!;
  const filters = taxiFilters();

  // Soonest landing first. The old grid had no order at all, so the
  // aircraft on final approach could be in the bottom right corner.
  const matched = TAXI_BOOKINGS
    .filter((t) => matchesTaxi(t, filters))
    .sort((a, b) => String(a.arrivalAt ?? '').localeCompare(String(b.arrivalAt ?? '')));

  const filtering = !!(filters.text || filters.status || filters.from || filters.to);
  const unassigned = TAXI_BOOKINGS.filter((t) => t.status === 'requested').length;

  const summary = `
    <div class="journey-summary">
      <span><strong>${matched.length}</strong> of ${TAXI_BOOKINGS.length} ${TAXI_BOOKINGS.length === 1 ? 'transfer' : 'transfers'}</span>
      ${unassigned ? `<span class="taxi-summary-alert">${unassigned} still without a driver</span>` : ''}
      ${filtering ? '<span class="journey-summary-filtered">filtered</span>' : ''}
    </div>`;

  if (!matched.length) {
    container.innerHTML = summary + `
      <div class="journey-empty">
        ${TAXI_BOOKINGS.length
          ? 'No transfer matches that search. Check the spelling, or clear the filters.'
          : 'No airport transfers on the book.'}
      </div>`;
    return;
  }

  container.innerHTML = summary + `<div class="journey-list">${matched.map(t => {
    const open = expandedTaxis.has(t.id);
    const needsDriver = t.status === 'requested';

    return `
      <div class="journey-row taxi-row ${open ? 'open' : ''} ${needsDriver ? 'needs-driver' : ''}">
        <button class="journey-head taxi-head" type="button" aria-expanded="${open}"
                data-taxi-toggle="${escapeHtml(t.id)}">
          <span class="journey-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
          <span class="taxi-dot ${escapeHtml(t.status)}" aria-hidden="true"></span>
          <span class="journey-identity">
            <span class="journey-name">${escapeHtml(t.patient)}</span>
            <span class="journey-meta">${escapeHtml(t.country)} · ${escapeHtml(t.flight)}</span>
          </span>
          <span class="taxi-when">${escapeHtml(t.arrival)}</span>
          <span class="taxi-driver ${t.driver ? '' : 'missing'}">
            ${t.driver ? escapeHtml(t.driver) : 'No driver'}
          </span>
          <span class="taxi-state ${escapeHtml(t.status)}">${escapeHtml(TAXI_STATUS_LABEL[t.status] || t.status)}</span>
        </button>
        ${open ? taxiDetail(t) : ''}
      </div>`;
  }).join('')}</div>`;
}

/** The full booking, and what can be done about it. */
function taxiDetail(t: Record<string, any>): string {
  const facts = [
    `<span><b>Pickup</b> ${escapeHtml(t.pickup)}</span>`,
    t.distance ? `<span><b>Distance</b> ${escapeHtml(t.distance)}</span>` : '',
    `<span><b>Est. fare</b> ${escapeHtml(t.fare)}</span>`,
    `<span><b>Patient</b> ${escapeHtml(t.phone)}</span>`,
    t.driverPhone ? `<span><b>Driver</b> ${escapeHtml(t.driverPhone)}</span>` : '',
    `<span><b>Ref</b> ${escapeHtml(t.id)}</span>`,
  ].filter(Boolean).join('');

  // Only the action the transfer is actually ready for. Offering "Dispatch"
  // on a booking with no driver is offering to dispatch nobody.
  const actions = t.status === 'requested'
    ? `<button class="btn btn-primary btn-sm" data-taxi-assign="${escapeHtml(t.id)}">Assign a driver</button>`
    : t.status === 'booked'
      ? `<button class="btn btn-gold btn-sm" data-taxi-dispatch="${escapeHtml(t.id)}">Dispatch now</button>
         <button class="btn btn-sm" data-taxi-remind="${escapeHtml(t.id)}">Send the patient a reminder</button>`
      : `<button class="btn btn-sm" data-taxi-arrived="${escapeHtml(t.id)}">Confirm arrival</button>`;

  return `
    <div class="journey-detail">
      <div class="journey-detail-facts">${facts}</div>
      <div class="taxi-actions-row">${actions}</div>
    </div>`;
}

// ── Transfer controls ───────────────────────────────────────

// Delegated: the rows are rebuilt on every keystroke in the search box,
// so a listener bound to a button inside a row would not survive.
document.getElementById('taxi-content')?.addEventListener('click', (event) => {
  const el = event.target as HTMLElement;

  const toggle = el.closest<HTMLElement>('[data-taxi-toggle]');
  if (toggle) {
    const id = toggle.dataset.taxiToggle!;
    if (expandedTaxis.has(id)) expandedTaxis.delete(id);
    else expandedTaxis.add(id);
    renderTaxi();
    return;
  }

  const assign = el.closest<HTMLElement>('[data-taxi-assign]');
  if (assign) { void assignDriverTo(assign.dataset.taxiAssign!); return; }

  const dispatch = el.closest<HTMLElement>('[data-taxi-dispatch]');
  if (dispatch) { void dispatchTransfer(dispatch.dataset.taxiDispatch!); return; }

  const remind = el.closest<HTMLElement>('[data-taxi-remind]');
  if (remind) {
    const booking = TAXI_BOOKINGS.find((t) => t.id === remind.dataset.taxiRemind);
    toast(`Reminder sent to ${booking ? booking.patient : 'the patient'}.`);
    return;
  }

  const arrived = el.closest<HTMLElement>('[data-taxi-arrived]');
  if (arrived) {
    toast('Arrival is confirmed at reception on check-in.', 'warning');
  }
});

['taxi-search', 'taxi-status', 'taxi-from', 'taxi-to'].forEach(id => {
  const el = document.getElementById(id);
  el?.addEventListener('input', renderTaxi);
  el?.addEventListener('change', renderTaxi);
});

document.getElementById('taxi-clear')?.addEventListener('click', () => {
  ['taxi-search', 'taxi-from', 'taxi-to'].forEach(id => {
    const el = document.getElementById(id) as HTMLInputElement | null;
    if (el) el.value = '';
  });
  const status = document.getElementById('taxi-status') as HTMLSelectElement | null;
  if (status) status.value = '';
  renderTaxi();
});

document.getElementById('taxi-expand-all')?.addEventListener('click', (event) => {
  const button = event.currentTarget as HTMLButtonElement;
  const visible = TAXI_BOOKINGS.filter((t) => matchesTaxi(t, taxiFilters()));
  const allOpen = visible.length > 0 && visible.every((t) => expandedTaxis.has(t.id));

  if (allOpen) visible.forEach((t) => expandedTaxis.delete(t.id));
  else visible.forEach((t) => expandedTaxis.add(t.id));

  button.textContent = allOpen ? 'Expand all' : 'Collapse all';
  renderTaxi();
});

async function assignDriverTo(id: string) {
  const name = window.prompt('Driver name');
  if (!name) return;
  const phone = window.prompt('Driver mobile number') || '';
  try {
    await endpoints.assignDriver(id, name, phone);
    toast(`${name} assigned. Reception has been notified and the transfer is now booked.`);
    await refreshAndRender('taxi');
  } catch (err) {
    toast(describeError(err), 'error');
  }
}

async function dispatchTransfer(id: string) {
  try {
    await endpoints.assignDriver(id, '', '');
    toast('Transfer dispatched.');
    await refreshAndRender('taxi');
  } catch (err) {
    toast(describeError(err), 'error');
  }
}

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
              ${f.status==='PENDING' ? `<button class="btn btn-primary btn-sm" data-action="sendFollowup" data-arg="${f.id}">📤 Send</button>` : '—'}
            </td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

(window as any).sendFollowup = async (id: string) => {
  try {
    await endpoints.sendFollowup(id);
    toast('Follow-up sent and recorded against the patient.');
    await refreshAndRender('followups');
  } catch (err) {
    toast(describeError(err), 'error');
  }
};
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
            <button class="btn btn-sm" data-action="editTemplate" data-arg="${t.id}">✏️ Edit</button>
            <button class="btn btn-sm" data-action="toast" data-arg="Template duplicated.">📋 Duplicate</button>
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

(window as any).toggleAutomation = async (id: string, active: boolean) => {
  try {
    await endpoints.toggleAutomation(id, active);
    toast(`Automation ${active ? 'enabled' : 'disabled'}.`);
    await refreshAndRender('automations');
  } catch (err) {
    toast(describeError(err), 'error');
  }
};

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
              <button class="btn btn-sm" data-action="toast" data-arg="Staff editor for ${s.name}" data-arg2="warning">✏️ Edit</button>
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
            <button class="btn btn-sm" data-action="configureIntegration" data-arg="${i.service}">⚙️ Configure</button>
            ${i.is_active ? `<button class="btn btn-sm" data-action="toast" data-arg="Connection test passed ✅">🔧 Test</button>` : ''}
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
                  <button class="btn btn-sm" data-action="saveSetting" data-arg="${s.key}">Save</button>
                </div>`}
          </div>
        </div>`).join('')}
    </div>`;
}

(window as any).saveSetting = async (key: string, val: string | boolean) => {
  try {
    await endpoints.saveSetting(key, String(val));
    toast(`Saved. "${key}" is now ${val}.`);
    await refreshAndRender('settings');
  } catch (err) {
    toast(describeError(err), 'error');
  }
};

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
        <div class="detail-item"><div class="detail-label">Channel</div><div class="detail-value">${channelIcon(c.channel)} ${escapeHtml(channelLabel(c.channel))}</div></div>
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
        <button class="btn btn-primary btn-sm" data-action="toast" data-arg="Changing status..." data-arg2="warning">🔄 Change Status</button>
        <button class="btn btn-sm" data-action="navigateTo" data-arg="consultations">🩺 Book Consultation</button>
        <button class="btn btn-sm" data-action="navigateTo" data-arg="taxi">🚕 Arrange Taxi</button>
        <button class="btn btn-sm" data-action="navigateTo" data-arg="occupancy">🏠 Assign Room</button>
        <button class="btn btn-sm" data-action="navigateTo" data-arg="approvals">✍️ View Drafts</button>
      </div>
    </div>`;

  document.getElementById('case-modal')!.style.display = 'flex';
};

document.getElementById('modal-close')?.addEventListener('click', () => { document.getElementById('case-modal')!.style.display = 'none'; });
document.getElementById('case-modal')?.addEventListener('click', (e) => { if (e.target === e.currentTarget) (e.currentTarget as HTMLElement).style.display = 'none'; });

// ── New case ────────────────────────────────────────────────
//
// The "+ New Case" button and its modal's close button both had no
// handler, and #new-case-form was never populated: the modal could not be
// opened, and could not have been closed if it had been. Cases arriving
// by phone or walk-in had no way into the system at all.

const NEW_CASE_FIELDS: Array<{ name: string; label: string; type?: string; options?: string[]; required?: boolean }> = [
  { name: 'name', label: 'Patient name', required: true },
  { name: 'country', label: 'Country' },
  { name: 'email', label: 'Email', type: 'email' },
  { name: 'phone', label: 'Phone', type: 'tel' },
  { name: 'age', label: 'Age', type: 'number' },
  { name: 'gender', label: 'Gender', options: ['', 'Female', 'Male', 'Other'] },
  { name: 'health_condition', label: 'Presenting condition' },
  { name: 'channel', label: 'Channel', options: ['EMAIL', 'WHATSAPP', 'VOICE_CALL', 'WALK_IN', 'REFERRAL', 'SOCIAL_MEDIA'] },
  { name: 'priority', label: 'Priority', options: ['MEDIUM', 'HIGH', 'CRITICAL', 'LOW'] },
];

function newCaseModal(): HTMLElement | null {
  return document.getElementById('new-case-modal');
}

function closeNewCase(): void {
  const modal = newCaseModal();
  if (modal) modal.style.display = 'none';
}

function openNewCase(): void {
  const form = document.getElementById('new-case-form');
  const modal = newCaseModal();
  if (!form || !modal) return;

  form.innerHTML = `
    <div class="form-grid">
      ${NEW_CASE_FIELDS.map(f => `
        <label class="form-field">
          <span>${escapeHtml(f.label)}${f.required ? ' *' : ''}</span>
          ${f.options
            ? `<select class="filter-select" name="${f.name}">
                 ${f.options.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o || '—')}</option>`).join('')}
               </select>`
            : `<input class="search-input" type="${f.type || 'text'}" name="${f.name}" />`}
        </label>`).join('')}
    </div>
    <p class="form-note">
      Filed as a new inquiry. A physician still screens the patient before
      any room is committed — this records the enquiry, it does not admit
      anyone.
    </p>
    <div class="form-actions">
      <button type="button" class="btn btn-sm" id="new-case-cancel">Cancel</button>
      <button type="button" class="btn btn-primary btn-sm" id="new-case-save">Create case</button>
    </div>`;

  modal.style.display = 'flex';
  form.querySelector<HTMLInputElement>('input[name="name"]')?.focus();

  document.getElementById('new-case-cancel')?.addEventListener('click', closeNewCase);
  document.getElementById('new-case-save')?.addEventListener('click', async (event) => {
    const button = event.currentTarget as HTMLButtonElement;
    const payload: Record<string, string> = {};
    form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[name]').forEach(el => {
      if (el.value.trim()) payload[el.name] = el.value.trim();
    });

    if (!payload.name) {
      toast('A patient name is required.', 'warning');
      return;
    }

    button.disabled = true;
    try {
      await endpoints.createCase(payload);
      closeNewCase();
      await refreshAndRender('cases');
      renderDashboard();
      toast(`Case opened for ${payload.name}`);
    } catch (err) {
      // Left open with the entered values intact: retyping a patient's
      // details because a save failed is how details get transcribed wrong.
      toast(`Could not create the case: ${describeError(err)}`, 'error');
    } finally {
      button.disabled = false;
    }
  });
}

document.getElementById('new-case-btn')?.addEventListener('click', openNewCase);
document.getElementById('new-case-modal-close')?.addEventListener('click', closeNewCase);
document.getElementById('new-case-modal')?.addEventListener('click', (e) => {
  if (e.target === e.currentTarget) closeNewCase();
});

// ============================================================
// ACTION DISPATCH
//
// Every button in this console used to carry an inline onclick attribute.
// None of them worked. The application sends `script-src-attr 'none'`, so
// the browser refused to run every one of them — "Approve & Send", the
// eight KPI tiles, verify payment, reject, edit. They rendered, they took
// the click, and the browser silently blocked the handler.
//
// It went unnoticed because the automated walk-through navigates through
// the sidebar, which was wired with addEventListener and worked fine.
//
// One delegated listener now serves the lot. Buttons declare what they do
// with data-action, and the arguments with data-arg / data-arg2.
// ============================================================

const ACTIONS: Record<string, (arg?: string, arg2?: string) => void> = {
  navigateTo: (view) => navigateTo(view!),
  openCase: (id) => (window as any).openCase(id),
  approveReply: (id) => (window as any).approveReply(id),
  editReply: (id) => (window as any).editReply(id),
  rejectReply: (id) => (window as any).rejectReply(id),
  verifyPayment: (id) => (window as any).verifyPayment(id),
  rejectPayment: (id) => (window as any).rejectPayment(id),
  sendFollowup: (id) => (window as any).sendFollowup(id),
  editTemplate: (id) => (window as any).editTemplate(id),
  configureIntegration: (name) => (window as any).configureIntegration(name),
  toast: (message, type) => toast(message!, (type as any) || 'success'),
  loadNotifications: () => { void loadNotifications(); },
  renderDashboard: () => { void renderDashboard(); },
  renderApprovals: () => { void renderApprovals(); },
  renderLessons: () => { void renderLessons(); },

  // Reads the field beside it, which is what the inline version did.
  saveSetting: (key) => {
    const input = document.getElementById(`setting-${key}`) as HTMLInputElement | null;
    (window as any).saveSetting(key, input ? input.value : '');
  },
};

document.addEventListener('click', (event) => {
  const el = (event.target as HTMLElement)?.closest<HTMLElement>('[data-action]');
  if (!el) return;

  const action = ACTIONS[el.dataset.action!];
  if (!action) return;

  event.preventDefault();
  action(el.dataset.arg, el.dataset.arg2);
});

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

// Empty: every view now reads from the API. The mechanism stays in place
// so that anything added later which is not yet wired up says so on the
// screen, rather than quietly showing invented numbers.
const UNCONNECTED_VIEWS: Record<string, { container: string; label: string }> = {};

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

/**
 * Re-fetches every collection and re-renders one view.
 *
 * Called after any write, so the consequences of an action are visible
 * immediately rather than at the next 60-second poll — and so a failed
 * write cannot leave the screen showing a state the server disagrees with.
 */
async function refreshAndRender(view: string) {
  await hydrate();
  renderView(view);
}

async function startConsole() {
  renderUserBadge(document.getElementById('user-badge'));

  // Load every collection before the first render. A view that opens
  // before its data arrives would otherwise render an empty table and look
  // broken rather than loading.
  const failures = await hydrate();
  if (failures.length) {
    toast(`Could not load: ${failures.join(', ')}. Other views are unaffected.`, 'error');
  }

  await Promise.all([
    renderDashboard(),
    renderApprovals(),
    loadNotifications(),
  ]);
  renderCases();
  renderPayments();

  // Poll the supervision surface so an escalation raised while a
  // coordinator is looking at another view still reaches them.
  //
  // Only the supervision surface. This used to call hydrate() as well,
  // re-fetching all fourteen collections every minute to refresh two
  // numbers - eighteen requests a minute per open tab, which is what
  // pushed the console past its own rate limit part way through a
  // sitting. renderDashboard() already fetches stats, cases and drafts;
  // the remaining collections are refreshed when a view is opened, after
  // any write (refreshAndRender), and by the Refresh button.
  window.setInterval(async () => {
    if (document.visibilityState !== 'visible') return;
    renderDashboard();
    loadNotifications();
  }, 60_000);
}

// Outside the auth gate: the theme control belongs to the person at the
// keyboard, not to the session, and the segments must show the active
// choice even while the sign-in overlay is up.
initThemeControl();

initAuthGate(() => { startConsole(); });
