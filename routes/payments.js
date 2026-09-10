/**
 * AyuIQ — Payments & Draft Replies Routes
 * Auth applied on every endpoint.
 */

const express = require('express');
const demo = require('../demo/handlers');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');
const { logger } = require('../utils/logger');

module.exports = function (db) {

  // ── LIST PENDING DRAFTS ────────────────────────────────────
  router.get('/drafts', authenticate, authorise('drafts:read'), async (req, res) => {
    if (!db) {
      // The SQL path filters to PENDING. Returning every draft here put
      // already-sent replies back into the approval queue.
      return res.json(require('../mock_data').DRAFTS.filter((d) => d.status === 'PENDING'));
    }
    try {
      const result = await db.query(`
        SELECT d.*, p.name, p.country, c.health_condition, c.persona, c.priority, c.channel
        FROM draft_replies d
        JOIN cases c ON d.case_id = c.id
        JOIN patients p ON c.patient_id = p.id
        WHERE d.status = 'PENDING'
        ORDER BY d.created_at DESC
      `);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── APPROVE DRAFT ──────────────────────────────────────────
  router.post('/drafts/:id/approve', authenticate, authorise('drafts:approve'), async (req, res) => {
    const { edited_content, staff_id } = req.body;
    const approvedBy = staff_id || req.user?.id || null;

    if (!db) {
      const r = demo.approveDraft(req.params.id, {
        editedContent: edited_content,
        actor: req.user?.name || approvedBy || 'Demo User',
      });
      return res.status(r.status).json(r.body);
    }

    try {
      const draft = await db.query('SELECT * FROM draft_replies WHERE id = $1', [req.params.id]);
      if (draft.rows.length === 0) return res.status(404).json({ error: 'Draft not found' });

      const d = draft.rows[0];
      const finalContent = edited_content || d.ai_generated_content;
      const wasEdited = !!(edited_content && edited_content !== d.ai_generated_content);

      await db.query(
        'UPDATE draft_replies SET status=$1, staff_edited_content=$2, approved_by=$3 WHERE id=$4',
        ['APPROVED', edited_content || null, approvedBy, req.params.id]
      );

      // Phase 4 — capture edit for self-learning
      try {
        const { captureEdit } = require('../learning');
        await captureEdit(db, {
          draftReplyId:  req.params.id,
          finalContent,
          editedBy:      approvedBy,
          editedByRole:  req.user?.role,
          tenantId:      req.user?.tenant_id || 'default',
        });
      } catch { /* learning capture is non-fatal */ }

      // Track edit for learning engine
      if (wasEdited) {
        await db.query(
          `INSERT INTO reply_improvements (case_id, original_draft, final_version, edit_distance)
           VALUES ($1, $2, $3, $4)`,
          [d.case_id, d.ai_generated_content, finalContent, Math.abs(finalContent.length - d.ai_generated_content.length)]
        );
      }

      // ── ACTUALLY SEND THE REPLY ─────────────────────────────
      //
      // This endpoint previously updated draft_replies, recorded the
      // learning signal, marked the SLA as met — and then returned
      // without ever contacting the patient. Staff saw "approved", the
      // dashboard showed the SLA satisfied, and the patient received
      // nothing. Delivery was only implemented in a parallel n8n webhook.
      //
      // Sending is now part of approval, and the SLA is only marked once
      // the message has actually left the building.
      const recipientRow = await db.query(`
        SELECT p.id AS patient_id, p.phone, p.email, p.tenant_id, c.channel
        FROM cases c
        JOIN patients p ON c.patient_id = p.id
        WHERE c.id = $1
      `, [d.case_id]);

      const patient = recipientRow.rows[0];
      if (!patient) {
        logger.error('Draft approved but case has no patient record', {
          draft_id: req.params.id, case_id: d.case_id,
        });
        return res.status(409).json({
          error: 'Cannot send: no patient record is linked to this case.',
        });
      }

      const preferEmail = String(patient.channel || '').toLowerCase().includes('email');
      const recipient = preferEmail
        ? (patient.email || patient.phone)
        : (patient.phone || patient.email);

      if (!recipient) {
        logger.error('Draft approved but patient has no contact address', {
          draft_id: req.params.id, case_id: d.case_id,
        });
        return res.status(409).json({
          error: 'Cannot send: this patient has no phone number or email address on record.',
        });
      }

      const { sendApprovedDraft } = require('../autonomy/auto_send');
      const sendResult = await sendApprovedDraft(db, {
        caseId:            d.case_id,
        draftReplyId:      req.params.id,
        draftContent:      finalContent,
        patientId:         patient.patient_id,
        tenantId:          patient.tenant_id || req.user?.tenant_id || 'default',
        recipient,
        approvedByStaffId: approvedBy,
      });

      if (!sendResult.success) {
        // Roll the draft back to PENDING so it stays in the staff queue.
        // Leaving it APPROVED would hide an undelivered reply forever.
        await db.query(
          "UPDATE draft_replies SET status = 'PENDING' WHERE id = $1",
          [req.params.id]
        ).catch(() => {});

        logger.error('Draft approved but delivery failed — returned to queue', {
          draft_id: req.params.id,
          case_id: d.case_id,
          error: sendResult.error,
        });

        await db.query(
          'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
          ['draft_send_failed', approvedBy || 'unknown', 'STAFF', d.case_id,
            JSON.stringify({ draft_id: req.params.id, error: sendResult.error })]
        ).catch(() => {});

        return res.status(502).json({
          error: 'The reply could not be delivered and has been returned to the queue.',
          reason: sendResult.error,
          delivered: false,
        });
      }

      // Mark first response SLA — only now that the patient has it.
      await db.query(
        'UPDATE cases SET first_response_at = COALESCE(first_response_at, NOW()), updated_at = NOW() WHERE id = $1',
        [d.case_id]
      );

      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['draft_approved_and_sent', approvedBy || 'unknown', 'STAFF', d.case_id,
          JSON.stringify({
            draft_id: req.params.id,
            was_edited: wasEdited,
            channel: sendResult.channel,
            message_id: sendResult.message_id,
          })]
      );

      res.json({
        success: true,
        delivered: true,
        channel: sendResult.channel,
        message_id: sendResult.message_id,
        was_edited: wasEdited,
        final_content: finalContent,
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── REJECT DRAFT ───────────────────────────────────────────
  router.post('/drafts/:id/reject', authenticate, authorise('drafts:reject'), async (req, res) => {
    const { reason } = req.body;
    if (!db) {
      const r = demo.rejectDraft(req.params.id, { reason, actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    try {
      const draft = await db.query('SELECT case_id FROM draft_replies WHERE id = $1', [req.params.id]);
      if (draft.rows.length === 0) return res.status(404).json({ error: 'Draft not found' });

      await db.query("UPDATE draft_replies SET status='REJECTED' WHERE id=$1", [req.params.id]);
      await db.query(
        'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
        ['draft_rejected', req.user?.id || 'unknown', 'STAFF', draft.rows[0].case_id,
          JSON.stringify({ draft_id: req.params.id, reason: reason || '' })]
      );

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── LIST PAYMENTS ──────────────────────────────────────────
  router.get('/payments', authenticate, authorise('payments:read'), async (req, res) => {
    if (!db) return res.json(require('../mock_data').PAYMENTS);
    try {
      const result = await db.query(`
        SELECT py.*, p.name, p.country, p.email
        FROM payments py
        JOIN cases c ON py.case_id = c.id
        JOIN patients p ON c.patient_id = p.id
        ORDER BY py.detected_at DESC
        LIMIT 100
      `);
      res.json(result.rows);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── VERIFY PAYMENT ─────────────────────────────────────────
  router.post('/payments/:id/verify', authenticate, authorise('payments:verify'), async (req, res) => {
    if (!db) {
      const r = demo.verifyPayment(req.params.id, { actor: req.user?.name || 'Demo User' });
      return res.status(r.status).json(r.body);
    }

    try {
      await db.query(
        "UPDATE payments SET status='VERIFIED', verified_at=NOW(), verified_by=$1 WHERE id=$2",
        [req.user?.id || null, req.params.id]
      );

      const payment = await db.query('SELECT case_id, amount, currency FROM payments WHERE id=$1', [req.params.id]);
      if (payment.rows.length > 0) {
        const { case_id, amount, currency } = payment.rows[0];
        await db.query(
          "UPDATE cases SET status='payment_received', payment_status='verified', updated_at=NOW() WHERE id=$1",
          [case_id]
        );
        await db.query(
          'INSERT INTO audit_logs (action_type, actor, actor_type, case_id, details) VALUES ($1,$2,$3,$4,$5)',
          ['payment_verified', req.user?.id || 'accounts', 'STAFF', case_id,
            JSON.stringify({ payment_id: req.params.id, amount, currency })]
        );
      }

      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── RECORD PAYMENT (manual entry) ─────────────────────────
  router.post('/payments', authenticate, authorise('payments:verify'), async (req, res) => {
    const { case_id, amount, currency, transaction_ref, payment_method, receipt_url } = req.body;
    if (!case_id || !amount) return res.status(400).json({ error: 'case_id and amount are required' });
    if (!db) {
      const r = demo.recordPayment({ case_id, amount, currency, transaction_ref, payment_method });
      return res.status(r.status).json(r.body);
    }

    try {
      const result = await db.query(
        `INSERT INTO payments (case_id, amount, currency, transaction_ref, payment_method, receipt_url, status)
         VALUES ($1,$2,$3,$4,$5,$6,'DETECTED') RETURNING id`,
        [case_id, amount, currency || 'INR', transaction_ref, payment_method, receipt_url]
      );
      res.json({ success: true, id: result.rows[0].id });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
