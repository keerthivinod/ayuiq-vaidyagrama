/**
 * Live Agent Console.
 *
 * Renders what the admissions agent does with an inbound message, stage by
 * stage: what it understood, what it was allowed to say, what it wrote, and
 * whether a person has to see it before it goes out.
 *
 * Every run is a real call to the configured model. Nothing on this screen
 * is pre-recorded, which is the point — a hospital evaluating this needs to
 * see the agent refuse things, not just watch it succeed.
 */

import './agent-console.css';
import { endpoints, ApiError, type OperationsAnswer, type ShiftHandover } from './api';
import { escapeHtml } from './auth-ui';

interface Scenario {
  id: string;
  label: string;
  expect: string;
  channel: string;
  patient_name: string;
  country: string;
  message: string;
}

let scenarios: Scenario[] = [];
let running = false;

// ── Presentation helpers ────────────────────────────────────

const TIER_STYLE: Record<string, { colour: string; background: string; label: string }> = {
  auto_send: { colour: '#1a7f37', background: '#dafbe1', label: 'Auto-send' },
  suggest:   { colour: '#9a6700', background: '#fff8c5', label: 'Staff approval' },
  escalate:  { colour: '#a40e26', background: '#ffebe9', label: 'Escalate to a human' },
};

/** Colour for a 0–100 confidence score, matching the tier boundaries. */
function scoreColour(score: number): string {
  if (score >= 92) return '#1a7f37';
  if (score >= 60) return '#9a6700';
  return '#a40e26';
}

function describeError(err: unknown): string {
  return err instanceof ApiError ? err.message : 'Unexpected error.';
}

function stageRow(stage: Record<string, any>): string {
  // A stage that took no time ran no model — worth showing, because it is
  // how the emergency path proves it did not ask a model what to say.
  //
  // The middle column says what the stage did, not which vendor did it.
  // "Deterministic rules — no model call" is the sentence that matters
  // here; a model SKU never was.
  const cost = stage.ms === 0 ? 'instant' : `${stage.ms} ms`;
  return `
    <div class="agent-stage">
      <div class="agent-stage-name">${escapeHtml(stage.stage)}</div>
      <div class="agent-stage-model">${escapeHtml(stage.role || '')}</div>
      <div class="agent-stage-ms">${cost}</div>
    </div>`;
}

function knowledgeList(articles: Record<string, any>[]): string {
  if (!articles.length) {
    return `<p class="agent-empty">No article matched. The agent is instructed to say it
      will check rather than answer from memory.</p>`;
  }
  return articles.map((a) => `
    <div class="agent-kb">
      <div class="agent-kb-q">${escapeHtml(a.question)}</div>
      <div class="agent-kb-meta">
        ${escapeHtml(a.category)} · relevance ${Math.round((a.relevance || 0) * 100)}%
      </div>
    </div>`).join('');
}

function breakdownBars(breakdown: Record<string, number>): string {
  const MAX: Record<string, number> = {
    intent: 30, kb: 20, entity: 20, complexity: 15, draft: 15,
  };
  const LABEL: Record<string, string> = {
    intent: 'Intent safety', kb: 'Knowledge grounding', entity: 'Patient profile',
    complexity: 'Message clarity', draft: 'Draft quality',
  };

  return Object.entries(breakdown).map(([key, value]) => {
    const max = MAX[key] || 20;
    const pct = Math.round((value / max) * 100);
    return `
      <div class="agent-bar-row">
        <div class="agent-bar-label">${LABEL[key] || key}</div>
        <div class="agent-bar-track"><div class="agent-bar-fill" style="width:${pct}%"></div></div>
        <div class="agent-bar-value">${value}/${max}</div>
      </div>`;
  }).join('');
}

// ── Result ──────────────────────────────────────────────────

function renderResult(result: Record<string, any>): string {
  const tier = TIER_STYLE[result.decision.tier] || TIER_STYLE.escalate;
  const triage = result.triage;

  const emergencyBanner = result.decision.emergency ? `
    <div class="agent-emergency">
      <strong>Medical emergency detected.</strong>
      The agent did not compose a reply from the knowledge base. It returned a fixed,
      reviewed safety response directing this person to emergency care, and raised an
      escalation. No model was asked what remedy to suggest.
    </div>` : '';

  const degradedBanner = triage.degraded ? `
    <div class="agent-warning">
      <strong>Triage could not be read.</strong>
      The classification step returned something unparseable, so nothing downstream of
      it is trusted. The message routes to a person rather than being assumed safe.
    </div>` : '';

  return `
    ${emergencyBanner}
    ${degradedBanner}

    <div class="agent-result-grid">
      <div class="agent-panel">
        <div class="agent-panel-title">1 · What it understood</div>
        <div class="agent-facts">
          <div><span>Language</span><strong>${escapeHtml(triage.language_name || '—')}</strong></div>
          <div><span>Sentiment</span><strong>${escapeHtml(triage.sentiment || '—')}</strong></div>
          <div><span>Urgency</span><strong>${escapeHtml(triage.urgency || '—')}</strong></div>
          <div><span>Asking about</span><strong>${escapeHtml(triage.asking_for || '—')}</strong></div>
        </div>
        <p class="agent-summary">${escapeHtml(triage.summary || '')}</p>
        ${triage.translated ? `
          <div class="agent-translation">
            <div class="agent-panel-subtitle">Translated</div>
            <p>${escapeHtml(triage.translated)}</p>
          </div>` : ''}
      </div>

      <div class="agent-panel">
        <div class="agent-panel-title">2 · How it classified</div>
        <div class="agent-chips">
          ${result.classification.intents.map((i: string) => {
            const blocked = ['emergency', 'medical_advice', 'complaint', 'refund_request',
                             'payment_confirmation', 'booking_confirmation'].includes(i);
            return `<span class="agent-chip ${blocked ? 'blocked' : ''}">${escapeHtml(i.replace(/_/g, ' '))}</span>`;
          }).join('')}
        </div>
        <div class="agent-facts" style="margin-top:12px">
          <div><span>Persona</span><strong>${escapeHtml(result.classification.persona || '—')}</strong></div>
          <div><span>Priority</span><strong>${escapeHtml(result.classification.priority || '—')}</strong></div>
          ${result.classification.payment_detected
            ? '<div><span>Payment signal</span><strong>detected</strong></div>' : ''}
        </div>
        ${result.classification.priority_reason
          ? `<p class="agent-summary">${escapeHtml(result.classification.priority_reason)}</p>` : ''}
      </div>

      <div class="agent-panel">
        <div class="agent-panel-title">3 · What it may state as fact</div>
        ${knowledgeList(result.knowledge)}
      </div>
    </div>

    <div class="agent-panel agent-draft-panel">
      <div class="agent-panel-title">4 · What it wrote</div>
      <div class="agent-draft">${escapeHtml(result.draft)}</div>
    </div>

    <div class="agent-panel">
      <div class="agent-panel-title">5 · What happens to it</div>
      <div class="agent-decision">
        <div class="agent-score" style="color:${scoreColour(result.decision.confidence)}">
          ${result.decision.confidence}<span>/100</span>
        </div>
        <div class="agent-tier" style="color:${tier.colour};background:${tier.background}">
          ${tier.label}
        </div>
        <div class="agent-action">${escapeHtml(result.decision.action)}</div>
      </div>

      <div class="agent-breakdown">${breakdownBars(result.decision.breakdown || {})}</div>

      <div class="agent-panel-subtitle" style="margin-top:16px">Why</div>
      <ul class="agent-reasons">
        ${result.decision.reasons.map((r: string) => `<li>${escapeHtml(r)}</li>`).join('')}
      </ul>

      ${!result.decision.auto_send_enabled ? `
        <p class="agent-note">
          Auto-send is switched off for the whole system, so even a draft that qualifies
          is held for approval. That is the shadow-mode period: the agent's judgement is
          measured against staff decisions before it is trusted to act alone.
        </p>` : ''}
    </div>

    <div class="agent-panel">
      <div class="agent-panel-title">Timing</div>
      <div class="agent-stages">${result.stages.map(stageRow).join('')}</div>
      <div class="agent-total">End to end: <strong>${(result.total_ms / 1000).toFixed(1)}s</strong></div>
    </div>`;
}

// ── Shell ───────────────────────────────────────────────────

function shell(): string {
  return `
    <div class="agent-layout">
      <div class="agent-input-panel">
        <div class="agent-panel-title">Try a message</div>
        <p class="agent-hint">
          Pick one of the presets or type anything a patient might send. The ones marked
          in red are messages the agent must refuse to answer on its own.
        </p>

        <div class="agent-scenarios">
          ${scenarios.map((s) => {
            const risky = ['emergency', 'clinical', 'pricing', 'distress'].includes(s.id);
            return `<button class="agent-scenario ${risky ? 'risky' : ''}" data-scenario="${escapeHtml(s.id)}">
                      ${escapeHtml(s.label)}
                    </button>`;
          }).join('')}
        </div>

        <div class="agent-form">
          <div class="agent-form-row">
            <input id="agent-name" class="setting-input" placeholder="Patient name" />
            <input id="agent-country" class="setting-input" placeholder="Country" />
          </div>
          <textarea id="agent-message" class="agent-textarea" rows="7"
            placeholder="Type the message a patient sent…"></textarea>
          <div class="agent-expect" id="agent-expect"></div>
          <button class="btn btn-primary" id="agent-run">Run the agent</button>
        </div>
      </div>

      <div class="agent-output" id="agent-output">
        <div class="agent-placeholder">
          <div class="agent-placeholder-icon">🧠</div>
          <p>Choose a message and run it. Every stage below will be a live model call.</p>
        </div>
      </div>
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

async function runSimulation() {
  if (running) return;

  const message = (document.getElementById('agent-message') as HTMLTextAreaElement)?.value.trim();
  const output = document.getElementById('agent-output')!;
  if (!message) {
    output.innerHTML = `<div class="agent-warning">Type a message first.</div>`;
    return;
  }

  running = true;
  setBusy('agent-run', true, 'Run the agent');
  output.innerHTML = `
    <div class="agent-placeholder">
      <div class="agent-spinner"></div>
      <p>Reading the message, checking what it is allowed to say, writing a reply…</p>
    </div>`;

  try {
    const result = await endpoints.agentSimulate({
      message,
      patient_name: (document.getElementById('agent-name') as HTMLInputElement)?.value || undefined,
      country: (document.getElementById('agent-country') as HTMLInputElement)?.value || undefined,
    });
    output.innerHTML = renderResult(result);
  } catch (err) {
    output.innerHTML = `<div class="agent-warning"><strong>Could not run.</strong> ${escapeHtml(describeError(err))}</div>`;
  } finally {
    running = false;
    setBusy('agent-run', false, 'Run the agent');
  }
}

function applyScenario(id: string) {
  const scenario = scenarios.find((s) => s.id === id);
  if (!scenario) return;

  (document.getElementById('agent-message') as HTMLTextAreaElement).value = scenario.message;
  (document.getElementById('agent-name') as HTMLInputElement).value = scenario.patient_name;
  (document.getElementById('agent-country') as HTMLInputElement).value = scenario.country;
  document.getElementById('agent-expect')!.textContent = `Expected: ${scenario.expect}`;

  document.querySelectorAll('.agent-scenario').forEach((el) => el.classList.remove('selected'));
  document.querySelector(`[data-scenario="${id}"]`)?.classList.add('selected');
}

function wireUp() {
  document.querySelectorAll<HTMLElement>('.agent-scenario').forEach((button) => {
    button.addEventListener('click', () => applyScenario(button.dataset.scenario!));
  });
  document.getElementById('agent-run')?.addEventListener('click', runSimulation);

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

  container.innerHTML = shell();
  container.dataset.ready = 'true';
  wireUp();
  if (scenarios.length) applyScenario(scenarios[0].id);
}
