/**
 * Live Agent Console.
 *
 * Shows the agent as a small team at work, in two rooms:
 *
 *   Incoming messages  — the Back Office: five helpers who handle every
 *                        message, one desk at a time. Runs are real calls,
 *                        streamed, so the picture moves as each stage
 *                        actually finishes.
 *   Outreach           — the helper who writes to people full time, kept in
 *                        step with the outreach agent's own state.
 *
 * A hospital evaluating this needs to see the agent refuse things, not just
 * watch it succeed — so the samples include the messages it must not
 * answer on its own, and the technical trace stays one click away.
 */

import './agent-console.css';
import './agent-team/agent-team.css';
import { endpoints, ApiError, getCurrentUser, type OperationsAnswer, type ShiftHandover } from './api';
import { escapeHtml } from './auth-ui';
import { mountIncoming, type IncomingTab, type Scenario } from './agent-team/incoming';
import { mountOutreachTab, type OutreachTab } from './agent-team/outreach-tab';
import { type Team, getTeam, loadTeam, onTeamChange } from './agent-team/team';

type Tab = 'incoming' | 'outreach';

let scenarios: Scenario[] = [];
let activeTab: Tab = 'incoming';
let current: IncomingTab | OutreachTab | null = null;
let clockTimer = 0;

const ADMIN_ROLES = ['hospital_admin', 'super_admin'];
const OUTREACH_WRITE_ROLES = ['admissions', 'hospital_admin', 'super_admin'];

function describeError(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Unexpected error.';
}

function isNight(team: Team): boolean {
  if (team.time === 'day') return false;
  if (team.time === 'night') return true;
  const hour = new Date().getHours();
  return hour < 6 || hour >= 19;
}

// ── Shell ───────────────────────────────────────────────────

function shell(): string {
  const role = getCurrentUser()?.role || '';
  return `
    <div class="at-console">
      <section class="at-hero">
        <div>
          <h3 class="at-hero-title">Meet your AI team</h3>
          <p>Every patient message passes through five helpers, one desk at a time, and a sixth writes to
            people full time. Watch what each one does — and see that nothing reaches a patient until
            someone on your team says yes.</p>
        </div>
        ${ADMIN_ROLES.includes(role) ? '<button type="button" class="btn" id="at-name-team">⚙ Name your team</button>' : ''}
      </section>

      <div class="at-tabs" role="tablist" aria-label="Rooms">
        <button type="button" role="tab" class="at-tab" id="at-tab-incoming" data-tab="incoming" aria-selected="true">
          <span>Incoming messages</span><small>five helpers · every message</small></button>
        <button type="button" role="tab" class="at-tab" id="at-tab-outreach" data-tab="outreach" aria-selected="false">
          <span>Outreach</span><small>one helper · full time</small></button>
      </div>
      <div class="at-panel" id="at-panel" role="tabpanel"></div>
    </div>

    <div class="agent-extra">
      <div class="agent-panel">
        <div class="agent-panel-title">Ask about today</div>
        <p class="agent-hint">
          A question about the hospital's current state, answered only from the live
          record — occupancy, arrivals, payments, who is waiting.
        </p>
        <div class="agent-form-row">
          <input id="agent-question" class="setting-input" style="flex:1"
            placeholder="Who arrives in the next three days?" />
          <button class="btn" id="agent-ask">Ask</button>
        </div>
        <div id="agent-answer" class="agent-answer"></div>
      </div>

      <div class="agent-panel">
        <div class="agent-panel-title">Shift handover</div>
        <p class="agent-hint">
          The agent reads everything open right now and writes the morning handover:
          what needs attention first, who is in the house, what money is outstanding.
        </p>
        <button class="btn" id="agent-brief">Write this morning's handover</button>
        <div id="agent-briefing" class="agent-answer"></div>
      </div>
    </div>`;
}

// ── Rooms ───────────────────────────────────────────────────

/**
 * Mounts one room at a time. Both pictures share gradient and pattern ids,
 * and a hidden SVG that owns them stops the visible one from painting.
 */
function showTab(tab: Tab): void {
  const panel = document.getElementById('at-panel');
  if (!panel) return;
  current?.destroy();
  activeTab = tab;
  document.querySelectorAll<HTMLElement>('.at-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === tab)));
  // A fresh element per visit: each room wires its own listeners, and they
  // must leave with it — otherwise every switch adds another click handler
  // and one press of "Run it live" starts several paid runs.
  const host = document.createElement('div');
  panel.replaceChildren(host);
  const role = getCurrentUser()?.role || '';
  current = tab === 'incoming'
    ? mountIncoming(host, scenarios, () => isNight(getTeam()))
    : mountOutreachTab(host, OUTREACH_WRITE_ROLES.includes(role));
  current.setNight(isNight(getTeam()));
}

function startClock(): void {
  window.clearInterval(clockTimer);
  clockTimer = window.setInterval(() => {
    if (!current) return;
    current.tick(new Date());
    current.setNight(isNight(getTeam()));
  }, 30000);
}

// ── Presenting what the agent answers ───────────────────────
//
// Both panels used to print the model's reply through escapeHtml into a
// single div. The model writes markdown, so a reader saw the syntax:
// "Only one arrival in the next three days: **Anke Petersen** ...
// arriving **2026-09-11**" — asterisks, ISO dates, one long line. It was
// accurate and it read like a debug dump.
//
// The endpoints now return structure, and these render it. When the model
// ignores the schema the prose fallback is rendered through the small
// formatter below, so even the degraded path never shows raw syntax.

/**
 * The narrow slice of markdown a model actually emits in these answers:
 * paragraphs, bullet lines, and **bold**.
 *
 * Escapes first and formats second, so nothing in an answer — which is
 * derived from patient records — can become markup.
 */
function formatProse(text: string): string {
  const paragraphs = escapeHtml(text.trim()).split(/\n{2,}/);

  return paragraphs.map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter(Boolean);
    const bulleted = lines.length > 0 && lines.every((line) => /^[-*•]\s+/.test(line));

    if (bulleted) {
      const points = lines
        .map((line) => emphasis(line.replace(/^[-*•]\s+/, '')))
        .map((line) => `<li>${line}</li>`)
        .join('');
      return `<ul class="agent-answer-list">${points}</ul>`;
    }
    return `<p>${emphasis(lines.join('<br>'))}</p>`;
  }).join('');
}

/** **bold** and `code`, on already-escaped text. */
function emphasis(escaped: string): string {
  return escaped
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>');
}

/** How long the answer took, and what answered it. */
function answerMeta(engine: string, ms: number, extra?: string): string {
  return `<div class="agent-answer-meta">
    <span>Read from the live record${extra ? ` · ${escapeHtml(extra)}` : ''}</span>
    <span>${escapeHtml(engine)} · ${(ms / 1000).toFixed(1)}s</span>
  </div>`;
}

/**
 * The waiting state.
 *
 * These calls take ten seconds or more — the model reads the whole
 * operational snapshot before it answers. A bare spinner for that long
 * reads as a hang, so it says what it is doing.
 */
function waitingFor(what: string): string {
  return `<div class="agent-waiting">
    <div class="agent-spinner"></div>
    <span>${escapeHtml(what)}</span>
  </div>`;
}

/** An answer to a question about today. */
function renderAnswer(res: OperationsAnswer): string {
  if (!res.structured) {
    return `<div class="agent-answer-card">
      <div class="agent-answer-body">${formatProse(res.answer)}</div>
      ${answerMeta(res.engine, res.ms)}
    </div>`;
  }

  const items = res.items.map((item) => `
    <li class="agent-record">
      <div class="agent-record-head">
        <span class="agent-record-title">${escapeHtml(item.title)}</span>
        ${item.meta ? `<span class="agent-record-meta">${escapeHtml(item.meta)}</span>` : ''}
      </div>
      ${item.details.length
        ? `<ul class="agent-record-details">${
            item.details.map((d) => `<li>${escapeHtml(d)}</li>`).join('')
          }</ul>`
        : ''}
    </li>`).join('');

  return `<div class="agent-answer-card">
    ${res.headline ? `<p class="agent-answer-headline">${escapeHtml(res.headline)}</p>` : ''}
    ${items ? `<ul class="agent-records">${items}</ul>` : ''}
    ${res.note ? `<p class="agent-answer-note">${escapeHtml(res.note)}</p>` : ''}
    ${answerMeta(res.engine, res.ms)}
  </div>`;
}

/** The morning handover. */
function renderHandover(res: ShiftHandover): string {
  if (!res.structured) {
    return `<div class="agent-answer-card">
      <div class="agent-answer-body">${formatProse(res.briefing)}</div>
      ${answerMeta(res.engine, res.ms)}
    </div>`;
  }

  const written = new Date(res.generated_at).toLocaleTimeString('en-IN', {
    hour: '2-digit', minute: '2-digit',
  });

  const sections = res.sections.map((section, index) => `
    <section class="agent-handover-section${index === 0 ? ' first' : ''}">
      <h4>${escapeHtml(section.title)}</h4>
      <ul>${section.lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
    </section>`).join('');

  return `<div class="agent-answer-card">
    ${res.summary ? `<p class="agent-answer-headline">${escapeHtml(res.summary)}</p>` : ''}
    <div class="agent-handover">${sections}</div>
    ${answerMeta(res.engine, res.ms, `written ${written}`)}
  </div>`;
}

// ── Behaviour ───────────────────────────────────────────────

function setBusy(id: string, busy: boolean, idleLabel: string) {
  const button = document.getElementById(id) as HTMLButtonElement | null;
  if (!button) return;
  button.disabled = busy;
  button.textContent = busy ? 'Working…' : idleLabel;
}

function wireUp() {
  document.querySelectorAll<HTMLElement>('.at-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const next = tab.dataset.tab as Tab;
      if (next !== activeTab) showTab(next);
    });
  });

  document.getElementById('at-name-team')?.addEventListener('click', () => {
    document.getElementById('nav-settings')?.click();
    window.setTimeout(() => document.getElementById('agent-team-settings')?.scrollIntoView({ behavior: 'smooth' }), 300);
  });

  const askQuestion = async () => {
    const input = document.getElementById('agent-question') as HTMLInputElement;
    const target = document.getElementById('agent-answer')!;
    if (!input.value.trim()) return;

    setBusy('agent-ask', true, 'Ask');
    target.innerHTML = waitingFor('Reading the register…');
    try {
      const res = await endpoints.agentAsk(input.value.trim());
      target.innerHTML = renderAnswer(res);
    } catch (err) {
      target.innerHTML = `<div class="agent-warning">${escapeHtml(describeError(err))}</div>`;
    } finally {
      setBusy('agent-ask', false, 'Ask');
    }
  };

  document.getElementById('agent-ask')?.addEventListener('click', askQuestion);

  // Typing a question and pressing Enter is what everyone does first.
  document.getElementById('agent-question')?.addEventListener('keydown', (event) => {
    if ((event as KeyboardEvent).key === 'Enter') {
      event.preventDefault();
      void askQuestion();
    }
  });

  document.getElementById('agent-brief')?.addEventListener('click', async () => {
    const target = document.getElementById('agent-briefing')!;
    setBusy('agent-brief', true, "Write this morning's handover");
    target.innerHTML = waitingFor('Reading everything open right now…');
    try {
      const res = await endpoints.agentBriefing();
      target.innerHTML = renderHandover(res);
    } catch (err) {
      target.innerHTML = `<div class="agent-warning">${escapeHtml(describeError(err))}</div>`;
    } finally {
      setBusy('agent-brief', false, "Write this morning's handover");
    }
  });

  // A rename in System Settings shows here without a reload.
  onTeamChange((team) => {
    current?.applyTeam(team);
    current?.setNight(isNight(team));
  });
}

/** Renders the console. Safe to call repeatedly; scenarios load once. */
export async function renderAgentConsole() {
  const container = document.getElementById('agent-content');
  if (!container) return;

  // Preserve whatever is on screen when re-navigating back to the view.
  if (container.dataset.ready === 'true') return;

  if (!scenarios.length) {
    try {
      scenarios = (await endpoints.agentScenarios()) as Scenario[];
    } catch (err) {
      container.innerHTML = `<div class="agent-warning">
        <strong>Could not load the console.</strong> ${escapeHtml(describeError(err))}
      </div>`;
      return;
    }
  }
  try {
    await loadTeam();
  } catch {
    // The original names still show; renaming is a nicety, not a blocker.
  }

  container.innerHTML = shell();
  container.dataset.ready = 'true';
  wireUp();
  showTab('incoming');
  startClock();
}
