/**
 * AyuIQ — Outreach: delivering a note
 *
 * Email goes through the hospital's own mail account (the transport shared
 * with autonomy/auto_send.js), with an unsubscribe link in the footer and
 * the List-Unsubscribe headers mail providers use for their own button.
 *
 * WhatsApp follows Meta's rule for business-initiated messages: outside
 * the 24 hours after the person last wrote to us, only a pre-approved
 * template may be sent. WHATSAPP_OUTREACH_TEMPLATE names that template; it
 * is expected to take the recipient's first name as its one parameter.
 * The full note we composed is still what staff review and what is kept
 * on record.
 *
 * In demo mode nothing leaves the building: the result is 'simulated' and
 * the screen says so.
 */

'use strict';

const { config } = require('../config');
const { logger } = require('../utils/logger');
const { unsubscribeUrl } = require('./unsubscribe');
const { firstName } = require('./compose');

const SESSION_MS = 24 * 60 * 60 * 1000;

function whatsappTemplate() {
  return process.env.WHATSAPP_OUTREACH_TEMPLATE || null;
}

function emailReady() {
  return Boolean(config.email.smtp_host || config.email.gmail_refresh_token);
}

function whatsappReady() {
  return Boolean(config.whatsapp.enabled && config.whatsapp.access_token && config.whatsapp.phone_number_id);
}

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function sendEmail({ contact, subject, body }) {
  const { createMailTransport } = require('../autonomy/auto_send');
  const link = unsubscribeUrl(contact.id, contact.tenant_id || 'default');
  const footer = `—\nYou are receiving this because you were in touch with vaidyagrama. To stop these notes: ${link}`;
  const html = `<p>${escapeHtml(body).replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br>')}</p>`
    + `<p style="color:#888;font-size:12px">You are receiving this because you were in touch with vaidyagrama. `
    + `<a href="${escapeHtml(link)}">Stop these notes</a></p>`;

  const info = await createMailTransport().sendMail({
    from: `"${config.hospital.email_from_name}" <${config.hospital.email_from}>`,
    to: contact.email,
    subject,
    text: `${body}\n\n${footer}`,
    html,
    headers: {
      'List-Unsubscribe': `<${link}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  });
  return { provider_message_id: info?.messageId || null };
}

async function sendWhatsApp({ contact, body }) {
  const inSession = contact.last_reply_at && Date.now() - new Date(contact.last_reply_at).getTime() < SESSION_MS;
  const template = whatsappTemplate();
  const payload = inSession || !template
    ? { type: 'text', text: { body } }
    : {
        type: 'template',
        template: {
          name: template,
          language: { code: process.env.WHATSAPP_OUTREACH_TEMPLATE_LANG || 'en' },
          components: [{ type: 'body', parameters: [{ type: 'text', text: firstName(contact.name) || 'friend' }] }],
        },
      };

  const response = await fetch(`${config.whatsapp.api_url}/${config.whatsapp.phone_number_id}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.whatsapp.access_token}` },
    body: JSON.stringify({ messaging_product: 'whatsapp', to: contact.phone.replace(/^\+/, ''), ...payload }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || response.statusText);
  return { provider_message_id: data.messages?.[0]?.id || null };
}

/**
 * @param {{ simulate: boolean }} options  simulate = demo mode
 */
function createSender({ simulate }) {
  return {
    ready(channel) {
      if (simulate) return true;
      return channel === 'whatsapp' ? whatsappReady() : emailReady();
    },

    /** @returns {Promise<{status: 'sent'|'simulated'|'failed', provider_message_id?: string, error?: string}>} */
    async send({ channel, contact, subject, body }) {
      if (simulate) return { status: 'simulated' };
      try {
        if (channel === 'whatsapp') {
          if (!whatsappReady()) return { status: 'failed', error: 'WhatsApp is not configured' };
          return { status: 'sent', ...(await sendWhatsApp({ contact, body })) };
        }
        if (!emailReady()) return { status: 'failed', error: 'Email is not configured' };
        return { status: 'sent', ...(await sendEmail({ contact, subject, body })) };
      } catch (err) {
        logger.error('Outreach delivery failed', { channel, contact_id: contact.id, error: err.message });
        return { status: 'failed', error: err.message };
      }
    },
  };
}

module.exports = { createSender, whatsappTemplate };
