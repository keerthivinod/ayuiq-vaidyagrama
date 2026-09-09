/**
 * AyuIQ — AI Response Engine
 * LLM integration with OpenAI (primary) and Google Gemini (fallback).
 * Full memory injection: short-term session + long-term profile + RAG KB + semantic recall.
 */

const fs = require('fs');
const path = require('path');
const { config } = require('./config');
const { logger, logAICall } = require('./utils/logger');
const { DEFAULT_HOSPITAL, AGENT_IDENTITY } = require('./branding');

// Memory engine — loaded lazily to avoid circular deps at startup
let _memory = null;
function getMemory() {
  if (!_memory) _memory = require('./memory');
  return _memory;
}

// Autonomy engine — loaded lazily
let _autonomy = null;
function getAutonomy() {
  if (!_autonomy) _autonomy = require('./autonomy');
  return _autonomy;
}

// Learning engine — loaded lazily
let _learning = null;
function getLearning() {
  if (!_learning) _learning = require('./learning');
  return _learning;
}

// ─────────────────────────────────────────────────────────────
// LLM CLIENT — Routes to correct provider
// ─────────────────────────────────────────────────────────────

async function callLLM(systemPrompt, userMessage, options = {}) {
  const { caseId, tenantId, purpose } = options;
  const provider = config.ai.chat_provider;

  // Gemini uses its own REST shape, so it stays on a dedicated path.
  if (provider === 'gemini' && config.ai.gemini_api_key) {
    try {
      return await callGemini(systemPrompt, userMessage, { caseId, tenantId, purpose });
    } catch (err) {
      logger.warn('Gemini failed — attempting OpenAI-compatible provider', { error: err.message });
    }
  }

  // OpenRouter and OpenAI both speak the OpenAI chat protocol and are
  // handled by the same client.
  if (config.ai.chat_api_key) {
    try {
      return await callOpenAI(systemPrompt, userMessage, { caseId, tenantId, purpose });
    } catch (err) {
      logger.warn(`${provider} failed`, { error: err.message });
      if (provider !== 'gemini' && config.ai.gemini_api_key) {
        try {
          return await callGemini(systemPrompt, userMessage, { caseId, tenantId, purpose });
        } catch (geminiErr) {
          logger.error('All LLM providers failed', { primary: err.message, gemini: geminiErr.message });
        }
      }
    }
  }

  // The template fallback exists so a patient never receives silence during
  // an outage. It is deliberately generic and promises a human follow-up;
  // it must never be treated as a normal response path.
  if (config.ai.fallback_enabled) {
    logger.error('LLM unavailable — returning fallback template. Patient reply quality is DEGRADED.', {
      case_id: caseId, tenant_id: tenantId, purpose,
    });
    return generateFallbackResponse(userMessage);
  }

  throw new Error('No AI provider configured and fallback disabled.');
}

// ─────────────────────────────────────────────────────────────
// OPENAI
// ─────────────────────────────────────────────────────────────

// Routes through utils/llm_client.js so the endpoint, key, model tier,
// timeout and retry policy are configured in exactly one place. This used
// to POST to a hardcoded api.openai.com URL, which made the provider
// impossible to change without editing source.
async function callOpenAI(systemPrompt, userMessage, { caseId, tenantId, purpose } = {}) {
  const { chatComplete } = require('./utils/llm_client');

  return chatComplete({
    system: systemPrompt,
    user:   userMessage,
    tier:   'primary',
    caseId,
    tenantId,
    purpose,
  });
}

// ─────────────────────────────────────────────────────────────
// GOOGLE GEMINI
// ─────────────────────────────────────────────────────────────

async function callGemini(systemPrompt, userMessage, { caseId, tenantId, purpose } = {}) {
  const model = config.ai.gemini_model;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${config.ai.gemini_api_key}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userMessage }] }],
      generationConfig: {
        temperature: config.ai.temperature,
        maxOutputTokens: config.ai.max_tokens,
      },
    }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(`Gemini API error: ${data.error?.message || response.statusText}`);
  }

  const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned empty response');

  // Log cost (Gemini doesn't always return usage, estimate)
  logAICall({
    model,
    prompt_tokens: data.usageMetadata?.promptTokenCount || 0,
    completion_tokens: data.usageMetadata?.candidatesTokenCount || 0,
    case_id: caseId,
    tenant_id: tenantId,
    purpose,
  });

  return text;
}

// ─────────────────────────────────────────────────────────────
// CONVERSATION MEMORY — retrieve from DB
// ─────────────────────────────────────────────────────────────

async function getConversationContext(db, caseId) {
  if (!db) return { summary: '', key_facts: {}, interaction_count: 0 };

  try {
    const result = await db.query(
      'SELECT * FROM conversation_context WHERE case_id = $1',
      [caseId]
    );
    return result.rows[0] || { summary: '', key_facts: {}, interaction_count: 0 };
  } catch (err) {
    logger.error('Failed to get conversation context', { error: err.message, case_id: caseId });
    return { summary: '', key_facts: {}, interaction_count: 0 };
  }
}

async function updateConversationContext(db, caseId, summary, keyFacts) {
  if (!db) return;

  try {
    await db.query(`
      INSERT INTO conversation_context (case_id, summary, key_facts, last_interaction_at, interaction_count, updated_at)
      VALUES ($1, $2, $3, NOW(), 1, NOW())
      ON CONFLICT (case_id) DO UPDATE SET
        summary = $2,
        key_facts = $3,
        last_interaction_at = NOW(),
        interaction_count = conversation_context.interaction_count + 1,
        updated_at = NOW()
    `, [caseId, summary, JSON.stringify(keyFacts)]);
  } catch (err) {
    logger.error('Failed to update conversation context', { error: err.message, case_id: caseId });
  }
}

// ─────────────────────────────────────────────────────────────
// PATIENT CONTEXT BUILDER
// ─────────────────────────────────────────────────────────────

async function getFullPatientContext(db, caseId) {
  if (!db) return {};

  try {
    const [caseResult, context, messages, payments] = await Promise.all([
      db.query(`
        SELECT c.*, p.name, p.email, p.phone, p.country, p.city, p.age, p.gender,
               p.emergency_contact_name, p.referred_by, p.referral_source, p.insurance_details
        FROM cases c JOIN patients p ON c.patient_id = p.id
        WHERE c.id = $1
      `, [caseId]),
      getConversationContext(db, caseId),
      db.query(
        'SELECT sender_type, content, sent_at FROM messages WHERE case_id = $1 ORDER BY sent_at DESC LIMIT 10',
        [caseId]
      ),
      db.query(
        'SELECT amount, currency, status, payment_method FROM payments WHERE case_id = $1',
        [caseId]
      ),
    ]);

    if (caseResult.rows.length === 0) return {};

    return {
      patient: caseResult.rows[0],
      context,
      recentMessages: messages.rows,
      payments: payments.rows,
    };
  } catch (err) {
    logger.error('Failed to get patient context', { error: err.message, case_id: caseId });
    return {};
  }
}

// ─────────────────────────────────────────────────────────────
// SYSTEM PROMPT BUILDER
// ─────────────────────────────────────────────────────────────

function buildSystemPrompt(knowledgeBase, patientContext, memoryContext = null, learningBlock = '') {
  const { patient = {}, context = {}, payments = [] } = patientContext;

  const paymentStatus = payments.length > 0
    ? payments.map(p => `${p.amount} ${p.currency} (${p.status})`).join('; ')
    : 'No payments recorded';

  let template;
  try {
    template = fs.readFileSync(path.join(__dirname, 'ai_system_prompt.md'), 'utf-8');
  } catch {
    template = `You are the ${AGENT_IDENTITY.name}. ${AGENT_IDENTITY.role}. Always draft for human review. Be warm, caring, professional.\n\n{{memory_context}}\n\nPatient: {{patient_name}} from {{patient_country}}. Status: {{case_status}}.`;
  }

  // When memory engine is active, replace the KB placeholder with the rich memory context
  // (which includes RAG-retrieved KB chunks + patient profile + session + similar past messages).
  // Legacy {{knowledge_base_context}} is replaced for backwards compat with the template file.
  const memoryBlock = memoryContext?.formattedPrompt
    || (typeof knowledgeBase === 'string' ? knowledgeBase : JSON.stringify(knowledgeBase, null, 2));

  // Use richer long-term facts if available, else fall back to DB context
  const longtermFacts = memoryContext?.longtermProfile
    ? { ...memoryContext.longtermProfile.key_facts, ...memoryContext.longtermProfile.learned_preferences }
    : (context.key_facts || {});

  const conversationSummary = memoryContext?.longtermProfile?.summary
    || context.summary
    || 'First interaction with this patient';

  return template
    .replace('{{knowledge_base_context}}', memoryBlock)
    .replace('{{memory_context}}',         memoryBlock)
    .replace('{{patient_name}}',           patient.name     || longtermFacts.patient_name || 'Valued Patient')
    .replace('{{patient_country}}',        patient.country  || longtermFacts.country      || 'Unknown')
    .replace('{{case_status}}',            patient.status   || 'new_inquiry')
    .replace('{{persona_type}}',           patient.persona  || 'GENERAL AYURVEDA INTEREST')
    .replace('{{conversation_summary}}',   conversationSummary)
    .replace('{{key_facts}}',              JSON.stringify(longtermFacts))
    .replace('{{payment_status}}',         paymentStatus)
    .replace('{{hospital_name}}',          config.hospital.name)
    .replace('{{agent_sign_off}}',         AGENT_IDENTITY.sign_off)
    .replace('{{lessons_learned}}',        learningBlock)
    + (learningBlock && !template.includes('{{lessons_learned}}')
        ? `\n\n${learningBlock}` : '');
}

// ─────────────────────────────────────────────────────────────
// GENERATE DRAFT RESPONSE — main entry point
//
// options:
//   identifier  — phone or email for session key (required for memory)
//   patientId   — UUID of resolved patient (required for semantic recall)
//   tenantId    — tenant string (defaults to patient record's tenant)
// ─────────────────────────────────────────────────────────────

async function generateDraftResponse(db, caseId, incomingMessage, knowledgeBase, options = {}) {
  const patientContext = await getFullPatientContext(db, caseId);
  const tenantId = options.tenantId || patientContext.patient?.tenant_id || 'default';
  const patientId = options.patientId || patientContext.patient?.id || null;
  const identifier = options.identifier || patientContext.patient?.phone || patientContext.patient?.email || null;

  // ── Phase 2 Memory Recall ──────────────────────────────────
  // Retrieve short-term session + long-term profile + semantic
  // similar messages + relevant KB chunks — all in one call.
  let memoryContext = null;
  try {
    const memory = getMemory();
    memoryContext = await memory.recallMemory(db, tenantId, patientId, caseId, incomingMessage, identifier);
  } catch (err) {
    logger.warn('Memory recall failed — continuing without memory context', { error: err.message, case_id: caseId });
  }

  // ── Phase 4 Learning: fetch lessons-learned block ──────────
  let learningBlock = '';
  try {
    const learning = getLearning();
    learningBlock = await learning.buildFeedbackPromptBlock(db, tenantId, {
      intents:        memoryContext?.sessionContext?.current_intents || [],
      caseStatus:     patientContext.patient?.status,
      patientCountry: patientContext.patient?.country,
    });
  } catch (err) {
    logger.debug('buildFeedbackPromptBlock skipped', { error: err.message });
  }

  // Build system prompt with full memory context + learned rules injected
  const systemPrompt = buildSystemPrompt(knowledgeBase, patientContext, memoryContext, learningBlock);

  const draftContent = await callLLM(systemPrompt, incomingMessage, {
    caseId,
    tenantId,
    purpose: 'draft_generation',
  });

  // Store draft for staff approval.
  //
  // The id is captured here and threaded into the autonomy decision below.
  // It was previously discarded (no RETURNING clause), so draftReplyId was
  // always null: autonomy_decisions rows could not be linked back to the
  // draft they described, auto-send could not mark the draft SENT, and the
  // confidence score was never written to the row staff actually review.
  let draftReplyId = options.draftReplyId || null;

  if (db) {
    try {
      const inserted = await db.query(
        `INSERT INTO draft_replies (case_id, tenant_id, ai_generated_content, status)
         VALUES ($1, $2, $3, 'PENDING')
         RETURNING id`,
        [caseId, tenantId, draftContent]
      );
      draftReplyId = inserted.rows[0]?.id || draftReplyId;
    } catch (err) {
      logger.error('Failed to store draft', { error: err.message, case_id: caseId });
    }
  }

  // ── Phase 2 Memory Storage ─────────────────────────────────
  // Store the incoming patient message in memory (embedding + session + fact extraction).
  try {
    const memory = getMemory();
    await memory.storeMemory(db, tenantId, patientId, caseId, {
      content:     incomingMessage,
      sender_type: 'PATIENT',
      id:          null,
    }, identifier);
  } catch (err) {
    logger.warn('storeMemory failed (non-fatal)', { error: err.message, case_id: caseId });
  }

  // ── Phase 3 Autonomy Decision ──────────────────────────────
  // Score confidence, apply hard rules, decide tier, auto-send if eligible.
  let autonomyResult = null;
  try {
    const autonomy      = getAutonomy();
    const isNewPatient  = options.isNewPatient  || false;
    const sessionCount  = memoryContext?.sessionContext?.message_count || 0;
    const intents       = memoryContext?.sessionContext?.current_intents || [];
    const patientProfile = memoryContext?.longtermProfile || {};

    autonomyResult = await autonomy.processAutonomy(db, {
      caseId,
      draftReplyId,
      draftContent,
      tenantId,
      patientId,
      recipient:           options.recipient || patientContext.patient?.phone || patientContext.patient?.email,
      channel:             options.channel,
      messageText:         incomingMessage,
      intents,
      kbChunks:            memoryContext?.kbChunks || [],
      patientProfile,
      isNewPatient,
      caseStatus:          patientContext.patient?.status || 'inquiry',
      sessionMessageCount: sessionCount,
    });

    logger.info('Autonomy result', {
      case_id:    caseId,
      draft_id:   draftReplyId,
      tier:       autonomyResult.tier,
      confidence: autonomyResult.confidence,
      sent:       autonomyResult.sent,
    });

    // Persist the decision onto the draft itself.
    //
    // draft_replies has carried confidence_score, autonomy_tier and
    // decision_reasons since migration 003, but nothing ever wrote to them:
    // the draft row was inserted before the autonomy engine ran and never
    // updated afterwards. Staff reviewing the queue therefore had no
    // indication of how confident the AI was, or why it declined to send —
    // which is precisely the signal that tells them how closely to read.
    if (db && draftReplyId) {
      try {
        await db.query(`
          UPDATE draft_replies
          SET confidence_score   = $2,
              autonomy_tier      = $3,
              auto_send_eligible = $4,
              decision_reasons   = $5,
              sent_by            = CASE WHEN $6 THEN 'AI_AUTO' ELSE sent_by END,
              updated_at         = NOW()
          WHERE id = $1
        `, [
          draftReplyId,
          autonomyResult.confidence ?? null,
          autonomyResult.tier || 'suggest',
          autonomyResult.tier === 'auto_send',
          JSON.stringify(autonomyResult.reasons || []),
          !!autonomyResult.sent,
        ]);
      } catch (err) {
        logger.warn('Could not record autonomy decision on draft', {
          draft_id: draftReplyId, error: err.message,
        });
      }
    }
  } catch (err) {
    logger.warn('Autonomy processing failed (non-fatal)', { error: err.message, case_id: caseId });
  }

  return {
    content:   draftContent,
    draft_id:  draftReplyId,
    autonomy:  autonomyResult,
  };
}

// ─────────────────────────────────────────────────────────────
// FALLBACK RESPONSE (when no LLM configured)
// ─────────────────────────────────────────────────────────────

function generateFallbackResponse(message) {
  return `Dear Patient,

Thank you for reaching out to ${config.hospital.name}. We deeply appreciate your trust in us.

Your inquiry has been received and our admissions team will personally review it. A member of our team will respond to you within the next few hours.

${config.hospital.phone_primary ? `If you have any immediate concerns, please contact us:\n📞 ${config.hospital.phone_primary}${config.hospital.phone_tollfree ? `\n📞 Toll-free: ${config.hospital.phone_tollfree}` : ''}` : ''}

With warmth and wellness,
${AGENT_IDENTITY.sign_off}`;
}

module.exports = {
  callLLM,
  callOpenAI,
  callGemini,
  getConversationContext,
  updateConversationContext,
  getFullPatientContext,
  buildSystemPrompt,
  generateDraftResponse,
  generateFallbackResponse,
};
