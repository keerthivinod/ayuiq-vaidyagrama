/**
 * AyuIQ — Notification Service
 * Email and WhatsApp sending integration
 */

const express = require('express');
const router = express.Router();
const { authenticate, authorise } = require('../middleware/auth');
const { config } = require('../config');
const { logger } = require('../utils/logger');

module.exports = function (db) {

  // ═══════════════════════════════════════════════════════════=
  // EMAIL SENDING
  // ═══════════════════════════════════════════════════════════=

  // Send email
  router.post('/email', authenticate, authorise('notifications:write'), async (req, res) => {
    const { to_email, to_name, subject, body, template_name, case_id } = req.body;

    if (!to_email || !subject || !body) {
      return res.status(400).json({ error: 'to_email, subject, and body are required' });
    }

    // In mock mode, just log
    if (!config.email.smtp_host && !config.email.gmail_refresh_token) {
      logger.info('Email (mock)', { to_email, subject });
      return res.json({ success: true, mock: true });
    }

    try {
      const nodemailer = require('nodemailer');
      
      let transporter;
      if (config.email.provider === 'gmail') {
        transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            type: 'OAuth2',
            user: config.hospital.email_from,
            clientId: config.email.gmail_client_id,
            clientSecret: config.email.gmail_client_secret,
            refreshToken: config.email.gmail_refresh_token
          }
        });
      } else {
        transporter = nodemailer.createTransport({
          host: config.email.smtp_host,
          port: config.email.smtp_port,
          secure: config.email.smtp_secure,
          auth: {
            user: config.email.smtp_user,
            pass: config.email.smtp_pass
          }
        });
      }

      const info = await transporter.sendMail({
        from: `"${config.hospital.email_from_name}" <${config.hospital.email_from}>`,
        to: to_email,
        subject: subject,
        text: body,
        html: body
      });

      logger.info('Email sent', { to_email, messageId: info.messageId });

      // Log to email queue if db
      if (db) {
        await db.query(
          `INSERT INTO email_queue (case_id, to_email, to_name, subject, body, template_name, status, sent_at)
           VALUES ($1,$2,$3,$4,$5,$6,'sent',NOW())`,
          [case_id, to_email, to_name, subject, body, template_name]
        );
      }

      res.json({ success: true, messageId: info.messageId });
    } catch (err) {
      logger.error('Email send failed', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // Send email from template
  router.post('/email/template', authenticate, authorise('notifications:write'), async (req, res) => {
    const { template_name, case_id, to_email, to_name, ...variables } = req.body;

    if (!template_name || !to_email) {
      return res.status(400).json({ error: 'template_name and to_email are required' });
    }

    // Get template content
    const templates = {
      'booking_confirmation': {
        subject: 'Booking Confirmed - Vaidyagrama',
        body: `Dear {{name}},

Your booking at Vaidyagrama has been confirmed!

Check-in Date: {{check_in_date}}
Check-out Date: {{check_out_date}}
Room Number: {{room_number}}

Please find attached the pre-arrival instructions.

Warm regards,
Vaidyagrama Admissions Team`
      },
      'pre_arrival': {
        subject: 'Pre-Arrival Information - Vaidyagrama',
        body: `Dear {{name}},

We are looking forward to welcoming you to Vaidyagrama!

Please find below important pre-arrival information:

📋 DOCUMENTS TO BRING:
- Valid ID (Passport/Aadhar)
- Medical reports
- Current medications

🍃 WHAT TO BRING:
- Comfortable cotton clothes
- Personal toiletries
- Any specific medicines you are taking

🚗 TRAVEL:
- Airport pickup will be arranged
- Coimbatore Airport (CJB) is the nearest

If you have any questions, please don't hesitate to contact us.

Warm regards,
Vaidyagrama Admissions Team`
      },
      'consultation_confirmation': {
        subject: 'Consultation Confirmed - Vaidyagrama',
        body: `Dear {{name}},

Your consultation has been scheduled.

Date: {{consultation_date}}
Time: {{consultation_time}}
Platform: {{platform}}

Meeting Link: {{meeting_link}}

Please join 5 minutes before the scheduled time.

Warm regards,
Vaidyagrama Admissions Team`
      },
      'taxi_confirmation': {
        subject: 'Taxi Details - Vaidyagrama',
        body: `Dear {{name}},

Your airport pickup has been arranged!

Pickup Details:
- Driver: {{driver_name}}
- Contact: {{driver_phone}}
- Vehicle: {{vehicle_type}}
- Arrival Time: {{arrival_time}}

Flight: {{flight_number}}

Please contact the driver 30 minutes before your estimated arrival.

Warm regards,
Vaidyagrama Admissions Team`
      },
      'discharge': {
        subject: 'Discharge Summary - Vaidyagrama',
        body: `Dear {{name}},

Thank you for choosing Vaidyagrama for your healing journey.

We hope you leave feeling renewed and refreshed. 

Please find attached your discharge summary with:
- Treatment overview
- Dietary recommendations
- Follow-up care instructions

Our team will reach out in 7 days to check on your progress.

Warm regards,
Vaidyagrama Team`
      }
    };

    const template = templates[template_name];
    if (!template) {
      return res.status(400).json({ error: 'Template not found' });
    }

    // Replace variables
    let body = template.body;
    let subject = template.subject;
    for (const [key, value] of Object.entries(variables)) {
      body = body.replace(new RegExp(`{{${key}}}`, 'g'), value);
      subject = subject.replace(new RegExp(`{{${key}}}`, 'g'), value);
    }

    // Send email directly using nodemailer
    if (!config.email.smtp_host && !config.email.gmail_refresh_token) {
      logger.info('Email (mock)', { to_email, subject });
      return res.json({ success: true, mock: true });
    }

    try {
      const nodemailer = require('nodemailer');
      let transporter;
      if (config.email.provider === 'gmail') {
        transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            type: 'OAuth2',
            user: config.hospital.email_from,
            clientId: config.email.gmail_client_id,
            clientSecret: config.email.gmail_client_secret,
            refreshToken: config.email.gmail_refresh_token
          }
        });
      } else {
        transporter = nodemailer.createTransport({
          host: config.email.smtp_host,
          port: config.email.smtp_port,
          secure: config.email.smtp_secure,
          auth: {
            user: config.email.smtp_user,
            pass: config.email.smtp_pass
          }
        });
      }

      const info = await transporter.sendMail({
        from: `"${config.hospital.email_from_name}" <${config.hospital.email_from}>`,
        to: to_email,
        subject: subject,
        text: body,
        html: body
      });

      logger.info('Email sent', { to_email, messageId: info.messageId });
      res.json({ success: true, messageId: info.messageId });
    } catch (err) {
      logger.error('Email send failed', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // WHATSAPP SENDING
  // ═══════════════════════════════════════════════════════════=

  router.post('/whatsapp', authenticate, authorise('notifications:write'), async (req, res) => {
    const { to_phone, message, case_id } = req.body;

    if (!to_phone || !message) {
      return res.status(400).json({ error: 'to_phone and message are required' });
    }

    if (!config.whatsapp.enabled || !config.whatsapp.phone_number_id) {
      logger.info('WhatsApp (mock)', { to_phone, message: message.substring(0, 50) });
      return res.json({ success: true, mock: true });
    }

    try {
      const response = await fetch(`${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.whatsapp.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: to_phone,
          type: 'text',
          text: { body: message }
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error?.message || 'WhatsApp API error');
      }

      logger.info('WhatsApp sent', { to_phone, wamid: data.messages?.[0]?.id });

      res.json({ success: true, wamid: data.messages?.[0]?.id });
    } catch (err) {
      logger.error('WhatsApp send failed', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // Send WhatsApp from template
  router.post('/whatsapp/template', authenticate, authorise('notifications:write'), async (req, res) => {
    const { template_name, to_phone, ...variables } = req.body;

    if (!template_name || !to_phone) {
      return res.status(400).json({ error: 'template_name and to_phone are required' });
    }

    const templates = {
      'booking_confirmation': `✅ *Booking Confirmed*

Dear {{name}},

Your stay at Vaidyagrama is confirmed!

📅 Check-in: {{check_in_date}}
📅 Check-out: {{check_out_date}}
🛏️ Room: {{room_number}}

See you soon!`,
      'consultation_reminder': `📱 *Consultation Reminder*

Hi {{name}},

Your consultation is scheduled for:
📅 {{consultation_date}}
🕐 {{consultation_time}}

Join here: {{meeting_link}}

See you soon!`,
      'taxi_arrival': `🚗 *Airport Pickup*

Hi {{name}},

Your driver is on the way!

👤 Driver: {{driver_name}}
📱 Phone: {{driver_phone}}
🕐 ETA: {{arrival_time}}

Safe travels!`
    };

    const template = templates[template_name];
    if (!template) {
      return res.status(400).json({ error: 'Template not found' });
    }

    // Replace variables
    let message = template;
    for (const [key, value] of Object.entries(variables)) {
      message = message.replace(new RegExp(`{{${key}}}`, 'g'), value);
    }

    // Send WhatsApp directly
    if (!config.whatsapp.enabled || !config.whatsapp.phone_number_id) {
      logger.info('WhatsApp (mock)', { to_phone, message: message.substring(0, 50) });
      return res.json({ success: true, mock: true });
    }

    try {
      const response = await fetch(`${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${config.whatsapp.access_token}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: to_phone,
          type: 'text',
          text: { body: message }
        })
      });

      const data = await response.json();
      if (!response.ok) throw new Error(data.error?.message || 'WhatsApp API error');
      
      logger.info('WhatsApp sent', { to_phone, wamid: data.messages?.[0]?.id });
      res.json({ success: true, wamid: data.messages?.[0]?.id });
    } catch (err) {
      logger.error('WhatsApp send failed', { error: err.message });
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // NOTIFICATION QUEUE
  // ═══════════════════════════════════════════════════════════=

  // Get email queue
  router.get('/queue/email', authenticate, authorise('notifications:read'), async (req, res) => {
    const { status, limit = 50 } = req.query;
    
    if (!db) return res.json([]);

    let query = 'SELECT * FROM email_queue WHERE 1=1';
    const params = [];
    let idx = 1;

    if (status) { query += ` AND status = $${idx++}`; params.push(status); }

    query += ' ORDER BY created_at DESC LIMIT $${idx++}';
    params.push(parseInt(limit));

    try {
      const result = await db.query(query, params);
      res.json(result.rows);
    } catch (err) { res.status(500).json({ error: err.message }); }
  });

  // Retry failed email
  router.post('/queue/email/:id/retry', authenticate, authorise('notifications:write'), async (req, res) => {
    if (!db) return res.json({ success: true });

    try {
      const result = await db.query('SELECT * FROM email_queue WHERE id = $1', [req.params.id]);
      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Email not found' });
      }

      const email = result.rows[0];
      
      // Send email using nodemailer directly (same code as POST /email endpoint)
      if (!config.email.smtp_host && !config.email.gmail_refresh_token) {
        logger.info('Email retry (mock)', { to_email: email.to_email });
        return res.json({ success: true, mock: true });
      }

      const nodemailer = require('nodemailer');
      let transporter;
      if (config.email.provider === 'gmail') {
        transporter = nodemailer.createTransport({
          service: 'gmail',
          auth: {
            type: 'OAuth2',
            user: config.hospital.email_from,
            clientId: config.email.gmail_client_id,
            clientSecret: config.email.gmail_client_secret,
            refreshToken: config.email.gmail_refresh_token
          }
        });
      } else {
        transporter = nodemailer.createTransport({
          host: config.email.smtp_host,
          port: config.email.smtp_port,
          secure: config.email.smtp_secure,
          auth: { user: config.email.smtp_user, pass: config.email.smtp_pass }
        });
      }

      await transporter.sendMail({
        from: `"${config.hospital.email_from_name}" <${config.hospital.email_from}>`,
        to: email.to_email,
        subject: email.subject,
        text: email.body,
        html: email.body
      });

      await db.query("UPDATE email_queue SET status='sent', sent_at=NOW() WHERE id=$1", [req.params.id]);
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ═══════════════════════════════════════════════════════════=
  // BULK NOTIFICATIONS
  // ═══════════════════════════════════════════════════════════=

  // Notify next day admissions
  router.post('/notify/admissions', authenticate, authorise('admin'), async (req, res) => {
    if (!db) return res.json({ sent_count: 0 });

    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().split('T')[0];

    try {
      const result = await db.query(`
        SELECT p.name, p.phone, c.id as case_id, c.room_number, c.arrival_request_date
        FROM cases c
        JOIN patients p ON c.patient_id = p.id
        WHERE c.status = 'booking_confirmed' AND c.arrival_request_date = $1
      `, [tomorrowStr]);

      let sent = 0;
      for (const row of result.rows) {
        try {
          await fetch(`${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${config.whatsapp.access_token}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: row.phone,
              type: 'template',
              template: {
                name: 'admission_reminder',
                components: [
                  {
                    type: 'body',
                    parameters: [
                      { type: 'text', parameter_name: 'name', text: row.name },
                      { type: 'text', parameter_name: 'room', text: row.room_number }
                    ]
                  }
                ]
              }
            })
          });
          sent++;
        } catch (e) {
          logger.error('Notification failed', { case_id: row.case_id, error: e.message });
        }
      }

      res.json({ sent_count: sent, date: tomorrowStr });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};