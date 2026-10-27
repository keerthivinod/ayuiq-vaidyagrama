/**
 * AyuIQ — Outreach: one-click unsubscribe links
 *
 * Every outreach email carries a link that stops all further notes, with
 * no sign-in and no "are you sure". Gmail and Yahoo require it of bulk
 * senders (RFC 8058 one-click), and the law requires it almost everywhere
 * the house's guests live.
 *
 * The link carries the contact id and an HMAC of it, so a stranger cannot
 * unsubscribe someone else by guessing ids — and the server keeps no
 * table of tokens to leak.
 */

'use strict';

const crypto = require('crypto');
const { config } = require('../config');
const { logger } = require('../utils/logger');

let ephemeralSecret = null;

function secret() {
  const configured = process.env.OUTREACH_UNSUBSCRIBE_SECRET || config.auth.jwt_secret;
  if (configured) return configured;
  // Demo / development only: links stop working when the process restarts.
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32).toString('hex');
    logger.warn('Outreach unsubscribe links use a per-process secret — set JWT_SECRET or OUTREACH_UNSUBSCRIBE_SECRET');
  }
  return ephemeralSecret;
}

function tokenFor(contactId, tenantId = 'default') {
  return crypto.createHmac('sha256', secret()).update(`unsubscribe:${tenantId}:${contactId}`).digest('base64url').slice(0, 32);
}

function verifyToken(contactId, token, tenantId = 'default') {
  if (!contactId || typeof token !== 'string') return false;
  const expected = Buffer.from(tokenFor(String(contactId), String(tenantId)));
  const given = Buffer.from(token);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

function unsubscribeUrl(contactId, tenantId = 'default') {
  const base = String(config.app.url || '').replace(/\/$/, '');
  return `${base}/api/${config.app.api_version}/outreach/unsubscribe?c=${encodeURIComponent(contactId)}`
    + `&n=${encodeURIComponent(tenantId)}&t=${tokenFor(contactId, tenantId)}`;
}

module.exports = { tokenFor, verifyToken, unsubscribeUrl };
