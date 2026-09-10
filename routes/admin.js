/**
 * AyuIQ — Admin Routes
 * Staff, Settings, Templates, Automations, Integrations, Audit, Insights, Notifications, KB
 * Auth applied on every endpoint.
 */

const express = require('express');
const demo = require('../demo/handlers');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { config } = require('../config');
const { authenticate, authorise } = require('../middleware/auth');

module.exports = function (db) {

  // ════════════════════════════════════════════════════════════
  // STAFF MANAGEMENT
  // ════════════════════════════════════════════════════════════

  router.get('/staff', authenticate, authorise('staff:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').STAFF || []);
    try {
      const r = await db.query(
        'SELECT id, name, email, phone, role, department, is_active, created_at FROM staff_users ORDER BY name'
      );
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/staff', authenticate, authorise('staff:write'), async (req, res) => {
    const { name, email, phone, role, department, password } = req.body;
    if (!name || !email || !role) return res.status(400).json({ error: 'name, email, role are required' });
    if (!password || password.length < 8) return res.status(400).json({ error: 'password must be at least 8 characters' });
    if (!db) { const r = demo.createStaff(req.body); return res.status(r.status).json(r.body); }

    try {
      const hash = await bcrypt.hash(password, config.security.bcrypt_rounds);
      const r = await db.query(
        'INSERT INTO staff_users (name, email, phone, role, department, password_hash, tenant_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [name, email.toLowerCase(), phone, role, department, hash, req.user?.tenant_id || 'default']
      );
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Email already exists' });
      res.status(500).json({ error: err.message });
    }
  });

  router.patch('/staff/:id', authenticate, authorise('staff:write'), async (req, res) => {
    const { name, role, department, is_active, phone } = req.body;
    if (!db) { const r = demo.updateStaff(req.params.id, req.body); return res.status(r.status).json(r.body); }

    const updates = [], params = []; let idx = 1;
    if (name)               { updates.push(`name=$${idx++}`);       params.push(name); }
    if (role)               { updates.push(`role=$${idx++}`);       params.push(role); }
    if (department)         { updates.push(`department=$${idx++}`); params.push(department); }
    if (is_active !== undefined) { updates.push(`is_active=$${idx++}`); params.push(is_active); }
    if (phone)              { updates.push(`phone=$${idx++}`);      params.push(phone); }

    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);

    try {
      await db.query(`UPDATE staff_users SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // AUDIT LOGS
  // ════════════════════════════════════════════════════════════

  router.get('/audit-logs', authenticate, authorise('audit:read'), async (req, res) => {
    const { action_type, case_id, limit = 100 } = req.query;
    if (!db) return res.json(require('../mock_data').AUDIT || []);

    let query = 'SELECT * FROM audit_logs WHERE 1=1';
    const params = []; let idx = 1;
    if (action_type) { query += ` AND action_type=$${idx++}`; params.push(action_type); }
    if (case_id)     { query += ` AND case_id=$${idx++}`;     params.push(case_id); }
    query += ` ORDER BY created_at DESC LIMIT $${idx}`;
    params.push(parseInt(limit));

    try {
      res.json((await db.query(query, params)).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // INSIGHTS / ANALYTICS
  // ════════════════════════════════════════════════════════════

  router.get('/insights', authenticate, authorise('insights:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').INSIGHTS || {});
    try {
      const [conditions, countries, statuses, avgStay, referrals, slaBreaches, avgResponse, aiQuality] = await Promise.all([
        db.query("SELECT health_condition, COUNT(*) as count FROM cases WHERE health_condition IS NOT NULL GROUP BY health_condition ORDER BY count DESC LIMIT 10"),
        db.query("SELECT p.country, COUNT(*) as count FROM cases c JOIN patients p ON c.patient_id=p.id WHERE p.country IS NOT NULL GROUP BY p.country ORDER BY count DESC LIMIT 10"),
        db.query("SELECT status, COUNT(*) as count FROM cases GROUP BY status ORDER BY count DESC"),
        db.query("SELECT AVG(stay_duration_days) as avg_stay FROM cases WHERE stay_duration_days IS NOT NULL"),
        db.query("SELECT p.referral_source, COUNT(*) as count FROM patients p GROUP BY p.referral_source ORDER BY count DESC"),
        db.query("SELECT COUNT(*) as count FROM cases WHERE sla_breached=TRUE"),
        db.query("SELECT AVG(EXTRACT(EPOCH FROM (first_response_at - created_at))/3600) as avg_hours FROM cases WHERE first_response_at IS NOT NULL"),
        db.query("SELECT COUNT(*) as total, SUM(CASE WHEN staff_edited_content IS NULL THEN 1 ELSE 0 END) as approved_without_edit FROM draft_replies WHERE status='APPROVED'"),
      ]);

      const totalDrafts = parseInt(aiQuality.rows[0]?.total || 0);
      const approvedClean = parseInt(aiQuality.rows[0]?.approved_without_edit || 0);

      res.json({
        conditions: conditions.rows,
        countries: countries.rows,
        conversion_stages: statuses.rows,
        average_stay_days: parseFloat(avgStay.rows[0]?.avg_stay || 0).toFixed(1),
        referral_sources: referrals.rows,
        sla_breaches: parseInt(slaBreaches.rows[0]?.count || 0),
        avg_response_hours: parseFloat(avgResponse.rows[0]?.avg_hours || 0).toFixed(1),
        ai_quality: {
          total_drafts: totalDrafts,
          approved_without_edit: approvedClean,
          approval_rate_pct: totalDrafts > 0 ? parseFloat((approvedClean / totalDrafts * 100).toFixed(1)) : 0,
        },
      });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // NOTIFICATIONS
  // ════════════════════════════════════════════════════════════

  // ════════════════════════════════════════════════════════════
  // LESSONS — what the system has learned from staff edits
  //
  // Nothing here is applied on the strength of an edit alone. A lesson is
  // proposed by the edit and put in front of a person; only an approval
  // puts it in force. The clinical boundary is enforced in
  // learning/lessons.js and is re-checked at approval time.
  // ════════════════════════════════════════════════════════════

  router.get('/lessons', authenticate, authorise('admin:read'), async (req, res) => {
    const { status } = req.query;

    if (!db) {
      const all = require('../mock_data').LESSONS || [];
      return res.json(status ? all.filter((l) => l.status === status) : all);
    }

    try {
      const params = [];
      let query = 'SELECT * FROM learned_lessons WHERE 1=1';
      if (status) { query += ' AND status=$1'; params.push(status); }
      query += ' ORDER BY created_at DESC LIMIT 200';
      res.json((await db.query(query, params)).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/lessons/:id/review', authenticate, authorise('admin:write'), async (req, res) => {
    const approve = req.body && req.body.approve === true;
    const actor = (req.user && req.user.email) || 'Demo User';

    if (!db) {
      const result = require('../demo/handlers').reviewLesson(req.params.id, { approve, actor });
      return res.status(result.status).json(result.body);
    }

    // The SQL path re-checks the boundary too. A lesson proposed under an
    // older ruleset must not become active under a stricter one.
    try {
      const found = await db.query('SELECT * FROM learned_lessons WHERE id=$1', [req.params.id]);
      const lesson = found.rows[0];
      if (!lesson) return res.status(404).json({ error: 'Lesson not found' });

      if (approve) {
        const { assessLesson } = require('../learning/lessons');
        const verdict = assessLesson(lesson);
        if (!verdict.safe) {
          await db.query("UPDATE learned_lessons SET status='refused' WHERE id=$1", [req.params.id]);
          return res.status(422).json({ error: verdict.reason });
        }
        await db.query(
          `UPDATE learned_lessons SET status='superseded', superseded_by=$1
           WHERE status='active' AND kind=$2 AND scope=$3
             AND patient_id IS NOT DISTINCT FROM $4 AND id <> $1`,
          [lesson.id, lesson.kind, lesson.scope, lesson.patient_id]
        );
      }

      await db.query(
        `UPDATE learned_lessons SET status=$1, reviewed_by=$2, reviewed_at=NOW() WHERE id=$3`,
        [approve ? 'active' : 'rejected', actor, req.params.id]
      );
      res.json({ success: true, status: approve ? 'active' : 'rejected' });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.get('/notifications', authenticate, authorise('admin:read'), async (req, res) => {
    const { role, unread_only } = req.query;
    if (!db) return res.json(require('../mock_data').NOTIFICATIONS || []);

    let query = 'SELECT * FROM team_notifications WHERE 1=1';
    const params = []; let idx = 1;
    if (role)                    { query += ` AND recipient_role=$${idx++}`; params.push(role); }
    if (unread_only === 'true')  { query += ' AND is_read=FALSE'; }
    query += ' ORDER BY sent_at DESC LIMIT 100';

    try {
      res.json((await db.query(query, params)).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/notifications/:id/read', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) { const r = demo.markNotificationRead(req.params.id); return res.status(r.status).json(r.body); }
    try {
      await db.query('UPDATE team_notifications SET is_read=TRUE WHERE id=$1', [req.params.id]);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/notifications/read-all', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) { const r = demo.markAllNotificationsRead(); return res.status(r.status).json(r.body); }
    const { role } = req.body;
    try {
      const q = role
        ? 'UPDATE team_notifications SET is_read=TRUE WHERE recipient_role=$1 AND is_read=FALSE'
        : 'UPDATE team_notifications SET is_read=TRUE WHERE is_read=FALSE';
      const p = role ? [role] : [];
      const r = await db.query(q, p);
      res.json({ success: true, updated: r.rowCount });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // RESPONSE TEMPLATES
  // ════════════════════════════════════════════════════════════

  router.get('/templates', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').TEMPLATES || []);
    try {
      res.json((await db.query('SELECT * FROM response_templates WHERE is_active=TRUE ORDER BY name')).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/templates', authenticate, authorise('admin:write'), async (req, res) => {
    const { name, category, subject, body, variables } = req.body;
    if (!name || !body) return res.status(400).json({ error: 'name and body are required' });
    if (!db) { const r = demo.createTemplate(req.body); return res.status(r.status).json(r.body); }
    try {
      const r = await db.query(
        'INSERT INTO response_templates (name, category, subject, body, variables, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [name, category, subject, body, JSON.stringify(variables || []), req.user?.id]
      );
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/templates/:id', authenticate, authorise('admin:write'), async (req, res) => {
    const { name, category, subject, body, is_active } = req.body;
    if (!db) { const r = demo.updateTemplate(req.params.id, req.body); return res.status(r.status).json(r.body); }
    const updates = [], params = []; let idx = 1;
    if (name)               { updates.push(`name=$${idx++}`);      params.push(name); }
    if (category)           { updates.push(`category=$${idx++}`);  params.push(category); }
    if (subject)            { updates.push(`subject=$${idx++}`);   params.push(subject); }
    if (body)               { updates.push(`body=$${idx++}`);      params.push(body); }
    if (is_active !== undefined) { updates.push(`is_active=$${idx++}`); params.push(is_active); }
    if (updates.length === 0) return res.status(400).json({ error: 'No fields to update' });
    updates.push('updated_at=NOW()');
    params.push(req.params.id);
    try {
      await db.query(`UPDATE response_templates SET ${updates.join(',')} WHERE id=$${idx}`, params);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.delete('/templates/:id', authenticate, authorise('admin:write'), async (req, res) => {
    if (!db) { const r = demo.deleteTemplate(req.params.id); return res.status(r.status).json(r.body); }
    try {
      await db.query("UPDATE response_templates SET is_active=FALSE WHERE id=$1", [req.params.id]);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // AUTOMATION RULES
  // ════════════════════════════════════════════════════════════

  router.get('/automations', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').AUTOMATIONS || []);
    try {
      res.json((await db.query('SELECT * FROM automation_rules ORDER BY name')).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/automations', authenticate, authorise('admin:write'), async (req, res) => {
    const { name, trigger_event, conditions, actions, is_active } = req.body;
    if (!name || !trigger_event || !actions) return res.status(400).json({ error: 'name, trigger_event, actions are required' });
    if (!db) return res.json({ success: true });
    try {
      const r = await db.query(
        'INSERT INTO automation_rules (name, trigger_event, conditions, actions, is_active) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [name, trigger_event, JSON.stringify(conditions || {}), JSON.stringify(actions), is_active !== false]
      );
      res.json({ success: true, id: r.rows[0].id });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/automations/:id', authenticate, authorise('admin:write'), async (req, res) => {
    const { is_active } = req.body;
    if (is_active === undefined) return res.status(400).json({ error: 'is_active is required' });
    if (!db) { const r = demo.updateAutomation(req.params.id, req.body); return res.status(r.status).json(r.body); }
    try {
      await db.query('UPDATE automation_rules SET is_active=$1 WHERE id=$2', [is_active, req.params.id]);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // INTEGRATION CONFIGS
  // ════════════════════════════════════════════════════════════

  router.get('/integrations', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').INTEGRATIONS || []);
    try {
      // Never return secrets — only status and service name
      const r = await db.query('SELECT id, service_name, is_active, last_tested_at, test_result, updated_at FROM integration_configs ORDER BY service_name');
      res.json(r.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.post('/integrations', authenticate, authorise('admin:write'), async (req, res) => {
    const { service_name, config: cfg, is_active } = req.body;
    if (!service_name) return res.status(400).json({ error: 'service_name is required' });
    if (!db) return res.json({ success: true });
    try {
      await db.query(
        'INSERT INTO integration_configs (service_name, config, is_active) VALUES ($1,$2,$3) ON CONFLICT (service_name) DO UPDATE SET config=$2, is_active=$3, updated_at=NOW()',
        [service_name, JSON.stringify(cfg || {}), is_active || false]
      );
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // SYSTEM SETTINGS
  // ════════════════════════════════════════════════════════════

  router.get('/settings', authenticate, authorise('admin:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').SETTINGS || []);
    try {
      res.json((await db.query('SELECT * FROM system_settings ORDER BY key')).rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  router.patch('/settings/:key', authenticate, authorise('admin:write'), async (req, res) => {
    const { value } = req.body;
    if (value === undefined) return res.status(400).json({ error: 'value is required' });
    if (!db) { const r = demo.updateSetting(req.params.key, req.body.value); return res.status(r.status).json(r.body); }
    try {
      await db.query('UPDATE system_settings SET value=$1, updated_at=NOW() WHERE key=$2', [JSON.stringify(value), req.params.key]);
      res.json({ success: true });
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // ════════════════════════════════════════════════════════════
  // KNOWLEDGE BASE
  // ════════════════════════════════════════════════════════════

  router.get('/knowledge-base', authenticate, authorise('knowledge_base:read'), (req, res) => {
    if (!db) return res.json(require('../mock_data').KNOWLEDGE || []);
    try {
      res.json(require('../knowledge_base.json'));
    } catch {
      res.status(404).json({ error: 'Knowledge base not found' });
    }
  });

  // ════════════════════════════════════════════════════════════
  // AUTONOMY CONTROLS (Phase 3)
  // Hospital admin enables/disables auto-send and sets thresholds.
  // ════════════════════════════════════════════════════════════

  router.get('/autonomy/stats', authenticate, authorise('admin:read'), async (req, res) => {
    const { hours = 24 } = req.query;
    const { getAutonomyStats } = require('../autonomy');
    const tenantId = req.user?.tenant_id || 'default';
    const stats = await getAutonomyStats(db, tenantId, parseInt(hours));
    res.json(stats);
  });

  router.post('/autonomy/enable', authenticate, authorise('admin:write'), async (req, res) => {
    const { enableAutoSend } = require('../autonomy');
    const tenantId = req.user?.tenant_id || 'default';
    await enableAutoSend(db, tenantId);
    res.json({ success: true, message: 'Auto-send enabled for this tenant' });
  });

  router.post('/autonomy/disable', authenticate, authorise('admin:write'), async (req, res) => {
    const { disableAutoSend } = require('../autonomy');
    const tenantId = req.user?.tenant_id || 'default';
    await disableAutoSend(db, tenantId);
    res.json({ success: true, message: 'Auto-send disabled for this tenant' });
  });

  // ════════════════════════════════════════════════════════════
  // LEARNING CONTROLS (Phase 4)
  // ════════════════════════════════════════════════════════════

  router.get('/learning/summary', authenticate, authorise('admin:read'), async (req, res) => {
    const { getLearningsSummary } = require('../learning');
    const tenantId = req.user?.tenant_id || 'default';
    const summary = await getLearningsSummary(db, tenantId);
    res.json(summary);
  });

  router.post('/learning/run', authenticate, authorise('admin:write'), async (req, res) => {
    const { runLearningCycle } = require('../learning');
    const tenantId = req.user?.tenant_id || 'default';
    const result = await runLearningCycle(db, tenantId);
    res.json(result);
  });

  router.get('/learning/stats', authenticate, authorise('admin:read'), async (req, res) => {
    const { getEditStats } = require('../learning');
    const { days = 7 } = req.query;
    const tenantId = req.user?.tenant_id || 'default';
    const stats = await getEditStats(db, tenantId, parseInt(days));
    res.json(stats);
  });

  router.patch('/autonomy/thresholds', authenticate, authorise('admin:write'), async (req, res) => {
    const { auto_send_threshold, suggest_threshold } = req.body;
    if (auto_send_threshold !== undefined && (auto_send_threshold < 50 || auto_send_threshold > 100)) {
      return res.status(400).json({ error: 'auto_send_threshold must be between 50 and 100' });
    }
    const { updateThresholds } = require('../autonomy');
    const tenantId = req.user?.tenant_id || 'default';
    await updateThresholds(db, tenantId, { autoSendThreshold: auto_send_threshold, suggestThreshold: suggest_threshold });
    res.json({ success: true });
  });

  return router;
};
