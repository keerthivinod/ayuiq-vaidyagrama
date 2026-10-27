/**
 * Outreach & after-care.
 *
 * The screen for the agent that writes to people the team would otherwise
 * have to chase by hand: contacts the house provides, and patients who
 * have gone home. Three questions, three tabs:
 *
 *   Waiting for you  — notes the agent has written and a person must OK
 *   Replies          — who wrote back, how it was read, and where it went
 *   Everyone         — every person, their stage, their next note, and how
 *                      likely they are to come
 *
 * The pace strip at the top is the "not spam" promise made visible: how
 * many notes went today against the day's hard limits.
 */

import './outreach.css';
import {
  outreachApi, describeError, escapeHtml, initialsOf, stepOf, when, trackTag, stagePill,
  channelIcon, meter, detailChips, categoryChip, place, STAGES,
  type OutreachDeps, type OutreachOverview, type OutreachMessage, type OutreachContact, type RoundSummary,
} from './outreach-shared';
import { openContactPanel, openImportPanel, openSettingsPanel } from './outreach-panels';

type Tab = 'waiting' | 'replies' | 'everyone';

let deps: OutreachDeps;
let tab: Tab = 'waiting';
const filters = { track: '', stage: '', search: '' };
let overview: (OutreachOverview & { demo?: boolean }) | null = null;
let queue: OutreachMessage[] = [];
let replies: OutreachMessage[] = [];
let contacts: OutreachContact[] = [];
let wired = false;
let searchTimer = 0;

function root(): HTMLElement {
  return document.getElementById('outreach-content')!;
}

export async function renderOutreach(injected: OutreachDeps): Promise<void> {
  deps = injected;
  const container = root();
  if (!wired) { wire(container); wired = true; }
  if (!overview) container.innerHTML = '<div class="or-loading">Loading outreach…</div>';
  try {
    await load();
    draw();
  } catch (err) {
    container.innerHTML = `<div class="or-empty">Could not load outreach: ${escapeHtml(describeError(err))}</div>`;
  }
}

async function load(): Promise<void> {
  [overview, queue, replies, contacts] = await Promise.all([
    outreachApi.overview(), outreachApi.queue(), outreachApi.replies(), outreachApi.contacts(filters),
  ]);
}

/** Reload everything and redraw — after any action. */
export async function refreshOutreach(): Promise<void> {
  await load();
  draw();
  deps.refreshNotifications();
}

function draw(): void {
  if (!overview) return;
  root().innerHTML = `${paceStrip(overview)}${tabBar()}<div class="or-body">${tabBody()}</div>`;
  updateBadge();
}

function updateBadge(): void {
  const badge = document.getElementById('badge-outreach');
  if (!badge) return;
  badge.textContent = String(queue.length);
  badge.style.display = queue.length ? '' : 'none';
}

// ── Pace strip ──────────────────────────────────────────────

function gauge(label: string, used: number, limit: number, hint: string): string {
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  return `
    <div class="or-gauge ${pct >= 100 ? 'or-gauge-full' : ''}" title="${escapeHtml(hint)}">
      <div class="or-gauge-label">${escapeHtml(label)}</div>
      <div class="or-gauge-figure"><strong>${used}</strong><span>/ ${limit}</span></div>
      <div class="or-gauge-track"><div class="or-gauge-fill" style="width:${pct}%"></div></div>
    </div>`;
}

function paceStrip(o: OutreachOverview & { demo?: boolean }): string {
  const s = o.settings;
  const mode = !s.enabled
    ? '<span class="or-mode or-mode-paused">Paused</span> Nothing will be written or sent until it is switched back on.'
    : s.mode === 'review'
      ? '<span class="or-mode">Review mode</span> Every note waits for a person to press Send.'
      : '<span class="or-mode or-mode-auto">Automatic</span> Notes go by themselves, within these limits.';
  const channels = o.demo
    ? 'Demo — notes are simulated; nothing leaves the building.'
    : `✉️ Email ${o.channels.email ? 'connected' : 'not connected'} · 💬 WhatsApp ${o.channels.whatsapp ? (o.channels.whatsapp_template ? 'connected' : 'connected, no first-message template') : 'not connected'}`;

  return `
    <section class="or-pace">
      <div class="or-pace-intro">
        <div class="or-pace-mode">${mode}</div>
        <div class="or-pace-window">Writes ${s.window_start_hour}:00–${s.window_end_hour}:00 in each person's own time, Monday to Saturday, never twice within ${s.min_days_between} days.</div>
        <div class="or-pace-channels">${escapeHtml(channels)}</div>
      </div>
      <div class="or-gauges">
        ${gauge('Notes today', o.today.total, o.today.limits.total, 'All notes written today, sent or waiting')}
        ${gauge('First notes', o.today.first_touch, o.today.limits.first_touch, 'Notes to people never written to before')}
        ${gauge('WhatsApp', o.today.whatsapp, o.today.limits.whatsapp, 'Notes going by WhatsApp today')}
      </div>
      <div class="or-pace-actions">
        <button class="btn btn-primary btn-sm" data-or="run">▶ Run today's round</button>
        <button class="btn btn-sm" data-or="import">⇪ Add contacts</button>
        <button class="btn btn-sm" data-or="settings">⚙ Pace & limits</button>
      </div>
    </section>`;
}

// ── Tabs ────────────────────────────────────────────────────

function tabBar(): string {
  const doctor = replies.filter((m) => m.analysis?.needs_doctor).length;
  const tabs: [Tab, string, string][] = [
    ['waiting', 'Waiting for you', String(queue.length)],
    ['replies', 'Replies', doctor ? `${replies.length} · ${doctor} for doctors` : String(replies.length)],
    ['everyone', 'Everyone', String(overview?.counts.total ?? contacts.length)],
  ];
  return `
    <nav class="or-tabs" role="tablist">
      ${tabs.map(([key, label, count]) => `
        <button role="tab" class="or-tab ${tab === key ? 'is-active' : ''}" aria-selected="${tab === key}" data-or="tab" data-tab="${key}">
          ${label}<span class="or-tab-count">${escapeHtml(count)}</span>
        </button>`).join('')}
    </nav>`;
}

function tabBody(): string {
  if (tab === 'waiting') return waitingView();
  if (tab === 'replies') return repliesView();
  return everyoneView();
}

// ── Waiting for you ─────────────────────────────────────────

function waitingView(): string {
  if (!queue.length) {
    return `<div class="or-empty">
      <div class="or-empty-mark">✓</div>
      <p>Nothing waiting. When a note falls due, the agent writes it here for you to read before it goes.</p>
      <button class="btn btn-sm" data-or="run">Run today's round now</button>
    </div>`;
  }
  return `<div class="or-queue">${queue.map(noteCard).join('')}</div>`;
}

function noteCard(m: OutreachMessage): string {
  const c = m.contact!;
  const forWhom = c.track === 'post_discharge' && c.vaidya_name ? ` · patient of ${escapeHtml(c.vaidya_name)}` : '';
  return `
    <article class="or-card" data-message="${escapeHtml(m.id)}">
      <header class="or-card-head">
        <div class="or-avatar">${escapeHtml(initialsOf(c.name))}</div>
        <div class="or-who">
          <button class="or-name" data-or="contact" data-id="${escapeHtml(c.id)}">${escapeHtml(c.name || c.email || c.phone || 'Unnamed')}</button>
          <span>${place(c)}${m.local_time ? ` · <b>${escapeHtml(m.local_time)}</b> their time` : ''}${forWhom}</span>
        </div>
        <div class="or-card-tags">${trackTag(c.track)}${channelIcon(m.channel)}</div>
      </header>
      <div class="or-step">${escapeHtml(stepOf(m))}<span class="or-step-why">${escapeHtml(c.source || c.source_kind.replace(/_/g, ' '))}</span></div>
      ${m.in_window === false ? `<div class="or-late">It is ${escapeHtml(m.local_time || 'outside their day')} where they are. Sending now lands outside their daytime — you may prefer to wait.</div>` : ''}
      ${m.channel === 'email' && m.subject ? `<div class="or-subject"><span>Subject</span> ${escapeHtml(m.subject)}</div>` : ''}
      <textarea class="or-note" rows="9" aria-label="Note to ${escapeHtml(c.name || 'contact')}">${escapeHtml(m.body)}</textarea>
      ${m.channel === 'whatsapp' && !c.last_reply_at ? '<p class="or-fineprint">WhatsApp opens with your approved template; this note is what staff see & what is kept on record.</p>' : ''}
      <footer class="or-card-actions">
        <button class="btn btn-primary btn-sm" data-or="send" data-id="${escapeHtml(m.id)}">Send</button>
        <button class="btn btn-sm" data-or="skip" data-id="${escapeHtml(m.id)}">Skip this note</button>
        <span class="or-edited" hidden>Edited — your version will be sent</span>
      </footer>
    </article>`;
}

// ── Replies ─────────────────────────────────────────────────

function repliesView(): string {
  if (!replies.length) {
    return '<div class="or-empty"><p>No replies yet. When someone writes back, the sequence stops for them and their reply appears here.</p></div>';
  }
  const doctors = replies.filter((m) => m.analysis?.needs_doctor || m.contact?.track === 'post_discharge');
  const team = replies.filter((m) => !doctors.includes(m));
  return `
    <div class="or-columns">
      <section>
        <h3 class="or-col-title">For the doctors <span>after-care replies & health concerns</span></h3>
        ${doctors.length ? doctors.map(replyCard).join('') : '<p class="or-quiet">Nothing for the doctors.</p>'}
      </section>
      <section>
        <h3 class="or-col-title">For admissions <span>leads, questions & everyone else</span></h3>
        ${team.length ? team.map(replyCard).join('') : '<p class="or-quiet">Nothing for admissions.</p>'}
      </section>
    </div>`;
}

function replyCard(m: OutreachMessage): string {
  const c = m.contact!;
  // Red is for health concerns only; a medicine refill is routine.
  const tone = m.analysis?.urgency === 'urgent' ? 'urgent' : m.analysis?.urgency === 'high' ? 'doctor' : '';
  return `
    <article class="or-reply ${tone ? `or-reply-${tone}` : ''}">
      <header class="or-card-head">
        <div class="or-avatar">${escapeHtml(initialsOf(c.name))}</div>
        <div class="or-who">
          <button class="or-name" data-or="contact" data-id="${escapeHtml(c.id)}">${escapeHtml(c.name || 'Unnamed')}</button>
          <span>${place(c)} · ${escapeHtml(when(m.created_at))}</span>
        </div>
        <div class="or-card-tags">${trackTag(c.track)}</div>
      </header>
      <blockquote class="or-quote">${escapeHtml(m.body)}</blockquote>
      <div class="or-reply-read">${categoryChip(m.analysis)}${stagePill(c.stage)}</div>
      ${detailChips(m.analysis?.details)}
      ${c.track === 'prospect' && c.stage !== 'opted_out' ? meter(c) : ''}
      <footer class="or-card-actions">
        <button class="btn btn-sm" data-or="contact" data-id="${escapeHtml(c.id)}">Open person</button>
        ${c.reply_case_id || c.case_id ? `<button class="btn btn-sm" data-or="case" data-id="${escapeHtml(c.reply_case_id || c.case_id || '')}">Open case</button>` : ''}
      </footer>
    </article>`;
}

// ── Everyone ────────────────────────────────────────────────

function everyoneView(): string {
  const trackButton = (value: string, label: string) =>
    `<button class="or-seg ${filters.track === value ? 'is-active' : ''}" data-or="track" data-track="${value}">${label}</button>`;
  return `
    <div class="or-filters">
      <div class="or-segmented">${trackButton('', 'All')}${trackButton('prospect', 'Prospects')}${trackButton('post_discharge', 'After-care')}</div>
      <select class="filter-select" id="or-stage" aria-label="Stage">
        <option value="">Every stage</option>
        ${Object.entries(STAGES).map(([k, v]) => `<option value="${k}" ${filters.stage === k ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}
      </select>
      <input class="search-input" id="or-search" type="search" placeholder="Name, email, phone, country…" value="${escapeHtml(filters.search)}" />
    </div>
    <div id="or-people">${peopleTable()}</div>`;
}

function nextNote(c: OutreachContact): string {
  if (c.hold_reason && ['held', 'paused', 'skipped'].includes(c.stage)) return `<span class="or-hold">${escapeHtml(c.hold_reason)}</span>`;
  if (!c.next_due_at) return '<span class="or-quiet">—</span>';
  return escapeHtml(new Date(c.next_due_at) <= new Date() ? 'Due now' : when(c.next_due_at, { future: true }));
}

function peopleTable(): string {
  if (!contacts.length) return '<div class="or-empty"><p>Nobody matches.</p></div>';
  return `
    <table class="cases-table or-table">
      <thead><tr><th>Person</th><th>Track</th><th>Stage</th><th>Next note</th><th>Notes</th><th>Likely to come</th></tr></thead>
      <tbody>
        ${contacts.map((c) => `
          <tr class="or-row" data-or="contact" data-id="${escapeHtml(c.id)}" tabindex="0">
            <td><div class="or-person"><div class="or-avatar or-avatar-sm">${escapeHtml(initialsOf(c.name))}</div>
              <div><strong>${escapeHtml(c.name || c.email || c.phone || 'Unnamed')}</strong><span>${place(c)}</span></div></div></td>
            <td>${trackTag(c.track)}</td>
            <td>${stagePill(c.stage)}${c.last_reply_label ? `<div class="or-sub">${escapeHtml(c.last_reply_label)}</div>` : ''}</td>
            <td>${nextNote(c)}</td>
            <td>${c.touches}</td>
            <td class="or-cell-meter">${c.track === 'prospect' ? meter(c) : '<span class="or-quiet">After-care</span>'}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

async function reloadPeople(): Promise<void> {
  contacts = await outreachApi.contacts(filters);
  const target = document.getElementById('or-people');
  if (target) target.innerHTML = peopleTable();
}

// ── Actions ─────────────────────────────────────────────────

function describeRound(r: RoundSummary): string {
  if (r.busy) return 'A round is already running.';
  if (r.paused) return 'Outreach is paused — switch it on under Pace & limits.';
  const parts: string[] = [];
  if (r.queued_for_review) parts.push(`${r.queued_for_review} note${r.queued_for_review > 1 ? 's' : ''} ready for you`);
  if (r.sent) parts.push(`${r.sent} sent`);
  if (r.enrolled) parts.push(`${r.enrolled} newly discharged patient${r.enrolled > 1 ? 's' : ''} in after-care`);
  if (r.waiting_for_daytime) parts.push(`${r.waiting_for_daytime} waiting for their daytime`);
  const deferred = Object.values(r.deferred || {}).reduce((a, b) => a + b, 0);
  if (deferred) parts.push(`${deferred} held for tomorrow by the daily limit`);
  if (r.held) parts.push(`${r.held} need your help`);
  if (r.failed) parts.push(`${r.failed} failed`);
  return parts.length ? `${parts.join(' · ')}.` : 'Nothing was due right now.';
}

async function act(button: HTMLButtonElement, work: () => Promise<void>): Promise<void> {
  const label = button.textContent;
  button.disabled = true;
  button.textContent = 'Working…';
  try {
    await work();
  } catch (err) {
    deps.toast(describeError(err), 'error');
    button.disabled = false;
    button.textContent = label;
  }
}

async function handle(el: HTMLElement): Promise<void> {
  const action = el.dataset.or;
  const id = el.dataset.id || '';
  const button = el as HTMLButtonElement;

  switch (action) {
    case 'tab':
      tab = el.dataset.tab as Tab;
      draw();
      return;
    case 'track':
      filters.track = el.dataset.track || '';
      await reloadPeople();
      document.querySelectorAll('.or-seg').forEach((s) => s.classList.toggle('is-active', (s as HTMLElement).dataset.track === filters.track));
      return;
    case 'contact':
      openContactPanel(id, deps, refreshOutreach);
      return;
    case 'case':
      deps.openCase(id);
      return;
    case 'import':
      openImportPanel(deps, refreshOutreach);
      return;
    case 'settings':
      if (overview) openSettingsPanel(overview.settings, deps, refreshOutreach);
      return;
    case 'run':
      await act(button, async () => {
        const summary = await outreachApi.run();
        deps.toast(describeRound(summary), summary.failed ? 'warning' : 'success');
        tab = 'waiting';
        await refreshOutreach();
      });
      return;
    case 'send':
      await act(button, async () => {
        const card = el.closest('.or-card');
        const textarea = card?.querySelector<HTMLTextAreaElement>('.or-note');
        const original = queue.find((m) => m.id === id)?.body;
        const edited = textarea && textarea.value !== original ? textarea.value : undefined;
        const result = await outreachApi.send(id, edited);
        deps.toast(result.status === 'simulated' ? 'Sent (simulated in the demo).' : 'Sent.');
        await refreshOutreach();
      });
      return;
    case 'skip':
      await act(button, async () => {
        await outreachApi.skip(id);
        deps.toast('Skipped. Their next note will follow on its usual day.', 'warning');
        await refreshOutreach();
      });
      return;
    default:
  }
}

function wire(container: HTMLElement): void {
  container.addEventListener('click', (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>('[data-or]');
    if (!el || !container.contains(el)) return;
    event.preventDefault();
    void handle(el);
  });
  container.addEventListener('keydown', (event) => {
    const el = event.target as HTMLElement;
    if (event.key === 'Enter' && el.classList.contains('or-row')) void handle(el);
  });
  container.addEventListener('input', (event) => {
    const el = event.target as HTMLElement;
    if (el.classList.contains('or-note')) {
      const card = el.closest('.or-card');
      const original = queue.find((m) => m.id === (card as HTMLElement)?.dataset.message)?.body;
      card?.querySelector<HTMLElement>('.or-edited')?.toggleAttribute('hidden', (el as HTMLTextAreaElement).value === original);
    }
    if (el.id === 'or-search') {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        filters.search = (el as HTMLInputElement).value.trim();
        void reloadPeople();
      }, 250);
    }
  });
  container.addEventListener('change', (event) => {
    const el = event.target as HTMLElement;
    if (el.id === 'or-stage') {
      filters.stage = (el as HTMLSelectElement).value;
      void reloadPeople();
    }
  });
}
