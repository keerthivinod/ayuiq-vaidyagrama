/**
 * AyuIQ — Outreach & after-care
 *
 * Entry point. Picks the storage for the mode the server is in — the demo
 * store when there is no database, PostgreSQL otherwise — and hands back
 * one engine per database.
 *
 *   engineFor(db)                -> the engine (see engine.js)
 *   runOutreachCycle(db)         -> the scheduled daily round
 *   onInboundMessage(db, params) -> called by channels/index.js for every
 *                                   inbound message; null if the sender is
 *                                   not an outreach contact
 */

'use strict';

const { createEngine } = require('./engine');
const { createSender, whatsappTemplate } = require('./sender');
const { logger } = require('../utils/logger');

// One engine per database and tenant.
const engines = new WeakMap();
let demoEngine = null;

function engineFor(db, tenantId = 'default') {
  if (!db) {
    if (!demoEngine) {
      demoEngine = createEngine({
        repo: require('./repo_demo'),
        sender: createSender({ simulate: true }),
        // The demo shows the template path as available, so WhatsApp
        // contacts who opted in are not all held for want of one.
        whatsappTemplateReady: () => true,
      });
    }
    return demoEngine;
  }
  if (!engines.has(db)) engines.set(db, new Map());
  const byTenant = engines.get(db);
  if (!byTenant.has(tenantId)) {
    const { createSqlRepo } = require('./repo_sql');
    byTenant.set(tenantId, createEngine({
      repo: createSqlRepo(db, tenantId),
      sender: createSender({ simulate: false }),
      whatsappTemplateReady: () => Boolean(whatsappTemplate()),
    }));
  }
  return byTenant.get(tenantId);
}

/** Every tenant gets its own round, its own limits and its own patients. */
async function tenantIds(db) {
  if (!db) return ['default'];
  try {
    const { rows } = await db.query('SELECT id FROM tenants');
    return rows.length ? rows.map((r) => r.id) : ['default'];
  } catch {
    return ['default'];
  }
}

async function runOutreachCycle(db) {
  const summaries = {};
  for (const tenantId of await tenantIds(db)) {
    try {
      const summary = await engineFor(db, tenantId).runCycle();
      summaries[tenantId] = summary;
      if (!summary.busy && (summary.queued_for_review || summary.sent || summary.enrolled)) {
        logger.info('Outreach round complete', { tenant_id: tenantId, ...summary });
      }
    } catch (err) {
      // One tenant's failure must not stop the others' after-care.
      logger.error('Outreach round failed', { tenant_id: tenantId, error: err.message });
    }
  }
  return summaries;
}

async function onInboundMessage(db, { sender_id, channel, content, case_id, tenant_id = 'default' }) {
  try {
    const isEmail = String(sender_id || '').includes('@');
    return await engineFor(db, tenant_id).onInbound({
      email: isEmail ? sender_id : null,
      phone: isEmail ? null : sender_id,
      text: content,
      channel: channel === 'whatsapp' ? 'whatsapp' : channel === 'email' ? 'email' : null,
      case_id,
    });
  } catch (err) {
    // Outreach bookkeeping must never stop a patient's message from being
    // answered through the normal path.
    logger.error('Outreach inbound check failed', { error: err.message, channel });
    return null;
  }
}

module.exports = { engineFor, runOutreachCycle, onInboundMessage };
