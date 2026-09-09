/**
 * AyuIQ — Vector Memory (pgvector + OpenAI Embeddings)
 *
 * Handles all vector embedding operations:
 *   1. Embed a text string → 1536-dim float array (OpenAI text-embedding-3-small)
 *   2. Store a message embedding in `message_embeddings` table
 *   3. Search for semantically similar past patient messages
 *
 * "What has this patient asked before that relates to what they're asking now?"
 *
 * Falls back gracefully when pgvector is not installed — returns [] for searches.
 *
 * Public API:
 *   embedText(text)                                        → float[]
 *   storeMessageEmbedding(db, message, tenantId)          → void
 *   searchSimilarMessages(db, queryText, patientId, opts) → matches[]
 *   checkVectorSupport(db)                                → boolean
 */

const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────

const EMBEDDING_MODEL = 'text-embedding-3-small';
const EMBEDDING_DIMS  = 1536;

// Runtime cache — check pgvector once per process, not every query
let vectorSupportChecked = false;
let vectorSupported      = false;

// Simple in-process embedding cache to avoid re-embedding identical text
// (bounded at 500 entries to prevent memory growth)
const embeddingCache = new Map();
const CACHE_MAX = 500;

// ─────────────────────────────────────────────────────────────
// EMBED TEXT
// Calls OpenAI Embeddings API. Returns a float array.
// Returns null if OpenAI is not configured.
// ─────────────────────────────────────────────────────────────

async function embedText(text) {
  // Embeddings need their own provider: OpenRouter cannot serve
  // /embeddings. When absent, callers fall back to keyword search.
  const { getEmbeddingClient } = require('../utils/llm_client');
  const client = getEmbeddingClient();
  if (!client) return null;
  if (!text || text.trim().length === 0) return null;

  const cacheKey = text.trim().slice(0, 200); // Use first 200 chars as cache key
  if (embeddingCache.has(cacheKey)) return embeddingCache.get(cacheKey);

  try {
    const response = await client.embeddings.create({
      model: config.ai.embedding_model || EMBEDDING_MODEL,
      input: text.trim().slice(0, 8000), // Limit input to 8k chars (well within token limit)
    });

    const vector = response.data[0].embedding;

    // Update cache (evict oldest if at limit)
    if (embeddingCache.size >= CACHE_MAX) {
      const firstKey = embeddingCache.keys().next().value;
      embeddingCache.delete(firstKey);
    }
    embeddingCache.set(cacheKey, vector);

    return vector;
  } catch (err) {
    logger.warn('embedText failed', { error: err.message });
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// CHECK VECTOR SUPPORT
// Returns true if pgvector extension is available in this DB.
// Result is cached for the process lifetime.
// ─────────────────────────────────────────────────────────────

async function checkVectorSupport(db) {
  if (!db) return false;
  if (vectorSupportChecked) return vectorSupported;

  try {
    const r = await db.query(
      "SELECT 1 FROM pg_extension WHERE extname = 'vector'"
    );
    vectorSupported      = r.rows.length > 0;
    vectorSupportChecked = true;

    if (vectorSupported) {
      logger.info('pgvector extension detected — semantic search enabled');
    } else {
      logger.warn('pgvector not installed — semantic search disabled (keyword fallback active)');
    }
  } catch (err) {
    vectorSupported      = false;
    vectorSupportChecked = true;
    logger.warn('pgvector check failed', { error: err.message });
  }

  return vectorSupported;
}

// ─────────────────────────────────────────────────────────────
// STORE MESSAGE EMBEDDING
// Embeds a patient/agent message and stores it in the DB.
// Non-blocking — failures are logged but don't affect the
// main message processing flow.
// ─────────────────────────────────────────────────────────────

async function storeMessageEmbedding(db, message, tenantId) {
  if (!db || !message?.content) return;

  const hasVector = await checkVectorSupport(db);
  if (!hasVector) return; // No point storing without vector index

  const embedding = await embedText(message.content);
  if (!embedding) return; // OpenAI not configured

  try {
    await db.query(`
      INSERT INTO message_embeddings
        (case_id, patient_id, message_id, content, sender_type, embedding, model_used, tenant_id)
      VALUES ($1, $2, $3, $4, $5, $6::vector, $7, $8)
      ON CONFLICT DO NOTHING
    `, [
      message.case_id    || null,
      message.patient_id || null,
      message.id         || null,
      message.content,
      message.sender_type || 'UNKNOWN',
      JSON.stringify(embedding),  // PostgreSQL vector literal format
      config.ai.embedding_model || EMBEDDING_MODEL,
      tenantId || 'default',
    ]);
  } catch (err) {
    logger.warn('storeMessageEmbedding DB error', { error: err.message });
  }
}

// ─────────────────────────────────────────────────────────────
// SEARCH SIMILAR MESSAGES
// Finds past messages from this patient that are semantically
// similar to the current query. Used to recall relevant
// past context without storing full conversation history.
//
// Returns top-N results sorted by cosine similarity.
// Falls back to empty array when pgvector unavailable.
// ─────────────────────────────────────────────────────────────

async function searchSimilarMessages(db, queryText, patientId, opts = {}) {
  const {
    limit         = 5,
    minSimilarity = 0.70,   // Only return results above this cosine similarity
    senderType    = null,   // Filter by 'PATIENT' or 'AGENT' (null = both)
  } = opts;

  if (!db || !queryText || !patientId) return [];

  const hasVector = await checkVectorSupport(db);
  if (!hasVector) return [];

  const embedding = await embedText(queryText);
  if (!embedding) return [];

  try {
    const conditions = ['me.patient_id = $2'];
    const params     = [JSON.stringify(embedding), patientId];
    let   idx        = 3;

    if (senderType) {
      conditions.push(`me.sender_type = $${idx}`);
      params.push(senderType);
      idx++;
    }

    const whereClause = conditions.join(' AND ');

    const r = await db.query(`
      SELECT
        me.content,
        me.sender_type,
        me.created_at,
        1 - (me.embedding <=> $1::vector) AS similarity
      FROM message_embeddings me
      WHERE ${whereClause}
        AND 1 - (me.embedding <=> $1::vector) >= ${minSimilarity}
      ORDER BY me.embedding <=> $1::vector
      LIMIT ${limit}
    `, params);

    return r.rows.map(row => ({
      content:     row.content,
      sender_type: row.sender_type,
      created_at:  row.created_at,
      similarity:  parseFloat(row.similarity.toFixed(4)),
    }));
  } catch (err) {
    logger.warn('searchSimilarMessages error', { error: err.message });
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// FORMAT SIMILAR MESSAGES FOR PROMPT
// Returns a formatted string block to inject into LLM prompts.
// ─────────────────────────────────────────────────────────────

function formatSimilarMessagesForPrompt(similarMessages) {
  if (!similarMessages || similarMessages.length === 0) return '';

  const lines = ['[RELEVANT PAST EXCHANGES — from this patient\'s history]'];
  for (const m of similarMessages) {
    const role = m.sender_type === 'PATIENT' ? 'Patient previously said' : 'Agent previously replied';
    lines.push(`${role}: "${m.content}" (similarity: ${m.similarity})`);
  }
  return lines.join('\n');
}

module.exports = {
  embedText,
  storeMessageEmbedding,
  searchSimilarMessages,
  checkVectorSupport,
  formatSimilarMessagesForPrompt,
};
