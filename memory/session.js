/**
 * AyuIQ — Short-Term Session Memory
 *
 * Stores the last 24 hours of conversation context per patient.
 * Uses Redis when available (fast), falls back to PostgreSQL (always works).
 *
 * Session key: "{tenant_id}:{patient_identifier}"
 * where identifier = phone number OR email address (whichever is known)
 *
 * What gets stored per session:
 *   - Last 20 messages (for conversation continuity)
 *   - Entities extracted THIS session (arrival date, health condition, etc.)
 *   - Intents detected THIS session
 *   - Active case_id (so we don't look it up each time)
 *   - Message count (to know conversation depth)
 */

const { config } = require('../config');
const { logger } = require('../utils/logger');

const SESSION_TTL = config.redis.ttl_seconds; // default 86400 = 24 hours
const MAX_MESSAGES = 20;

// ─────────────────────────────────────────────────────────────
// REDIS CLIENT (lazy initialise — only if configured)
// ─────────────────────────────────────────────────────────────

let redisClient = null;
let redisConnected = false;

async function getRedis() {
  if (!config.redis.enabled || !config.redis.url) return null;
  if (redisClient && redisConnected) return redisClient;

  try {
    const { default: Redis } = await import('ioredis');
    redisClient = new Redis(config.redis.url, {
      maxRetriesPerRequest: 2,
      connectTimeout: 3000,
      lazyConnect: true,
    });

    redisClient.on('connect',      () => { redisConnected = true;  logger.info('Redis connected'); });
    redisClient.on('error',        (e) => { redisConnected = false; logger.warn('Redis error', { error: e.message }); });
    redisClient.on('close',        () => { redisConnected = false; });
    redisClient.on('reconnecting', () => { logger.debug('Redis reconnecting...'); });

    await redisClient.connect();
    return redisConnected ? redisClient : null;
  } catch (err) {
    logger.warn('Redis init failed — using PostgreSQL session fallback', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// SESSION KEY
// ─────────────────────────────────────────────────────────────

function makeSessionKey(tenantId, identifier) {
  return `ayuiq:session:${tenantId}:${identifier}`;
}

// ─────────────────────────────────────────────────────────────
// GET SESSION
// Returns the current session or an empty session object.
// ─────────────────────────────────────────────────────────────

async function getSession(db, tenantId, identifier) {
  const key = makeSessionKey(tenantId, identifier);
  const redis = await getRedis();

  // Try Redis first
  if (redis) {
    try {
      const raw = await redis.get(key);
      if (raw) {
        const session = JSON.parse(raw);
        logger.debug('Session loaded from Redis', { key, message_count: session.message_count });
        return session;
      }
    } catch (err) {
      logger.warn('Redis get failed, falling back to DB', { error: err.message });
    }
  }

  // Fall back to PostgreSQL
  if (db) {
    try {
      const r = await db.query(
        'SELECT * FROM session_cache WHERE session_key = $1 AND expires_at > NOW()',
        [key]
      );
      if (r.rows.length > 0) {
        const row = r.rows[0];
        return {
          case_id:          row.case_id,
          patient_id:       row.patient_id,
          recent_messages:  row.recent_messages || [],
          current_entities: row.current_entities || {},
          current_intents:  row.current_intents || [],
          message_count:    row.message_count || 0,
          last_active_at:   row.last_active_at,
        };
      }
    } catch (err) {
      logger.warn('DB session get failed', { error: err.message });
    }
  }

  return emptySession();
}

// ─────────────────────────────────────────────────────────────
// SET SESSION
// Saves updated session back to Redis and/or PostgreSQL.
// ─────────────────────────────────────────────────────────────

async function setSession(db, tenantId, identifier, session) {
  const key = makeSessionKey(tenantId, identifier);
  const updated = {
    ...session,
    last_active_at: new Date().toISOString(),
    // Keep only the last MAX_MESSAGES entries
    recent_messages: (session.recent_messages || []).slice(-MAX_MESSAGES),
  };

  const redis = await getRedis();

  // Write to Redis
  if (redis) {
    try {
      await redis.set(key, JSON.stringify(updated), 'EX', SESSION_TTL);
    } catch (err) {
      logger.warn('Redis set failed', { error: err.message });
    }
  }

  // Write to PostgreSQL (always, for durability)
  if (db && session.case_id) {
    try {
      await db.query(`
        INSERT INTO session_cache
          (session_key, case_id, patient_id, tenant_id, recent_messages, current_entities, current_intents, message_count, last_active_at, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW() + INTERVAL '${SESSION_TTL} seconds')
        ON CONFLICT (session_key) DO UPDATE SET
          recent_messages  = $5,
          current_entities = $6,
          current_intents  = $7,
          message_count    = $8,
          last_active_at   = NOW(),
          expires_at       = NOW() + INTERVAL '${SESSION_TTL} seconds'
      `, [
        key,
        updated.case_id,
        updated.patient_id,
        tenantId,
        JSON.stringify(updated.recent_messages),
        JSON.stringify(updated.current_entities),
        updated.current_intents,
        updated.message_count,
      ]);
    } catch (err) {
      logger.warn('DB session set failed', { error: err.message });
    }
  }
}

// ─────────────────────────────────────────────────────────────
// ADD MESSAGE TO SESSION
// Appends a new message to the session's recent_messages.
// Called after every patient message AND after every AI/staff reply.
// ─────────────────────────────────────────────────────────────

async function addMessageToSession(db, tenantId, identifier, message) {
  const session = await getSession(db, tenantId, identifier);

  const entry = {
    role:        message.sender_type === 'PATIENT' ? 'patient' : 'agent',
    content:     message.content,
    channel:     message.channel || 'unknown',
    timestamp:   new Date().toISOString(),
    message_id:  message.id || null,
  };

  session.recent_messages = [...(session.recent_messages || []), entry].slice(-MAX_MESSAGES);
  session.message_count   = (session.message_count || 0) + 1;

  // Merge in any new entities
  if (message.entities) {
    session.current_entities = { ...session.current_entities, ...message.entities };
  }

  // Merge in intents (deduplicated)
  if (message.intents) {
    const existing = new Set(session.current_intents || []);
    message.intents.forEach(i => existing.add(i));
    session.current_intents = [...existing];
  }

  await setSession(db, tenantId, identifier, session);
  return session;
}

// ─────────────────────────────────────────────────────────────
// FLUSH SESSION TO LONG-TERM MEMORY
// Called when session expires (24h silence) or patient signs off.
// Summarises session and writes to conversation_context.
// ─────────────────────────────────────────────────────────────

async function flushSession(db, tenantId, identifier) {
  const key = makeSessionKey(tenantId, identifier);
  const session = await getSession(db, tenantId, identifier);

  if (!session.case_id || session.message_count === 0) return;

  logger.info('Flushing session to long-term memory', {
    case_id: session.case_id,
    messages: session.message_count,
  });

  // Build a simple summary (LLM-based summarisation happens in longterm.js)
  const summary = buildSessionSummary(session);

  if (db) {
    try {
      await db.query(`
        INSERT INTO conversation_context (case_id, summary, key_facts, last_interaction_at, interaction_count, updated_at)
        VALUES ($1, $2, $3::jsonb, NOW(), $4, NOW())
        ON CONFLICT (case_id) DO UPDATE SET
          summary              = CASE
                                   WHEN conversation_context.summary IS NULL OR conversation_context.summary = ''
                                   THEN $2
                                   ELSE conversation_context.summary || E'\n---\n' || $2
                                 END,
          key_facts            = conversation_context.key_facts || $3::jsonb,
          last_interaction_at  = NOW(),
          interaction_count    = conversation_context.interaction_count + $4,
          updated_at           = NOW()
      `, [session.case_id, summary, JSON.stringify(session.current_entities || {}), session.message_count]);
    } catch (err) {
      logger.error('Session flush to DB failed', { error: err.message });
    }
  }

  // Clear from Redis
  const redis = await getRedis();
  if (redis) {
    try { await redis.del(key); } catch {}
  }

  // Clear from session_cache table
  if (db) {
    try {
      await db.query('DELETE FROM session_cache WHERE session_key = $1', [key]);
    } catch {}
  }
}

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

function emptySession() {
  return {
    case_id:          null,
    patient_id:       null,
    recent_messages:  [],
    current_entities: {},
    current_intents:  [],
    message_count:    0,
    last_active_at:   null,
  };
}

function buildSessionSummary(session) {
  const entities = session.current_entities || {};
  const parts = [];

  if (entities.health_condition) parts.push(`Health concern: ${entities.health_condition}`);
  if (entities.arrival_date_raw) parts.push(`Arrival mentioned: ${entities.arrival_date_raw}`);
  if (entities.stay_duration_days) parts.push(`Duration: ${entities.stay_duration_days} days`);
  if (entities.country) parts.push(`From: ${entities.country}`);
  if (entities.patient_name) parts.push(`Patient name: ${entities.patient_name}`);
  if (entities.travel_companions) parts.push(`Travel companion: ${entities.travel_companions}`);

  const intents = (session.current_intents || []).filter(i => i !== 'general_inquiry');
  if (intents.length > 0) parts.push(`Topics discussed: ${intents.join(', ')}`);

  parts.push(`Session messages: ${session.message_count}`);

  return parts.join('. ') || 'Patient inquiry session';
}

module.exports = {
  getSession,
  setSession,
  addMessageToSession,
  flushSession,
  makeSessionKey,
};
