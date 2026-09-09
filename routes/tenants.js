/**
 * AyuIQ — Tenant Management Routes
 * Super-admin: create/list/suspend tenants, manage plans.
 * Tenant admin: view own plan, update branding, invite staff.
 */

const express = require('express');
const router  = express.Router();
const crypto  = require('crypto');
const bcrypt  = require('bcryptjs');
const { authenticate, authorise } = require('../middleware/auth');
const { config } = require('../config');
const { logger } = require('../utils/logger');

module.exports = function (db) {

  // ── LIST ALL TENANTS (super_admin only) ───────────────────
  router.get('/', authenticate, authorise('super_admin:read'), async (req, res) => {
    if (!db) return res.json([]);
    const r = await db.query(`
      SELECT t.*, sp.name as plan_name, sp.price_usd_monthly,
             COUNT(DISTINCT su.id) as staff_count,
             COUNT(DISTINCT c.id)  as total_cases
      FROM tenants t
      LEFT JOIN subscription_plans sp ON sp.id = t.plan
      LEFT JOIN staff_users su ON su.tenant_id = t.id
      LEFT JOIN cases c        ON c.tenant_id  = t.id
      GROUP BY t.id, sp.name, sp.price_usd_monthly
      ORDER BY t.created_at DESC
    `);
    res.json(r.rows);
  });

  // ── CREATE TENANT (super_admin) ───────────────────────────
  router.post('/', authenticate, authorise('super_admin:write'), async (req, res) => {
    if (!db) return res.json({ success: true, id: 'mock-tenant' });
    const {
      id, name, plan = 'starter', billing_email,
      admin_email, admin_password, admin_name,
      white_label_name, white_label_color,
    } = req.body;

    if (!id || !name || !admin_email || !admin_password) {
      return res.status(400).json({ error: 'id, name, admin_email, admin_password required' });
    }

    try {
      await db.query('BEGIN');

      // Create tenant
      await db.query(`
        INSERT INTO tenants (id, name, plan, billing_email, white_label_name, white_label_color, is_trial, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, TRUE, $7)
      `, [id, name, plan, billing_email || admin_email, white_label_name || name, white_label_color || '#2D6A4F', req.user.id]);

      // Create admin user
      const hash = await bcrypt.hash(admin_password, config.security.bcrypt_rounds || 12);
      await db.query(`
        INSERT INTO staff_users (tenant_id, name, email, password_hash, role)
        VALUES ($1, $2, $3, $4, 'hospital_admin')
      `, [id, admin_name || admin_email, admin_email, hash]);

      // Seed onboarding steps
      const steps = ['kb_configured', 'whatsapp_connected', 'staff_invited', 'test_message_sent', 'auto_send_reviewed'];
      for (const step of steps) {
        await db.query('INSERT INTO onboarding_steps (tenant_id, step) VALUES ($1, $2)', [id, step]);
      }

      await db.query('COMMIT');
      res.status(201).json({ success: true, tenant_id: id });
    } catch (err) {
      await db.query('ROLLBACK');
      if (err.code === '23505') return res.status(409).json({ error: 'Tenant ID already exists' });
      res.status(500).json({ error: err.message });
    }
  });

  // ── GET TENANT (own or super_admin) ──────────────────────
  router.get('/:id', authenticate, async (req, res) => {
    const isSuperAdmin = req.user.role === 'super_admin';
    const isOwnTenant  = req.user.tenant_id === req.params.id;
    if (!isSuperAdmin && !isOwnTenant) return res.sendStatus(403);
    if (!db) return res.json({ id: req.params.id, name: 'Mock Tenant', plan: 'professional' });

    const r = await db.query(`
      SELECT t.*, sp.name as plan_name, sp.price_usd_monthly, sp.max_cases_per_month,
             sp.auto_send_enabled as plan_auto_send, sp.white_label
      FROM tenants t
      LEFT JOIN subscription_plans sp ON sp.id = t.plan
      WHERE t.id = $1
    `, [req.params.id]);
    if (r.rows.length === 0) return res.status(404).json({ error: 'Not found' });
    res.json(r.rows[0]);
  });

  // ── UPDATE BRANDING (tenant admin) ───────────────────────
  router.patch('/:id/branding', authenticate, authorise('admin:write'), async (req, res) => {
    if (req.user.tenant_id !== req.params.id && req.user.role !== 'super_admin')
      return res.sendStatus(403);
    const { white_label_name, white_label_logo, white_label_color, custom_domain } = req.body;
    await db.query(`
      UPDATE tenants SET
        white_label_name  = COALESCE($1, white_label_name),
        white_label_logo  = COALESCE($2, white_label_logo),
        white_label_color = COALESCE($3, white_label_color),
        custom_domain     = COALESCE($4, custom_domain)
      WHERE id = $5
    `, [white_label_name, white_label_logo, white_label_color, custom_domain, req.params.id]);
    res.json({ success: true });
  });

  // ── SUSPEND / UNSUSPEND (super_admin) ─────────────────────
  router.post('/:id/suspend', authenticate, authorise('super_admin:write'), async (req, res) => {
    const { reason } = req.body;
    await db.query(
      'UPDATE tenants SET suspended = TRUE, suspension_reason = $1 WHERE id = $2',
      [reason || 'Admin action', req.params.id]
    );
    res.json({ success: true });
  });

  router.post('/:id/unsuspend', authenticate, authorise('super_admin:write'), async (req, res) => {
    await db.query(
      'UPDATE tenants SET suspended = FALSE, suspension_reason = NULL WHERE id = $1',
      [req.params.id]
    );
    res.json({ success: true });
  });

  // ── USAGE STATS ───────────────────────────────────────────
  router.get('/:id/usage', authenticate, async (req, res) => {
    const isOwnTenant = req.user.tenant_id === req.params.id;
    if (!isOwnTenant && req.user.role !== 'super_admin') return res.sendStatus(403);
    if (!db) return res.json({});

    const r = await db.query(`
      SELECT * FROM usage_records
      WHERE tenant_id = $1
      ORDER BY period_month DESC
      LIMIT 12
    `, [req.params.id]);
    res.json(r.rows);
  });

  // ── INVITE STAFF ──────────────────────────────────────────
  router.post('/:id/invite', authenticate, authorise('admin:write'), async (req, res) => {
    if (req.user.tenant_id !== req.params.id && req.user.role !== 'super_admin')
      return res.sendStatus(403);
    const { email, role = 'reception' } = req.body;
    if (!email) return res.status(400).json({ error: 'email required' });

    const token = crypto.randomBytes(32).toString('hex');
    await db.query(`
      INSERT INTO tenant_invitations (tenant_id, email, role, token, invited_by)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT DO NOTHING
    `, [req.params.id, email, role, token, req.user.id]);

    // Send invite email (non-blocking — invitation still created even if email fails)
    const inviteUrl = `${config.app.url}/accept-invite?token=${token}`;
    sendInviteEmail(email, role, inviteUrl, req.user.name || req.user.email).catch(err =>
      logger.warn('Invite email failed (invitation still created)', { email, error: err.message })
    );

    logger.info('Staff invited', { tenant_id: req.params.id, email, role, invited_by: req.user.id });
    res.json({ success: true, invite_token: token, invite_url: inviteUrl, expires_hours: 168 });
  });

  // ── ONBOARDING PROGRESS ───────────────────────────────────
  router.get('/:id/onboarding', authenticate, async (req, res) => {
    if (req.user.tenant_id !== req.params.id && req.user.role !== 'super_admin')
      return res.sendStatus(403);
    const r = await db.query(
      'SELECT step, completed, completed_at FROM onboarding_steps WHERE tenant_id = $1 ORDER BY step',
      [req.params.id]
    );
    const done = r.rows.filter(s => s.completed).length;
    res.json({ steps: r.rows, completion_pct: Math.round((done / Math.max(r.rows.length, 1)) * 100) });
  });

  router.patch('/:id/onboarding/:step', authenticate, authorise('admin:write'), async (req, res) => {
    await db.query(
      'UPDATE onboarding_steps SET completed = TRUE, completed_at = NOW() WHERE tenant_id = $1 AND step = $2',
      [req.params.id, req.params.step]
    );
    res.json({ success: true });
  });

  return router;
};

// ─────────────────────────────────────────────────────────────
// SEND INVITE EMAIL
// ─────────────────────────────────────────────────────────────

async function sendInviteEmail(toEmail, role, inviteUrl, invitedByName) {
  if (!config.email.smtp_host && !config.email.sendgrid_api_key && !config.email.gmail_refresh_token) {
    logger.debug('Invite email skipped — no email provider configured', { to: toEmail });
    return;
  }

  const subject = `You've been invited to join AyuIQ as ${role}`;
  const text = `
Hello,

${invitedByName} has invited you to join AyuIQ as a ${role}.

Click the link below to accept your invitation and set your password:
${inviteUrl}

This link expires in 7 days.

If you did not expect this invitation, please ignore this email.

— The AyuIQ Team
  `.trim();

  const html = `
    <p>Hello,</p>
    <p><strong>${invitedByName}</strong> has invited you to join <strong>AyuIQ</strong> as a <em>${role}</em>.</p>
    <p>
      <a href="${inviteUrl}" style="background:#2D6A4F;color:white;padding:12px 24px;text-decoration:none;border-radius:6px;display:inline-block;">
        Accept Invitation
      </a>
    </p>
    <p style="color:#666;font-size:12px;">This link expires in 7 days. If you did not expect this invitation, ignore this email.</p>
  `;

  try {
    const nodemailer = require('nodemailer');
    const transporter = nodemailer.createTransport({
      host: config.email.smtp_host,
      port: config.email.smtp_port || 587,
      secure: config.email.smtp_port === 465,
      auth: { user: config.email.smtp_user, pass: config.email.smtp_pass },
    });
    await transporter.sendMail({
      from: `AyuIQ <${config.email.from_address || 'noreply@ayuiq.ai'}>`,
      to:   toEmail,
      subject,
      text,
      html,
    });
    logger.info('Invite email sent', { to: toEmail });
  } catch (err) {
    throw err; // caller handles the warning
  }
}
