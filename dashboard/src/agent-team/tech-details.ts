/**
 * "Show the technical details": the full trace of one run, stage by stage,
 * exactly as the pipeline reported it. The picture above it is for anyone;
 * this is for the person who wants to check the picture.
 */

import { type Triage, type Classification, type Article, type Decision, type RunInput } from './story';
import { esc } from './util';

export interface SimulationResult {
  total_ms: number;
  input: RunInput;
  triage: Triage;
  classification: Classification;
  knowledge: Article[];
  draft: string;
  decision: Decision;
  stages: { stage: 'understand' | 'classify' | 'ground' | 'compose' | 'decide'; role: string; ms: number }[];
}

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

function stageRow(stage: SimulationResult['stages'][number]): string {
  // A stage that took no time ran no model — worth showing, because it is
  // how the emergency path proves it did not ask a model what to say.
  const cost = stage.ms === 0 ? 'instant' : `${stage.ms} ms`;
  return `
    <div class="agent-stage">
      <div class="agent-stage-name">${esc(stage.stage)}</div>
      <div class="agent-stage-model">${esc(stage.role || '')}</div>
      <div class="agent-stage-ms">${cost}</div>
    </div>`;
}

function knowledgeList(articles: Article[]): string {
  if (!articles.length) {
    return `<p class="agent-empty">No article matched. The agent is instructed to say it
      will check rather than answer from memory.</p>`;
  }
  return articles.map((a) => `
    <div class="agent-kb">
      <div class="agent-kb-q">${esc(a.question)}</div>
      <div class="agent-kb-meta">${esc(a.category)} · relevance ${Math.round((a.relevance || 0) * 100)}%</div>
    </div>`).join('');
}

function breakdownBars(breakdown: Record<string, number>): string {
  const MAX: Record<string, number> = { intent: 30, kb: 20, entity: 20, complexity: 15, draft: 15 };
  const LABEL: Record<string, string> = {
    intent: 'Intent safety', kb: 'Knowledge grounding', entity: 'Patient profile',
    complexity: 'Message clarity', draft: 'Draft quality',
  };
  return Object.entries(breakdown).map(([key, value]) => {
    const max = MAX[key] || 20;
    return `
      <div class="agent-bar-row">
        <div class="agent-bar-label">${LABEL[key] || esc(key)}</div>
        <div class="agent-bar-track"><div class="agent-bar-fill" style="width:${Math.round((value / max) * 100)}%"></div></div>
        <div class="agent-bar-value">${value}/${max}</div>
      </div>`;
  }).join('');
}

const BLOCKED = ['emergency', 'medical_advice', 'complaint', 'refund_request', 'payment_confirmation', 'booking_confirmation'];

export function renderTechDetails(result: SimulationResult): string {
  const tier = TIER_STYLE[result.decision.tier] || TIER_STYLE.escalate;
  const triage = result.triage;
  const translated = triage.language && triage.language !== 'en' ? triage.english : null;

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
          <div><span>Language</span><strong>${esc(triage.language_name || '—')}</strong></div>
          <div><span>Sentiment</span><strong>${esc(triage.sentiment || '—')}</strong></div>
          <div><span>Urgency</span><strong>${esc(triage.urgency || '—')}</strong></div>
          <div><span>Asking about</span><strong>${esc(triage.asking_for || '—')}</strong></div>
        </div>
        <p class="agent-summary">${esc(triage.summary || '')}</p>
        ${translated ? `
          <div class="agent-translation">
            <div class="agent-panel-subtitle">Translated</div>
            <p>${esc(translated)}</p>
          </div>` : ''}
      </div>

      <div class="agent-panel">
        <div class="agent-panel-title">2 · How it classified</div>
        <div class="agent-chips">
          ${result.classification.intents.map((i) =>
            `<span class="agent-chip ${BLOCKED.includes(i) ? 'blocked' : ''}">${esc(i.replace(/_/g, ' '))}</span>`).join('')}
        </div>
        <div class="agent-facts" style="margin-top:12px">
          <div><span>Persona</span><strong>${esc(result.classification.persona || '—')}</strong></div>
          <div><span>Priority</span><strong>${esc(result.classification.priority || '—')}</strong></div>
          ${result.classification.payment_detected ? '<div><span>Payment signal</span><strong>detected</strong></div>' : ''}
        </div>
        ${result.classification.priority_reason ? `<p class="agent-summary">${esc(result.classification.priority_reason)}</p>` : ''}
      </div>

      <div class="agent-panel">
        <div class="agent-panel-title">3 · What it may state as fact</div>
        ${knowledgeList(result.knowledge)}
      </div>
    </div>

    <div class="agent-panel agent-draft-panel">
      <div class="agent-panel-title">4 · What it wrote</div>
      <div class="agent-draft">${esc(result.draft)}</div>
    </div>

    <div class="agent-panel">
      <div class="agent-panel-title">5 · What happens to it</div>
      <div class="agent-decision">
        <div class="agent-score" style="color:${scoreColour(result.decision.confidence)}">
          ${result.decision.confidence}<span>/100</span>
        </div>
        <div class="agent-tier" style="color:${tier.colour};background:${tier.background}">${tier.label}</div>
        <div class="agent-action">${esc(result.decision.action)}</div>
      </div>
      <div class="agent-breakdown">${breakdownBars(result.decision.breakdown || {})}</div>
      <div class="agent-panel-subtitle" style="margin-top:16px">Why</div>
      <ul class="agent-reasons">${result.decision.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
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
