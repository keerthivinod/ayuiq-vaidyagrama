/**
 * AyuIQ Brain — REST API Routes
 *
 * POST /brain/ask              — Ask any question, get an AI answer
 * GET  /brain/conversations    — List all conversations for this tenant
 * GET  /brain/conversations/:id — Get full history of a conversation
 * DELETE /brain/conversations/:id — Clear a conversation
 * GET  /brain/status           — Check brain health and provider info
 *
 * All routes require authentication (JWT).
 * All data is scoped to req.user.tenant_id.
 */

const express = require('express');
const router  = express.Router();
const { v4: uuidv4 } = require('uuid');
const { authenticate, authorise } = require('../middleware/auth');
const { ask, getProviderInfo } = require('../brain');
const { logger } = require('../utils/logger');

module.exports = function(db) {

  // ── POST /brain/ask ──────────────────────────────────────────
  // Main endpoint. Ask a question, get an answer.
  // Body: { question, conversation_id? }
  router.post('/ask', authenticate, authorise('cases:read'), async (req, res) => {
    const { question, conversation_id } = req.body;
    const tenantId   = req.user.tenant_id;
    const userId     = req.user.id;

    if (!question || !question.trim()) {
      return res.status(400).json({ error: 'question is required' });
    }

    if (question.length > 1000) {
      return res.status(400).json({ error: 'Question too long (max 1000 characters)' });
    }

    // Load or create conversation
    const convId = conversation_id || uuidv4();
    let history  = [];

    if (conversation_id && db) {
      try {
        const r = await db.query(`
          SELECT role, content FROM brain_messages
          WHERE conversation_id = $1 AND tenant_id = $2
          ORDER BY created_at ASC
        `, [convId, tenantId]);
        history = r.rows;
      } catch { /* new conversation */ }
    }

    // Get tenant name for personalised answers
    let tenantName = 'the hospital';
    if (db) {
      try {
        const r = await db.query('SELECT name FROM tenants WHERE id = $1', [tenantId]);
        if (r.rows.length) tenantName = r.rows[0].name;
      } catch { /* use default */ }
    }

    // Run the brain
    const result = await ask(db, tenantId, question.trim(), history, tenantName);

    // Persist conversation to DB (async, non-blocking)
    if (db) {
      saveConversation(db, tenantId, userId, convId, question, result.answer, result.tools_used)
        .catch(err => logger.warn('Brain conversation save failed', { error: err.message }));
    }

    res.json({
      conversation_id: convId,
      question,
      answer:          result.answer,
      tools_used:      result.tools_used,
      duration_ms:     result.duration_ms,
      provider:        result.provider,
      model:           result.model,
    });
  });

  // ── GET /brain/status ────────────────────────────────────────
  router.get('/status', authenticate, (req, res) => {
    const providerInfo = getProviderInfo();
    res.json({
      available: providerInfo.name !== 'none',
      provider:  providerInfo.name,
      model:     providerInfo.model,
      tools:     require('../brain/tools').TOOL_DEFINITIONS.map(t => ({
        name:        t.name,
        description: t.description.slice(0, 80) + '...',
      })),
    });
  });

  // ── GET /brain/conversations ─────────────────────────────────
  router.get('/conversations', authenticate, authorise('cases:read'), async (req, res) => {
    if (!db) return res.json([]);

    try {
      const r = await db.query(`
        SELECT
          bc.id, bc.title, bc.created_at, bc.updated_at,
          (SELECT COUNT(*) FROM brain_messages bm WHERE bm.conversation_id = bc.id) AS message_count,
          (SELECT bm2.content FROM brain_messages bm2
           WHERE bm2.conversation_id = bc.id AND bm2.role = 'user'
           ORDER BY bm2.created_at DESC LIMIT 1) AS last_question
        FROM brain_conversations bc
        WHERE bc.tenant_id = $1
        ORDER BY bc.updated_at DESC
        LIMIT 50
      `, [req.user.tenant_id]);

      res.json(r.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── GET /brain/conversations/:id ─────────────────────────────
  router.get('/conversations/:id', authenticate, authorise('cases:read'), async (req, res) => {
    if (!db) return res.json({ messages: [] });

    try {
      const [conv, messages] = await Promise.all([
        db.query(`
          SELECT id, title, created_at FROM brain_conversations
          WHERE id = $1 AND tenant_id = $2
        `, [req.params.id, req.user.tenant_id]),

        db.query(`
          SELECT role, content, tools_used, duration_ms, created_at
          FROM brain_messages
          WHERE conversation_id = $1 AND tenant_id = $2
          ORDER BY created_at ASC
        `, [req.params.id, req.user.tenant_id]),
      ]);

      if (!conv.rows.length) return res.status(404).json({ error: 'Conversation not found' });

      res.json({ ...conv.rows[0], messages: messages.rows });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── DELETE /brain/conversations/:id ──────────────────────────
  router.delete('/conversations/:id', authenticate, authorise('cases:read'), async (req, res) => {
    if (!db) return res.json({ success: true });

    try {
      await db.query(`
        DELETE FROM brain_conversations
        WHERE id = $1 AND tenant_id = $2
      `, [req.params.id, req.user.tenant_id]);

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};

// ─────────────────────────────────────────────────────────────
// SAVE CONVERSATION
// ─────────────────────────────────────────────────────────────

async function saveConversation(db, tenantId, userId, convId, question, answer, toolsUsed) {
  // Upsert conversation record
  const title = question.slice(0, 80) + (question.length > 80 ? '...' : '');

  await db.query(`
    INSERT INTO brain_conversations (id, tenant_id, user_id, title, updated_at)
    VALUES ($1, $2, $3, $4, NOW())
    ON CONFLICT (id) DO UPDATE SET updated_at = NOW()
  `, [convId, tenantId, userId, title]);

  // Insert user message
  await db.query(`
    INSERT INTO brain_messages (conversation_id, tenant_id, role, content, tools_used)
    VALUES ($1, $2, 'user', $3, $4)
  `, [convId, tenantId, question, JSON.stringify([])]);

  // Insert assistant message
  await db.query(`
    INSERT INTO brain_messages (conversation_id, tenant_id, role, content, tools_used)
    VALUES ($1, $2, 'assistant', $3, $4)
  `, [convId, tenantId, answer, JSON.stringify(toolsUsed)]);
}
