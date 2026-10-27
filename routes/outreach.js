/**
 * AyuIQ — Outreach & after-care routes
 *
 * Staff routes (signed in):
 *   GET    /outreach/overview              today's pacing, counts, channel readiness
 *   GET    /outreach/queue                 notes waiting for a person to approve
 *   GET    /outreach/replies               recent replies, with how each was read
 *   GET    /outreach/contacts              everyone (?stage, ?track, ?search)
 *   GET    /outreach/contacts/:id          one person and every note to and from them
 *   POST   /outreach/import                add contacts from CSV text or rows
 *   POST   /outreach/run                   run today's round now
 *   POST   /outreach/messages/:id/send     approve (optionally edited) and send
 *   POST   /outreach/messages/:id/skip     do not send this note; move to the next
 *   POST   /outreach/contacts/:id/reply    record a reply that arrived elsewhere
 *   POST   /outreach/contacts/:id/pause | resume | opt-out
 *   PATCH  /outreach/settings              mode, daily limits, sending window
 *
 * Public (no sign-in — it is in the email footer):
 *   GET|POST /outreach/unsubscribe?c=&t=   one-click unsubscribe
 */

'use strict';

const express = require('express');
const { authenticate, authorise } = require('../middleware/auth');
const { engineFor } = require('../outreach');
const { rowsFromCsv, SOURCE_KINDS } = require('../outreach/contacts');
const { applySettingsPatch } = require('../outreach/pacing');
const { verifyToken } = require('../outreach/unsubscribe');
const { zoneFor } = require('../outreach/timezones');
const { isWithinWindow } = require('../outreach/cadence');
const { logger } = require('../utils/logger');

const MAX_CSV_BYTES = 512 * 1024;
const MAX_REPLY_CHARS = 5000;

/** Contacts as the console sees them: no identifier hashes. */
function present(contact) {
  if (!contact) return contact;
  const { identifier_hashes, ...rest } = contact;
  return rest;
}

function actorOf(req) {
  return req.user?.name || req.user?.email || 'Staff';
}

function repoFor(db, tenantId) {
  return db ? require('../outreach/repo_sql').createSqlRepo(db, tenantId) : require('../outreach/repo_demo');
}

function tenantOf(req) {
  return req.user?.tenant_id || 'default';
}

/** Wraps a handler so a thrown error is logged and answered once. */
function handle(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      logger.error('Outreach route failed', { path: req.path, error: err.message });
      res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
    }
  };
}

/** Engine results carry { error, status } on refusal. */
function reply(res, result) {
  if (result?.error) return res.status(result.status || 400).json({ error: result.error });
  return res.json({ success: true, ...result });
}

module.exports = function (db) {
  const router = express.Router();
  const read = [authenticate, authorise('outreach:read'), scope];
  const write = [authenticate, authorise('outreach:write'), scope];

  // Every request works inside the signed-in user's own tenant.
  function scope(req, res, next) {
    res.locals.engine = engineFor(db, tenantOf(req));
    res.locals.repo = repoFor(db, tenantOf(req));
    next();
  }

  router.get('/overview', ...read, handle(async (req, res) => {
    // `demo` lets the console say plainly that nothing is really sent.
    res.json({ ...(await res.locals.engine.overview()), demo: !db });
  }));

  router.get('/queue', ...read, handle(async (req, res) => {
    const [rows, settings] = await Promise.all([res.locals.repo.listPendingReview(), res.locals.repo.getSettings()]);
    const now = new Date();
    // Their clock, not ours. The agent queued the note inside their
    // daytime, but a person may approve it hours later — so the card says
    // when it would actually land.
    res.json(rows.map((m) => ({
      ...m,
      contact: present(m.contact),
      local_time: new Intl.DateTimeFormat('en-GB', {
        timeZone: zoneFor(m.contact), weekday: 'short', hour: '2-digit', minute: '2-digit',
      }).format(now),
      in_window: isWithinWindow(now, m.contact, settings),
    })));
  }));

  router.get('/replies', ...read, handle(async (req, res) => {
    const rows = await res.locals.repo.listRecentReplies(60);
    res.json(rows.map((m) => ({ ...m, contact: present(m.contact) })));
  }));

  router.get('/contacts', ...read, handle(async (req, res) => {
    const { stage, track, search } = req.query;
    const contacts = await res.locals.repo.listContacts({
      stage: typeof stage === 'string' && stage ? stage : undefined,
      track: ['prospect', 'post_discharge'].includes(track) ? track : undefined,
      search: typeof search === 'string' ? search.slice(0, 100) : undefined,
    });
    res.json(contacts.map(present));
  }));

  router.get('/contacts/:id', ...read, handle(async (req, res) => {
    const contact = await res.locals.repo.getContact(req.params.id);
    if (!contact) return res.status(404).json({ error: 'Contact not found' });
    res.json({ contact: present(contact), messages: await res.locals.repo.listMessages(contact.id) });
  }));

  router.post('/import', ...write, handle(async (req, res) => {
    const { csv, rows, source_kind, source, consent_confirmed } = req.body || {};
    if (consent_confirmed !== true) {
      return res.status(400).json({ error: 'Please confirm that everyone on this list has been in touch with vaidyagrama before, or agreed to hear from us.' });
    }
    if (source_kind && !SOURCE_KINDS.includes(source_kind)) {
      return res.status(400).json({ error: `source_kind must be one of: ${SOURCE_KINDS.join(', ')}` });
    }
    let input = rows;
    if (typeof csv === 'string') {
      if (Buffer.byteLength(csv) > MAX_CSV_BYTES) return res.status(413).json({ error: 'That file is too large — split it into smaller lists.' });
      input = rowsFromCsv(csv);
    }
    if (!Array.isArray(input) || !input.length) {
      return res.status(400).json({ error: 'No contacts found. The first line should be column names such as name, email, phone, country.' });
    }
    const summary = await res.locals.engine.importContacts(input, {
      source_kind, source: typeof source === 'string' ? source.slice(0, 120) : undefined, actor: actorOf(req),
    });
    res.json({ success: true, ...summary });
  }));

  router.post('/run', ...write, handle(async (req, res) => {
    res.json({ success: true, ...(await res.locals.engine.runCycle({ actor: actorOf(req) })) });
  }));

  router.post('/messages/:id/send', ...write, handle(async (req, res) => {
    const body = req.body?.body;
    if (body !== undefined && (typeof body !== 'string' || body.length > MAX_REPLY_CHARS)) {
      return res.status(400).json({ error: 'The note must be text, under 5,000 characters.' });
    }
    reply(res, await res.locals.engine.approveMessage(req.params.id, { body, actor: actorOf(req) }));
  }));

  router.post('/messages/:id/skip', ...write, handle(async (req, res) => {
    reply(res, await res.locals.engine.skipMessage(req.params.id, { actor: actorOf(req) }));
  }));

  router.post('/contacts/:id/reply', ...write, handle(async (req, res) => {
    const { text, channel } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_REPLY_CHARS) {
      return res.status(400).json({ error: 'Paste the reply they sent (up to 5,000 characters).' });
    }
    const result = await res.locals.engine.recordReply(req.params.id, text, {
      channel: ['email', 'whatsapp'].includes(channel) ? channel : null, actor: actorOf(req),
    });
    if (result.error) return reply(res, result);
    res.json({ success: true, contact: present(result.contact), analysis: result.analysis, routed: result.routed, case_id: result.case_id });
  }));

  router.post('/contacts/:id/pause', ...write, handle(async (req, res) => reply(res, await res.locals.engine.pause(req.params.id))));
  router.post('/contacts/:id/resume', ...write, handle(async (req, res) => reply(res, await res.locals.engine.resume(req.params.id))));
  router.post('/contacts/:id/opt-out', ...write, handle(async (req, res) => {
    reply(res, await res.locals.engine.optOut(req.params.id, { reason: 'staff', actor: actorOf(req) }));
  }));

  router.patch('/settings', authenticate, authorise('outreach:settings'), scope, handle(async (req, res) => {
    const { settings, error } = applySettingsPatch(await res.locals.repo.getSettings(), req.body || {});
    if (error) return res.status(400).json({ error });
    await res.locals.repo.saveSettings(settings);
    await res.locals.repo.audit({ action_type: 'outreach_settings', actor: actorOf(req), actor_type: 'STAFF', details: JSON.stringify(settings) });
    res.json({ success: true, settings });
  }));

  return router;
};

/**
 * The unsubscribe link from the email footer. No sign-in, by design.
 * GET shows a confirmation page; POST is the RFC 8058 one-click form that
 * mail providers call from their own "unsubscribe" button.
 */
module.exports.publicRouter = function (db) {
  const router = express.Router();

  function checked(req, res) {
    const contactId = String(req.query.c || '');
    const tenantId = String(req.query.n || 'default');
    if (verifyToken(contactId, String(req.query.t || ''), tenantId)) return { contactId, tenantId };
    res.status(400).type('html').send(page('This link is not valid', 'Please reply to any of our notes with the word "stop", & we shall not write again.'));
    return null;
  }

  // GET only asks. Mail security scanners and link previewers fetch every
  // link in an email; if GET acted, they would quietly unsubscribe real
  // patients — and a discharged patient would lose their welfare checks.
  router.get('/', handle(async (req, res) => {
    if (!checked(req, res)) return;
    res.type('html').send(page('Stop these notes?', 'Press the button below & we shall not write to you again.',
      '<form method="post"><button type="submit" style="font:inherit;padding:10px 18px;border-radius:8px;border:1px solid #6b7d5b;background:#6b7d5b;color:#fff;cursor:pointer">Yes, stop writing to me</button></form>'));
  }));

  // POST acts: the button above, and RFC 8058 one-click from the mail
  // provider's own "unsubscribe" control (List-Unsubscribe-Post).
  router.post('/', handle(async (req, res) => {
    const ok = checked(req, res);
    if (!ok) return;
    const result = await engineFor(db, ok.tenantId).optOut(ok.contactId, { reason: 'unsubscribe_link', actor: 'Recipient' });
    if (result.error && result.status !== 404) throw new Error(result.error);
    res.type('html').send(page('You will not hear from us again', 'We have taken you off our list, & we shall not write to you again. Take care.'));
  }));

  // Mounted at /outreach/unsubscribe, so its own rate limit covers only this.
  return router;
};

/** A static page. Every argument is a fixed string from this file — nothing from the request. */
function page(title, text, extra = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>vaidyagrama</title></head>
<body style="font-family:Georgia,serif;max-width:520px;margin:15vh auto;padding:0 20px;color:#2b2b2b;line-height:1.6">
<p style="font-size:13px;letter-spacing:2px;color:#6b7d5b">VAIDYAGRAMA</p><h1 style="font-weight:normal;font-size:24px">${title}</h1><p>${text}</p>${extra}
</body></html>`;
}
