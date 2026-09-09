/**
 * AyuIQ — Memory Engine Orchestrator
 *
 * Single entry point for ALL memory operations. The AI engine
 * calls two functions here and gets everything it needs:
 *
 *   recallMemory(db, tenantId, patientId, message)
 *     → Returns a rich context object with everything we know
 *       about this patient + relevant KB chunks + similar past messages.
 *       Inject this into every LLM prompt.
 *
 *   storeMemory(db, tenantId, patientId, message, response)
 *     → After each exchange: stores the message embedding,
 *       updates the session, and triggers async fact extraction.
 *
 *   initMemory(db, tenantId)
 *     → Called once at server startup: syncs KB embeddings.
 *
 * All sub-modules (session, longterm, vectors, rag, identity)
 * are internal — callers only import from memory/index.js.
 */

const { logger }  = require('../utils/logger');

const session    = require('./session');
const longterm   = require('./longterm');
const vectors    = require('./vectors');
const rag        = require('./rag');
const identity   = require('./identity');

// ─────────────────────────────────────────────────────────────
// INIT MEMORY
// Called once at server startup.
// Syncs the knowledge base embeddings into the DB.
// ─────────────────────────────────────────────────────────────

async function initMemory(db, tenantId = 'default') {
  if (!db) return;

  try {
    logger.info('Initialising AyuIQ memory engine...');
    const result = await rag.syncKnowledgeBase(db, tenantId);
    logger.info('Memory engine ready', {
      kb_synced:  result.synced,
      kb_skipped: result.skipped,
    });
  } catch (err) {
    logger.warn('Memory init error (non-fatal)', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// RECALL MEMORY
// Assembles the full memory context for an incoming message.
// Returns a structured object that ai_engine.js formats into
// the LLM system prompt.
//
// Params:
//   db          — PostgreSQL pool
//   tenantId    — tenant string
//   patientId   — UUID of the resolved patient
//   caseId      — UUID of the current case
//   queryText   — the patient's current message text
//   identifier  — phone or email (for session key)
//
// Returns:
//   {
//     sessionContext    — recent messages from this session
//     longtermProfile   — extracted facts + learned preferences
//     similarMessages   — semantically similar past exchanges
//     kbChunks          — relevant KB snippets
//     formattedPrompt   — pre-built string for LLM injection
//   }
// ─────────────────────────────────────────────────────────────

async function recallMemory(db, tenantId, patientId, caseId, queryText, identifier) {
  const result = {
    sessionContext:   null,
    longtermProfile:  null,
    similarMessages:  [],
    kbChunks:         [],
    formattedPrompt:  '',
  };

  if (!db) return result;

  // Run all recall operations in parallel for speed
  const [
    sessionData,
    longtermProfile,
    similarMessages,
    kbChunks,
  ] = await Promise.allSettled([
    identifier
      ? session.getSession(db, tenantId, identifier)
      : Promise.resolve(null),
    caseId
      ? longterm.getPatientProfile(db, caseId)
      : Promise.resolve(null),
    patientId && queryText
      ? vectors.searchSimilarMessages(db, queryText, patientId, { limit: 4 })
      : Promise.resolve([]),
    queryText
      ? rag.retrieveRelevantChunks(db, queryText, tenantId)
      : Promise.resolve([]),
  ]);

  result.sessionContext  = sessionData.status  === 'fulfilled' ? sessionData.value  : null;
  result.longtermProfile = longtermProfile.status === 'fulfilled' ? longtermProfile.value : null;
  result.similarMessages = similarMessages.status === 'fulfilled' ? similarMessages.value : [];
  result.kbChunks        = kbChunks.status === 'fulfilled' ? kbChunks.value : [];

  // Build the combined prompt string
  result.formattedPrompt = buildMemoryPrompt(result);

  // Log what was recalled (for memory_recall_log table)
  logMemoryRecall(db, caseId, queryText, result).catch(() => {});

  return result;
}

// ─────────────────────────────────────────────────────────────
// STORE MEMORY
// Called after every patient message AND every AI/staff reply.
// Stores embedding + updates session + async fact extraction.
// ─────────────────────────────────────────────────────────────

async function storeMemory(db, tenantId, patientId, caseId, message, identifier) {
  if (!db || !message) return;

  // 1. Update session (synchronous — needed for next recall)
  if (identifier) {
    await session.addMessageToSession(db, tenantId, identifier, {
      ...message,
      case_id:    caseId,
      patient_id: patientId,
    });
  }

  // 2. Store vector embedding (async — non-blocking)
  vectors.storeMessageEmbedding(db, {
    ...message,
    case_id:    caseId,
    patient_id: patientId,
  }, tenantId).catch(err => {
    logger.warn('storeMessageEmbedding async error', { error: err.message });
  });

  // 3. Extract facts from patient messages (async — non-blocking)
  if (message.sender_type === 'PATIENT' && caseId) {
    const sessionData = identifier
      ? await session.getSession(db, tenantId, identifier)
      : null;

    const recentMessages = sessionData?.recent_messages || [message];

    longterm.extractAndMergeFacts(db, caseId, recentMessages, tenantId).catch(err => {
      logger.warn('extractAndMergeFacts async error', { error: err.message });
    });
  }
}

// ─────────────────────────────────────────────────────────────
// FLUSH SESSION TO LONG-TERM
// Called when a patient session expires (24h silence) or on demand.
// Summarises the session and writes to conversation_context.
// ─────────────────────────────────────────────────────────────

async function flushSessionToLongTerm(db, tenantId, identifier) {
  return session.flushSession(db, tenantId, identifier);
}

// ─────────────────────────────────────────────────────────────
// BUILD MEMORY PROMPT
// Assembles all recalled context into a single formatted string
// for injection into the LLM system prompt.
// ─────────────────────────────────────────────────────────────

function buildMemoryPrompt(memoryContext) {
  const parts = [];

  // 1. Long-term patient profile
  const profile = memoryContext.longtermProfile;
  if (profile) {
    const facts = { ...profile.key_facts, ...profile.learned_preferences };
    if (Object.keys(facts).length > 0 || profile.summary) {
      const profileLines = ['[PATIENT MEMORY — what we already know about this patient]'];

      if (facts.patient_name)         profileLines.push(`Name: ${facts.patient_name}`);
      if (facts.age)                  profileLines.push(`Age: ${facts.age}`);
      if (facts.gender)               profileLines.push(`Gender: ${facts.gender}`);
      if (facts.country)              profileLines.push(`Country: ${facts.country}`);
      if (facts.health_condition)     profileLines.push(`Health concern: ${facts.health_condition}`);
      if (facts.health_history)       profileLines.push(`History: ${facts.health_history}`);
      if (facts.allergies)            profileLines.push(`Allergies: ${facts.allergies}`);
      if (facts.arrival_date)         profileLines.push(`Planned arrival: ${facts.arrival_date}`);
      if (facts.stay_duration_days)   profileLines.push(`Stay: ${facts.stay_duration_days} days`);
      if (facts.travel_companions)    profileLines.push(`Companions: ${facts.travel_companions}`);
      if (facts.dietary_restrictions) profileLines.push(`Diet: ${facts.dietary_restrictions}`);
      if (facts.room_preference)      profileLines.push(`Room preference: ${facts.room_preference}`);
      if (facts.language_preference)  profileLines.push(`Language: ${facts.language_preference}`);
      if (facts.return_patient)       profileLines.push(`Return patient: yes`);

      if (profile.interaction_count > 0) {
        profileLines.push(`Prior interactions: ${profile.interaction_count}`);
      }

      if (profile.summary) {
        const trimmed = profile.summary.length > 500
          ? '...' + profile.summary.slice(-500)
          : profile.summary;
        profileLines.push('');
        profileLines.push('Previous conversation history:');
        profileLines.push(trimmed);
      }

      parts.push(profileLines.join('\n'));
    }
  }

  // 2. Session context (recent messages from this session)
  const sess = memoryContext.sessionContext;
  if (sess?.recent_messages?.length > 0) {
    const recent = sess.recent_messages.slice(-6); // Last 6 turns
    const sessionLines = ['[CURRENT SESSION — recent messages]'];
    for (const m of recent) {
      const role = m.role === 'patient' ? 'Patient' : 'Agent';
      sessionLines.push(`${role}: ${m.content}`);
    }
    parts.push(sessionLines.join('\n'));
  }

  // 3. Semantically similar past exchanges
  const similar = memoryContext.similarMessages;
  if (similar.length > 0) {
    const similarLines = ['[RELEVANT PAST EXCHANGES — similar questions this patient has asked before]'];
    for (const m of similar) {
      const role = m.sender_type === 'PATIENT' ? 'Patient previously said' : 'Agent previously answered';
      similarLines.push(`${role}: "${m.content}"`);
    }
    parts.push(similarLines.join('\n'));
  }

  // 4. Relevant KB chunks
  const kbText = rag.formatChunksForPrompt(memoryContext.kbChunks);
  if (kbText) parts.push(kbText);

  return parts.join('\n\n');
}

// ─────────────────────────────────────────────────────────────
// LOG MEMORY RECALL
// Audit trail: what was recalled and injected for this message.
// ─────────────────────────────────────────────────────────────

async function logMemoryRecall(db, caseId, queryText, memoryContext) {
  if (!db || !caseId) return;
  try {
    await db.query(`
      INSERT INTO memory_recall_log
        (case_id, query_text, recalled_messages, recalled_kb_chunks, session_context, longterm_context)
      VALUES ($1, $2, $3::jsonb, $4::jsonb, $5::jsonb, $6::jsonb)
    `, [
      caseId,
      queryText,
      JSON.stringify(memoryContext.similarMessages || []),
      JSON.stringify((memoryContext.kbChunks || []).map(c => ({ key: c.key, category: c.category }))),
      JSON.stringify({
        message_count: memoryContext.sessionContext?.message_count || 0,
        has_entities:  Object.keys(memoryContext.sessionContext?.current_entities || {}).length > 0,
      }),
      JSON.stringify({
        has_profile:         !!memoryContext.longtermProfile,
        known_facts:         Object.keys({
          ...(memoryContext.longtermProfile?.key_facts || {}),
          ...(memoryContext.longtermProfile?.learned_preferences || {}),
        }),
        interaction_count:  memoryContext.longtermProfile?.interaction_count || 0,
      }),
    ]);
  } catch (err) {
    // Non-critical — don't propagate
    logger.debug('logMemoryRecall error', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// RE-EXPORT SUB-MODULE PUBLIC APIs
// (for when callers need direct access to specific functions)
// ─────────────────────────────────────────────────────────────

module.exports = {
  // Core lifecycle
  initMemory,
  recallMemory,
  storeMemory,
  flushSessionToLongTerm,

  // Identity
  resolvePatientIdentity: identity.resolvePatientIdentity,
  linkIdentifier:         identity.linkIdentifier,
  getPatientByIdentifier: identity.getPatientByIdentifier,

  // Direct session access (for routes that need it)
  getSession:             session.getSession,
  addMessageToSession:    session.addMessageToSession,

  // Direct profile access
  getPatientProfile:      longterm.getPatientProfile,
  getPatientContextString: longterm.getPatientContextString,
};
