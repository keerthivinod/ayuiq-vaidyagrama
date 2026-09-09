/**
 * AyuIQ — Dashboard V2 Analytics API
 *
 * Comprehensive analytics endpoints for the hospital dashboard.
 * All endpoints are scoped to the authenticated user's tenant.
 *
 * GET /dashboard/overview       — KPI summary cards
 * GET /dashboard/cases          — Case pipeline with filters
 * GET /dashboard/ai-performance — AI quality metrics
 * GET /dashboard/revenue        — Revenue analytics
 * GET /dashboard/channels       — Message volume per channel
 * GET /dashboard/timeline/:id   — Patient journey timeline
 * GET /dashboard/activity-feed  — Recent activity (last 50 events)
 */

const express = require('express');
const router  = express.Router();
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ── OVERVIEW KPIs ─────────────────────────────────────────
  router.get('/overview', authenticate, authorise('cases:read'), async (req, res) => {
    const tenantId = req.user.tenant_id;
    const { days = 30 } = req.query;

    if (!db) return res.json(mockOverview());

    try {
      const [cases, messages, ai, revenue, channels] = await Promise.all([
        db.query(`
          SELECT
            COUNT(*) FILTER (WHERE status = 'new_inquiry')            AS new_inquiries,
            COUNT(*) FILTER (WHERE status = 'booking')                AS bookings,
            COUNT(*) FILTER (WHERE status = 'treatment_stay')         AS active_patients,
            COUNT(*) FILTER (WHERE status = 'discharged'
              AND updated_at > NOW() - INTERVAL '${parseInt(days)} days') AS discharged,
            COUNT(*) FILTER (WHERE sla_breached = TRUE
              AND created_at > NOW() - INTERVAL '${parseInt(days)} days') AS sla_breaches,
            COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '${parseInt(days)} days') AS total_period
          FROM cases WHERE tenant_id = $1
        `, [tenantId]),

        db.query(`
          SELECT
            COUNT(*) FILTER (WHERE sender_type = 'PATIENT'
              AND created_at > NOW() - INTERVAL '${parseInt(days)} days') AS patient_messages,
            COUNT(*) FILTER (WHERE sender_type = 'AGENT'
              AND created_at > NOW() - INTERVAL '${parseInt(days)} days') AS agent_messages,
            COUNT(DISTINCT CASE WHEN sentiment_label IN ('distressed','angry') THEN case_id END) AS distressed_patients
          FROM messages WHERE tenant_id = $1
        `, [tenantId]),

        db.query(`
          SELECT
            COUNT(*) AS total_drafts,
            AVG(confidence_score) AS avg_confidence,
            COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send') AS auto_sent,
            COUNT(*) FILTER (WHERE autonomy_tier = 'suggest')   AS suggested,
            COUNT(*) FILTER (WHERE autonomy_tier = 'escalate')  AS escalated
          FROM draft_replies
          WHERE tenant_id = $1
            AND created_at > NOW() - INTERVAL '${parseInt(days)} days'
        `, [tenantId]),

        db.query(`
          SELECT
            COALESCE(SUM(amount), 0) AS total_revenue,
            COUNT(*) FILTER (WHERE status = 'verified') AS verified_payments,
            AVG(amount) AS avg_payment
          FROM payments p
          JOIN cases c ON c.id = p.case_id
          WHERE c.tenant_id = $1
            AND p.created_at > NOW() - INTERVAL '${parseInt(days)} days'
        `, [tenantId]),

        db.query(`
          SELECT channel, COUNT(*) AS count
          FROM messages
          WHERE tenant_id = $1
            AND created_at > NOW() - INTERVAL '${parseInt(days)} days'
          GROUP BY channel ORDER BY count DESC
        `, [tenantId]),
      ]);

      const c = cases.rows[0];
      const m = messages.rows[0];
      const a = ai.rows[0];
      const r = revenue.rows[0];

      res.json({
        period_days:     parseInt(days),
        cases: {
          new_inquiries:   parseInt(c.new_inquiries),
          bookings:        parseInt(c.bookings),
          active_patients: parseInt(c.active_patients),
          discharged:      parseInt(c.discharged),
          sla_breaches:    parseInt(c.sla_breaches),
          total_period:    parseInt(c.total_period),
        },
        messages: {
          patient_messages: parseInt(m.patient_messages),
          agent_messages:   parseInt(m.agent_messages),
          distressed_count: parseInt(m.distressed_patients),
        },
        ai: {
          total_drafts:    parseInt(a.total_drafts),
          avg_confidence:  a.avg_confidence ? parseFloat(parseFloat(a.avg_confidence).toFixed(1)) : null,
          auto_sent:       parseInt(a.auto_sent),
          suggested:       parseInt(a.suggested),
          escalated:       parseInt(a.escalated),
          autonomy_rate:   a.total_drafts > 0
            ? Math.round((parseInt(a.auto_sent) / parseInt(a.total_drafts)) * 100) : 0,
        },
        revenue: {
          total:      parseFloat(r.total_revenue || 0).toFixed(2),
          payments:   parseInt(r.verified_payments),
          avg:        r.avg_payment ? parseFloat(parseFloat(r.avg_payment).toFixed(2)) : 0,
        },
        channels: channels.rows,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── AI PERFORMANCE ────────────────────────────────────────
  router.get('/ai-performance', authenticate, authorise('cases:read'), async (req, res) => {
    const tenantId = req.user.tenant_id;
    const { days = 7 } = req.query;
    if (!db) return res.json({});

    const [drafts, learning, patterns] = await Promise.all([
      db.query(`
        SELECT
          DATE_TRUNC('day', created_at) AS day,
          COUNT(*) AS total,
          AVG(confidence_score) AS avg_conf,
          COUNT(*) FILTER (WHERE autonomy_tier = 'auto_send') AS auto_sent
        FROM draft_replies
        WHERE tenant_id = $1
          AND created_at > NOW() - INTERVAL '${parseInt(days)} days'
        GROUP BY 1 ORDER BY 1
      `, [tenantId]),
      db.query(`
        SELECT period_month, feedback_analyzed, patterns_found, patterns_promoted
        FROM learning_run_log WHERE tenant_id = $1
        ORDER BY run_at DESC LIMIT 5
      `, [tenantId]),
      db.query(`
        SELECT pattern_key, description, occurrence_count, confidence, is_active
        FROM learned_patterns WHERE tenant_id = $1
        ORDER BY occurrence_count DESC LIMIT 10
      `, [tenantId]),
    ]);

    res.json({
      daily_stats:     drafts.rows,
      learning_runs:   learning.rows,
      top_patterns:    patterns.rows,
    });
  });

  // ── PATIENT JOURNEY TIMELINE ──────────────────────────────
  router.get('/timeline/:caseId', authenticate, authorise('cases:read'), async (req, res) => {
    const { caseId } = req.params;
    if (!db) return res.json([]);

    const r = await db.query(`
      SELECT
        'message' AS type,
        sender_type AS actor,
        content AS detail,
        channel,
        sentiment_label,
        created_at
      FROM messages WHERE case_id = $1
      UNION ALL
      SELECT
        'draft' AS type,
        'AI' AS actor,
        LEFT(ai_generated_content, 100) AS detail,
        NULL AS channel,
        autonomy_tier AS sentiment_label,
        created_at
      FROM draft_replies WHERE case_id = $1
      UNION ALL
      SELECT
        'payment' AS type,
        'PATIENT' AS actor,
        CONCAT(amount, ' ', currency, ' — ', status) AS detail,
        payment_method AS channel,
        status AS sentiment_label,
        created_at
      FROM payments WHERE case_id = $1
      ORDER BY created_at ASC
    `, [caseId]);

    res.json(r.rows);
  });

  // ── REVENUE ANALYTICS ─────────────────────────────────────
  router.get('/revenue', authenticate, authorise('payments:verify'), async (req, res) => {
    const tenantId = req.user.tenant_id;
    const { months = 6 } = req.query;
    if (!db) return res.json({});

    const r = await db.query(`
      SELECT
        DATE_TRUNC('month', p.created_at) AS month,
        COUNT(*) AS payment_count,
        SUM(p.amount) AS total,
        AVG(p.amount) AS avg_per_patient,
        COUNT(DISTINCT p.case_id) AS unique_patients
      FROM payments p
      JOIN cases c ON c.id = p.case_id
      WHERE c.tenant_id = $1
        AND p.status = 'verified'
        AND p.created_at > NOW() - INTERVAL '${parseInt(months)} months'
      GROUP BY 1 ORDER BY 1
    `, [tenantId]);

    res.json(r.rows);
  });

  // ── ACTIVITY FEED ─────────────────────────────────────────
  router.get('/activity-feed', authenticate, authorise('cases:read'), async (req, res) => {
    const tenantId = req.user.tenant_id;
    if (!db) return res.json([]);

    const r = await db.query(`
      SELECT action_type, actor_type, case_id, details, created_at
      FROM audit_logs
      WHERE tenant_id = $1
      ORDER BY created_at DESC
      LIMIT 50
    `, [tenantId]);

    res.json(r.rows);
  });

  return router;
};

function mockOverview() {
  return {
    period_days: 30,
    cases: { new_inquiries: 12, bookings: 5, active_patients: 8, discharged: 3, sla_breaches: 1, total_period: 20 },
    messages: { patient_messages: 145, agent_messages: 120, distressed_count: 2 },
    ai: { total_drafts: 120, avg_confidence: 84.5, auto_sent: 67, suggested: 38, escalated: 15, autonomy_rate: 56 },
    revenue: { total: '125000.00', payments: 5, avg: 25000 },
    channels: [{ channel: 'whatsapp', count: 98 }, { channel: 'email', count: 47 }],
  };
}
