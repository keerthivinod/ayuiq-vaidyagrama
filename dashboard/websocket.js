/**
 * AyuIQ — Real-Time WebSocket Server
 *
 * Pushes live events to the dashboard without polling.
 * Uses the 'ws' package (lightweight, no socket.io needed).
 *
 * Events pushed to dashboard:
 *   new_message     — patient message just arrived
 *   draft_ready     — AI draft generated, awaiting review
 *   auto_sent       — message auto-sent by AI
 *   case_updated    — case status changed
 *   sla_breach      — SLA exceeded
 *   new_pattern     — learning engine discovered a new pattern
 *
 * Clients authenticate via JWT query param:
 *   ws://host/ws?token=<jwt>
 *
 * Public API:
 *   createWebSocketServer(httpServer, db)  → wss
 *   broadcast(tenantId, event, data)       → void
 */

const { logger } = require('../utils/logger');

let _wss = null;
// Map: tenantId → Set of WebSocket clients
const tenantClients = new Map();

// ─────────────────────────────────────────────────────────────
// CREATE WEBSOCKET SERVER
// ─────────────────────────────────────────────────────────────

function createWebSocketServer(httpServer) {
  const WebSocket = require('ws');
  const jwt       = require('jsonwebtoken');
  const { config } = require('../config');

  const wss = new WebSocket.Server({ server: httpServer, path: '/ws' });
  _wss = wss;

  wss.on('connection', (ws, req) => {
    // Authenticate via ?token= query param
    const url    = new URL(req.url, 'http://localhost');
    const token  = url.searchParams.get('token');
    let user     = null;

    if (token && config.auth.jwt_secret) {
      try {
        user = jwt.verify(token, config.auth.jwt_secret);
      } catch {
        ws.close(1008, 'Invalid token');
        return;
      }
    }

    const tenantId = user?.tenant_id || 'default';

    // Register client
    if (!tenantClients.has(tenantId)) tenantClients.set(tenantId, new Set());
    tenantClients.get(tenantId).add(ws);

    logger.debug('WebSocket client connected', { tenant_id: tenantId, total: tenantClients.get(tenantId).size });

    // Send welcome + current stats
    sendToClient(ws, 'connected', { tenant_id: tenantId, server_time: new Date().toISOString() });

    ws.on('close', () => {
      tenantClients.get(tenantId)?.delete(ws);
      logger.debug('WebSocket client disconnected', { tenant_id: tenantId });
    });

    ws.on('error', () => {
      tenantClients.get(tenantId)?.delete(ws);
    });

    // Heartbeat pong
    ws.on('message', (msg) => {
      if (msg.toString() === 'ping') ws.send('pong');
    });
  });

  logger.info('WebSocket server started on /ws');
  return wss;
}

// ─────────────────────────────────────────────────────────────
// BROADCAST
// Send an event to all dashboard clients of a tenant.
// ─────────────────────────────────────────────────────────────

function broadcast(tenantId, event, data = {}) {
  const clients = tenantClients.get(tenantId);
  if (!clients || clients.size === 0) return;

  const payload = JSON.stringify({ event, data, ts: new Date().toISOString() });

  for (const ws of clients) {
    if (ws.readyState === 1) { // OPEN
      ws.send(payload, (err) => {
        if (err) clients.delete(ws);
      });
    } else {
      clients.delete(ws);
    }
  }
}

function sendToClient(ws, event, data) {
  if (ws.readyState === 1) {
    ws.send(JSON.stringify({ event, data, ts: new Date().toISOString() }));
  }
}

// ─────────────────────────────────────────────────────────────
// CONVENIENCE BROADCAST HELPERS
// Called from various parts of the app.
// ─────────────────────────────────────────────────────────────

function broadcastNewMessage(tenantId, { caseId, patientName, channel, preview, sentiment }) {
  broadcast(tenantId, 'new_message', { case_id: caseId, patient_name: patientName, channel, preview: preview?.slice(0, 100), sentiment });
}

function broadcastDraftReady(tenantId, { caseId, draftId, tier, confidence }) {
  broadcast(tenantId, 'draft_ready', { case_id: caseId, draft_id: draftId, tier, confidence });
}

function broadcastAutoSent(tenantId, { caseId, channel, confidence }) {
  broadcast(tenantId, 'auto_sent', { case_id: caseId, channel, confidence });
}

function broadcastCaseUpdated(tenantId, { caseId, status, priority }) {
  broadcast(tenantId, 'case_updated', { case_id: caseId, status, priority });
}

function broadcastSLABreach(tenantId, { caseId, patientName, hoursOverdue }) {
  broadcast(tenantId, 'sla_breach', { case_id: caseId, patient_name: patientName, hours_overdue: hoursOverdue });
}

function broadcastNewPattern(tenantId, { patternKey, description }) {
  broadcast(tenantId, 'new_pattern', { pattern_key: patternKey, description });
}

module.exports = {
  createWebSocketServer,
  broadcast,
  broadcastNewMessage,
  broadcastDraftReady,
  broadcastAutoSent,
  broadcastCaseUpdated,
  broadcastSLABreach,
  broadcastNewPattern,
};
