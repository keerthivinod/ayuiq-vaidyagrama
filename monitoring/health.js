/**
 * AyuIQ — Deep Health Check
 *
 * GET /api/v1/health/deep
 *
 * Checks every critical subsystem and returns a structured report
 * suitable for GCP Cloud Run health probes, uptime monitors, and
 * on-call dashboards.
 *
 * Subsystems checked:
 *   database   — basic query + connection pool stats
 *   redis      — ping (optional, non-fatal)
 *   llm        — live completion against the configured provider (CRITICAL)
 *   embeddings — live embedding call, if an embedding provider is set
 *   vector     — pgvector extension presence
 *   disk       — process memory usage
 *   scheduler  — last known run time of scheduled tasks
 *
 * Returns HTTP 200 if all CRITICAL subsystems are healthy.
 * Returns HTTP 503 if any CRITICAL subsystem is degraded.
 */

const { logger } = require('../utils/logger');
const { config }  = require('../config');
const { BRAND }   = require('../branding');

// Track scheduler heartbeat from server.js
const healthState = {
  scheduler_last_run: null,
  learning_last_run:  null,
  started_at:         new Date().toISOString(),
};

function recordSchedulerRun()  { healthState.scheduler_last_run = new Date().toISOString(); }
function recordLearningRun()   { healthState.learning_last_run  = new Date().toISOString(); }

// ─────────────────────────────────────────────────────────────
// SUBSYSTEM CHECKS
// ─────────────────────────────────────────────────────────────

async function checkDatabase(db) {
  if (!db) return { status: 'warn', message: 'No DB configured (mock mode)', critical: true };
  const start = Date.now();
  try {
    const r = await db.query('SELECT NOW() AS now, version() AS pg_version');
    const pool = db.totalCount !== undefined
      ? { total: db.totalCount, idle: db.idleCount, waiting: db.waitingCount }
      : {};
    return {
      status:     'ok',
      latency_ms: Date.now() - start,
      pg_version: r.rows[0]?.pg_version?.split(' ').slice(0,2).join(' '),
      pool,
      critical:   true,
    };
  } catch (err) {
    return { status: 'error', message: err.message, critical: true };
  }
}

async function checkRedis() {
  if (!config.redis?.url) return { status: 'skip', message: 'Redis not configured', critical: false };
  const start = Date.now();
  try {
    const Redis = require('ioredis');
    const client = new Redis(config.redis.url, { lazyConnect: true, connectTimeout: 3000 });
    await client.connect();
    await client.ping();
    await client.quit();
    return { status: 'ok', latency_ms: Date.now() - start, critical: false };
  } catch (err) {
    return { status: 'warn', message: err.message, critical: false };
  }
}

// Performs a real (tiny) completion rather than listing models, so a key
// that is present but revoked, out of credit, or pointed at a model this
// account cannot access is reported as DOWN instead of OK.
//
// This check is marked critical: with no LLM the agent silently degrades
// to static template replies, which is a patient-experience outage even
// though the process stays up.
async function checkLLM() {
  const { probeChat, isChatAvailable } = require('../utils/llm_client');

  if (!isChatAvailable()) {
    return {
      status: 'error',
      message: 'No LLM provider configured — agent is serving static fallback templates only',
      critical: true,
    };
  }

  const result = await probeChat();

  // The vendor and model are logged, not returned. /health/deep is
  // unauthenticated so that uptime monitors can reach it, and an
  // unauthenticated endpoint should not publish the stack it runs on.
  // Signed-in staff see the model on the Integrations screen.
  if (result.ok) {
    logger.debug('LLM health probe ok', {
      provider: config.ai.chat_provider,
      model: result.model,
      latency_ms: result.latency_ms,
    });
    return {
      status: 'ok',
      latency_ms: result.latency_ms,
      critical: true,
    };
  }

  logger.warn('LLM health probe failed', {
    provider: config.ai.chat_provider,
    model: result.model,
    reason: result.reason,
  });
  return {
    status: 'error',
    message: result.reason,
    critical: true,
  };
}

// Embeddings are a separate provider (OpenRouter cannot serve /embeddings).
// Their absence degrades recall quality but is not an outage.
async function checkEmbeddings() {
  const { probeEmbedding, isEmbeddingAvailable } = require('../utils/llm_client');

  if (!isEmbeddingAvailable()) {
    return {
      status: 'warn',
      message: 'No embedding provider — semantic patient memory using keyword fallback. Set EMBEDDING_API_KEY (OpenAI) to enable vector recall.',
      critical: false,
    };
  }

  const result = await probeEmbedding();
  return result.ok
    ? { status: 'ok', model: result.model, dims: result.dims, latency_ms: result.latency_ms, critical: false }
    : { status: 'warn', model: result.model, message: result.reason, critical: false };
}

async function checkVectorExtension(db) {
  if (!db) return { status: 'skip', message: 'No DB', critical: false };
  try {
    const r = await db.query(`
      SELECT installed_version FROM pg_available_extensions
      WHERE name = 'vector' LIMIT 1
    `);
    const installed = r.rows[0]?.installed_version;
    return installed
      ? { status: 'ok',   version: installed, critical: false }
      : { status: 'warn', message: 'pgvector not installed — keyword fallback active', critical: false };
  } catch {
    return { status: 'skip', message: 'Could not check pgvector', critical: false };
  }
}

function checkMemory() {
  const mem  = process.memoryUsage();
  const mb   = v => Math.round(v / 1024 / 1024);
  const heap = mb(mem.heapUsed);
  const rss  = mb(mem.rss);
  return {
    status:    heap < 400 ? 'ok' : heap < 700 ? 'warn' : 'error',
    heap_mb:   heap,
    rss_mb:    rss,
    external_mb: mb(mem.external),
    critical:  false,
  };
}

// ─────────────────────────────────────────────────────────────
// DEEP HEALTH HANDLER
// ─────────────────────────────────────────────────────────────

async function deepHealthHandler(req, res, db) {
  const start = Date.now();

  const [database, redis, llm, embeddings, vector] = await Promise.all([
    checkDatabase(db),
    checkRedis(),
    checkLLM(),
    checkEmbeddings(),
    checkVectorExtension(db),
  ]);

  const memory = checkMemory();

  const checks = { database, redis, llm, embeddings, vector, memory };

  const anyFailed = Object.values(checks).some(
    c => c.critical && c.status === 'error'
  );

  const overallStatus = anyFailed ? 'degraded' : 'healthy';

  const report = {
    status:      overallStatus,
    product:     BRAND.name,
    version:     BRAND.version,
    environment: config.app.env,
    hospital:    config.hospital.name,
    uptime_s:    Math.round(process.uptime()),
    started_at:  healthState.started_at,
    scheduler: {
      last_run:      healthState.scheduler_last_run,
      last_learning: healthState.learning_last_run,
    },
    checks,
    latency_ms: Date.now() - start,
    ts:         new Date().toISOString(),
  };

  if (overallStatus === 'degraded') {
    logger.warn('Health check degraded', { checks });
  }

  res.status(anyFailed ? 503 : 200).json(report);
}

module.exports = {
  deepHealthHandler,
  recordSchedulerRun,
  recordLearningRun,
};
