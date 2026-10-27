/**
 * AyuIQ — The AI team, for the Live Agent Console's picture
 *
 * Mounted inside routes/agent.js, so these live under /agent:
 *   GET  /agent/team            what each helper is called (any signed-in user)
 *   PUT  /agent/team            rename / recolour helpers (hospital admins)
 *   GET  /agent/outreach-room   the outreach agent's live state, as drawn
 */

'use strict';

const express = require('express');
const { authenticate, authorise } = require('../middleware/auth');
const { logger } = require('../utils/logger');
const { loadTeam, saveTeam } = require('../agent_team/config');
const { buildRoomState, groupContacts, topLikely } = require('../agent_team/outreach_room');
const { engineFor } = require('../outreach');
const { startOfHouseDay } = require('../outreach/engine');

const MAX_REPLIES_READ = 30;

// Every contact counted, not a capped list: one row per group the picture
// tells apart, with a head count and how many were sent a note today.
const CONTACT_GROUPS_SQL = `
  SELECT track, stage, step_index, country, timezone,
         COUNT(*)::int AS people,
         COUNT(*) FILTER (WHERE last_contacted_at >= $2)::int AS sent_today
    FROM outreach_contacts
   WHERE tenant_id = $1
   GROUP BY track, stage, step_index, country, timezone`;

const LIKELY_SQL = `
  SELECT name, country, likelihood, likelihood_band, likelihood_label
    FROM outreach_contacts
   WHERE tenant_id = $1 AND track = 'prospect' AND stage <> 'opted_out' AND likelihood IS NOT NULL
   ORDER BY likelihood DESC
   LIMIT 3`;

function tenantOf(req) {
  return (req.user && req.user.tenant_id) || 'default';
}

function actorOf(req) {
  return (req.user && (req.user.name || req.user.email)) || 'Staff';
}

/** The same storage the outreach routes use, for the same tenant. */
function outreachRepo(db, tenantId) {
  return db
    ? require('../outreach/repo_sql').createSqlRepo(db, tenantId)
    : require('../outreach/repo_demo');
}

/** Grouped contacts and the likeliest prospects, from SQL or the demo store. */
async function contactFacts(db, tenantId, since) {
  if (!db) {
    const contacts = await require('../outreach/repo_demo').listContacts({});
    return { groups: groupContacts(contacts, since), likely: topLikely(contacts) };
  }
  const [groups, likely] = await Promise.all([
    db.query(CONTACT_GROUPS_SQL, [tenantId, since.toISOString()]),
    db.query(LIKELY_SQL, [tenantId]),
  ]);
  return { groups: groups.rows, likely: likely.rows };
}

function handle(label, fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      logger.error(`${label} failed`, { error: err.message });
      res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
    }
  };
}

module.exports = function agentTeamRoutes(db) {
  const router = express.Router();

  router.get('/team', authenticate, handle('Loading the AI team', async (req, res) => {
    res.json(await loadTeam(db, tenantOf(req)));
  }));

  router.put('/team', authenticate, authorise('admin:write'), handle('Saving the AI team', async (req, res) => {
    const team = await saveTeam(db, tenantOf(req), req.body, actorOf(req));
    logger.info('AI team names updated', { tenant_id: tenantOf(req), by: actorOf(req) });
    res.json({ success: true, team });
  }));

  router.get('/outreach-room', authenticate, authorise('outreach:read'), handle('Drawing the outreach room', async (req, res) => {
    const tenantId = tenantOf(req);
    const now = new Date();
    const [overview, facts, replies] = await Promise.all([
      engineFor(db, tenantId).overview(),
      contactFacts(db, tenantId, startOfHouseDay(now)),
      outreachRepo(db, tenantId).listRecentReplies(MAX_REPLIES_READ),
    ]);
    res.json(buildRoomState({ overview, ...facts, replies, now, demo: !db }));
  }));

  return router;
};
