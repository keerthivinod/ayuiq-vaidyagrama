/**
 * AyuIQ — RAG (Retrieval-Augmented Generation) Knowledge Base
 *
 * Instead of injecting the entire knowledge_base.json into every LLM prompt
 * (expensive, wastes tokens), we:
 *   1. Chunk the KB into topic-sized pieces (~300 words each)
 *   2. Embed each chunk and store in `kb_embeddings` table
 *   3. On each patient message, find the top-3 most relevant chunks
 *   4. Inject ONLY those chunks into the LLM prompt
 *
 * This makes the LLM's answers accurate (grounded in real KB data)
 * without burning tokens on irrelevant KB sections.
 *
 * Falls back to top-3 chunks by keyword match when pgvector is unavailable.
 *
 * Public API:
 *   syncKnowledgeBase(db, tenantId, kbPath)        → { synced, skipped }
 *   retrieveRelevantChunks(db, queryText, tenantId) → chunk[]
 *   formatChunksForPrompt(chunks)                  → string
 */

const fs     = require('fs');
const path   = require('path');
const { config }  = require('../config');
const { logger }  = require('../utils/logger');
const { embedText, checkVectorSupport } = require('./vectors');

// ─────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────

const DEFAULT_KB_PATH  = path.join(__dirname, '..', 'knowledge_base.json');
const TOP_K_CHUNKS     = 3;   // How many chunks to inject per query
const MIN_SIMILARITY   = 0.60; // Lower threshold than message search (KB is always relevant domain)

// ─────────────────────────────────────────────────────────────
// SYNC KNOWLEDGE BASE
// Reads knowledge_base.json, chunks it, embeds each chunk,
// and upserts into kb_embeddings. Run once at startup or when KB changes.
// ─────────────────────────────────────────────────────────────

async function syncKnowledgeBase(db, tenantId = 'default', kbPath = DEFAULT_KB_PATH) {
  if (!db) return { synced: 0, skipped: 0 };

  let kb;
  try {
    const raw = fs.readFileSync(kbPath, 'utf8');
    kb = JSON.parse(raw);
  } catch (err) {
    logger.warn('Could not load knowledge_base.json', { path: kbPath, error: err.message });
    return { synced: 0, skipped: 0 };
  }

  const chunks     = buildChunks(kb, tenantId);
  let synced       = 0;
  let skipped      = 0;

  const hasVector  = await checkVectorSupport(db);

  for (const chunk of chunks) {
    try {
      if (hasVector && require('../utils/llm_client').isEmbeddingAvailable()) {
        // Embed and upsert with vector
        const embedding = await embedText(chunk.content);
        await db.query(`
          INSERT INTO kb_embeddings
            (tenant_id, chunk_key, category, content, metadata, embedding, model_used)
          VALUES ($1, $2, $3, $4, $5::jsonb, $6::vector, $7)
          ON CONFLICT (tenant_id, chunk_key) DO UPDATE SET
            content    = $4,
            metadata   = $5::jsonb,
            embedding  = $6::vector,
            updated_at = NOW()
        `, [
          tenantId,
          chunk.key,
          chunk.category,
          chunk.content,
          JSON.stringify(chunk.metadata || {}),
          embedding ? JSON.stringify(embedding) : null,
          config.ai.embedding_model || 'text-embedding-3-small',
        ]);
      } else {
        // Upsert without vector (keyword fallback)
        await db.query(`
          INSERT INTO kb_embeddings
            (tenant_id, chunk_key, category, content, metadata)
          VALUES ($1, $2, $3, $4, $5::jsonb)
          ON CONFLICT (tenant_id, chunk_key) DO UPDATE SET
            content    = $4,
            metadata   = $5::jsonb,
            updated_at = NOW()
        `, [
          tenantId,
          chunk.key,
          chunk.category,
          chunk.content,
          JSON.stringify(chunk.metadata || {}),
        ]);
      }
      synced++;
    } catch (err) {
      logger.warn('KB chunk sync failed', { chunk_key: chunk.key, error: err.message });
      skipped++;
    }
  }

  logger.info('Knowledge base synced', { synced, skipped, tenant_id: tenantId });
  return { synced, skipped };
}

// ─────────────────────────────────────────────────────────────
// RETRIEVE RELEVANT CHUNKS
// Given a patient query, returns the top-K most relevant KB chunks.
// Uses vector similarity when available, keyword matching as fallback.
// ─────────────────────────────────────────────────────────────

async function retrieveRelevantChunks(db, queryText, tenantId = 'default') {
  if (!db || !queryText) return [];

  const hasVector = await checkVectorSupport(db);

  if (hasVector && require('../utils/llm_client').isEmbeddingAvailable()) {
    return retrieveByVector(db, queryText, tenantId);
  } else {
    return retrieveByKeyword(db, queryText, tenantId);
  }
}

async function retrieveByVector(db, queryText, tenantId) {
  const embedding = await embedText(queryText);
  if (!embedding) return retrieveByKeyword(db, queryText, tenantId);

  try {
    const r = await db.query(`
      SELECT
        chunk_key,
        category,
        content,
        metadata,
        1 - (embedding <=> $1::vector) AS similarity
      FROM kb_embeddings
      WHERE tenant_id = $2
        AND embedding IS NOT NULL
        AND 1 - (embedding <=> $1::vector) >= $3
      ORDER BY embedding <=> $1::vector
      LIMIT $4
    `, [JSON.stringify(embedding), tenantId, MIN_SIMILARITY, TOP_K_CHUNKS]);

    return r.rows.map(row => ({
      key:        row.chunk_key,
      category:   row.category,
      content:    row.content,
      metadata:   row.metadata,
      similarity: parseFloat((row.similarity || 0).toFixed(4)),
      method:     'vector',
    }));
  } catch (err) {
    logger.warn('RAG vector retrieval failed, using keyword fallback', { error: err.message });
    return retrieveByKeyword(db, queryText, tenantId);
  }
}

async function retrieveByKeyword(db, queryText, tenantId) {
  if (!db) return [];

  // Build a simple keyword search from the query
  const keywords = queryText
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 3)   // Skip short stop-words
    .slice(0, 5);                 // Use max 5 keywords

  if (keywords.length === 0) {
    // Return first TOP_K_CHUNKS as fallback
    try {
      const r = await db.query(
        'SELECT chunk_key, category, content, metadata FROM kb_embeddings WHERE tenant_id = $1 LIMIT $2',
        [tenantId, TOP_K_CHUNKS]
      );
      return r.rows.map(row => ({ ...row, similarity: 0, method: 'default' }));
    } catch { return []; }
  }

  try {
    // Use PostgreSQL full-text search
    const tsQuery = keywords.join(' | ');
    const r = await db.query(`
      SELECT
        chunk_key,
        category,
        content,
        metadata,
        ts_rank(to_tsvector('english', content), to_tsquery('english', $1)) AS rank
      FROM kb_embeddings
      WHERE tenant_id = $2
        AND to_tsvector('english', content) @@ to_tsquery('english', $1)
      ORDER BY rank DESC
      LIMIT $3
    `, [tsQuery, tenantId, TOP_K_CHUNKS]);

    if (r.rows.length > 0) {
      return r.rows.map(row => ({
        key:        row.chunk_key,
        category:   row.category,
        content:    row.content,
        metadata:   row.metadata,
        similarity: parseFloat((row.rank || 0).toFixed(4)),
        method:     'keyword',
      }));
    }

    // Final fallback: ILIKE search
    const ilikeCond = keywords.map((_, i) => `content ILIKE $${i + 3}`).join(' OR ');
    const ilikeParams = [tenantId, TOP_K_CHUNKS, ...keywords.map(k => `%${k}%`)];
    const r2 = await db.query(
      `SELECT chunk_key, category, content, metadata FROM kb_embeddings
       WHERE tenant_id = $1 AND (${ilikeCond})
       LIMIT $2`,
      ilikeParams
    );
    return r2.rows.map(row => ({ ...row, similarity: 0, method: 'ilike' }));
  } catch (err) {
    logger.warn('RAG keyword retrieval error', { error: err.message });
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// FORMAT CHUNKS FOR PROMPT
// Returns a clean text block for LLM system prompt injection.
// ─────────────────────────────────────────────────────────────

function formatChunksForPrompt(chunks) {
  if (!chunks || chunks.length === 0) return '';

  const lines = ['[HOSPITAL KNOWLEDGE BASE — verified information]'];

  for (const chunk of chunks) {
    const category = chunk.category ? `[${chunk.category.toUpperCase()}] ` : '';
    lines.push('');
    lines.push(`${category}${chunk.content}`);
  }

  return lines.join('\n');
}

// ─────────────────────────────────────────────────────────────
// BUILD CHUNKS FROM KB JSON
// Converts the knowledge_base.json structure into a flat list
// of text chunks with unique keys and category labels.
// ─────────────────────────────────────────────────────────────

function buildChunks(kb, tenantId) {
  const chunks = [];
  const sections = kb.sections || {};

  for (const [sectionKey, section] of Object.entries(sections)) {
    if (!section || typeof section !== 'object') continue;

    // About section
    if (sectionKey === 'about' && section.content) {
      chunks.push({
        key:      `${tenantId}:about`,
        category: 'about',
        content:  `${section.title || 'About'}:\n${section.content}`,
        metadata: { source: 'knowledge_base.json', section: sectionKey },
      });
      continue;
    }

    // Treatments — individual therapy entries
    if (sectionKey === 'treatments') {
      if (Array.isArray(section.panchakarma)) {
        chunks.push({
          key:      `${tenantId}:treatment_panchakarma`,
          category: 'treatment',
          content:  `Panchakarma Treatments:\n${section.panchakarma.join('\n')}`,
          metadata: { source: 'knowledge_base.json', section: 'panchakarma' },
        });
      }
      if (Array.isArray(section.therapies)) {
        for (const therapy of section.therapies) {
          if (!therapy.name) continue;
          const key = `${tenantId}:therapy_${therapy.name.toLowerCase().replace(/\s+/g, '_')}`;
          chunks.push({
            key,
            category: 'treatment',
            content:  `${therapy.name}: ${therapy.description || ''}`,
            metadata: { therapy_name: therapy.name, source: 'knowledge_base.json' },
          });
        }
      }
      continue;
    }

    // Pricing / packages — flatten to one chunk per package
    if (sectionKey === 'pricing' || sectionKey === 'packages') {
      const items = Array.isArray(section) ? section : Object.values(section);
      for (const item of items) {
        if (!item || typeof item !== 'object') continue;
        const name = item.name || item.title || item.package_name || sectionKey;
        const key  = `${tenantId}:pricing_${name.toLowerCase().replace(/\s+/g, '_').slice(0, 40)}`;
        const text = buildItemText(name, item);
        if (text) chunks.push({ key, category: 'pricing', content: text, metadata: { source: 'knowledge_base.json' } });
      }
      continue;
    }

    // Policies
    if (sectionKey === 'policies' || sectionKey === 'policy') {
      const policyText = typeof section === 'string'
        ? section
        : JSON.stringify(section, null, 2);
      chunks.push({
        key:      `${tenantId}:policy`,
        category: 'policy',
        content:  `Hospital Policies:\n${policyText}`,
        metadata: { source: 'knowledge_base.json' },
      });
      continue;
    }

    // FAQ
    if (sectionKey === 'faq' || sectionKey === 'faqs') {
      const faqs = Array.isArray(section) ? section : Object.values(section);
      for (let i = 0; i < faqs.length; i++) {
        const faq = faqs[i];
        if (!faq) continue;
        const q = faq.question || faq.q || '';
        const a = faq.answer   || faq.a || '';
        if (!q && !a) continue;
        chunks.push({
          key:      `${tenantId}:faq_${i}`,
          category: 'faq',
          content:  q ? `Q: ${q}\nA: ${a}` : a,
          metadata: { source: 'knowledge_base.json' },
        });
      }
      continue;
    }

    // Generic section — stringify it as one chunk
    const content = typeof section === 'string'
      ? section
      : (section.content || JSON.stringify(section, null, 2));
    if (content) {
      chunks.push({
        key:      `${tenantId}:${sectionKey}`,
        category: sectionKey,
        content:  `${section.title || sectionKey}:\n${content}`,
        metadata: { source: 'knowledge_base.json', section: sectionKey },
      });
    }
  }

  return chunks;
}

function buildItemText(name, item) {
  const lines = [name + ':'];
  if (item.description) lines.push(item.description);
  if (item.duration)    lines.push(`Duration: ${item.duration}`);
  if (item.price)       lines.push(`Price: ${item.price}`);
  if (item.includes)    lines.push(`Includes: ${Array.isArray(item.includes) ? item.includes.join(', ') : item.includes}`);
  if (item.details)     lines.push(item.details);
  return lines.length > 1 ? lines.join('\n') : '';
}

module.exports = {
  syncKnowledgeBase,
  retrieveRelevantChunks,
  formatChunksForPrompt,
};
