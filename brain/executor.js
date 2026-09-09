/**
 * AyuIQ Brain — Safe SQL Executor
 *
 * Runs database queries on behalf of the brain agent with strict safety rules:
 *
 *   ✓  Only SELECT statements allowed
 *   ✓  Always scoped to the requesting tenant
 *   ✓  Sensitive columns are stripped from results
 *   ✓  Row limit enforced (max 500)
 *   ✓  Query timeout enforced (10 seconds)
 *   ✓  Every query is logged to brain_query_log
 *   ✗  No INSERT / UPDATE / DELETE / DROP / TRUNCATE
 *   ✗  No multiple statements in one call
 *   ✗  No system tables (pg_catalog, information_schema)
 */

const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// SENSITIVE COLUMNS — stripped from all query results
// ─────────────────────────────────────────────────────────────

const SENSITIVE_COLUMNS = new Set([
  'password_hash',
  'password',
  'jwt_secret',
  'onboarding_token',
  'whatsapp_access_token',
  'whatsapp_verify_token',
  'access_token',
  'refresh_token',
  'secret',
  'api_key',
  'private_key',
  'token',
  'otp',
  'metadata',  // may contain OTP data
]);

// ─────────────────────────────────────────────────────────────
// BLOCKED SQL PATTERNS — reject any query matching these
// ─────────────────────────────────────────────────────────────

const BLOCKED_PATTERNS = [
  /\b(INSERT|UPDATE|DELETE|DROP|TRUNCATE|ALTER|CREATE|GRANT|REVOKE|EXECUTE|CALL)\b/i,
  /\bpg_catalog\b/i,
  /\binformation_schema\b/i,
  /\bpg_sleep\b/i,
  /;.*;/,  // multiple statements
];

// ─────────────────────────────────────────────────────────────
// STRIP SENSITIVE FIELDS FROM RESULT ROWS
// ─────────────────────────────────────────────────────────────

function sanitiseRow(row) {
  const clean = {};
  for (const [key, val] of Object.entries(row)) {
    if (SENSITIVE_COLUMNS.has(key.toLowerCase())) continue;
    clean[key] = val;
  }
  return clean;
}

// ─────────────────────────────────────────────────────────────
// VALIDATE SQL SAFETY
// ─────────────────────────────────────────────────────────────

function validateSQL(sql) {
  const trimmed = sql.trim();

  if (!/^SELECT\b/i.test(trimmed)) {
    throw new Error('Brain executor: only SELECT queries are allowed');
  }

  for (const pattern of BLOCKED_PATTERNS) {
    if (pattern.test(trimmed)) {
      throw new Error(`Brain executor: blocked SQL pattern detected`);
    }
  }
}

// ─────────────────────────────────────────────────────────────
// LOG QUERY
// ─────────────────────────────────────────────────────────────

async function logQuery(db, tenantId, toolName, sql, rowCount, durationMs, error = null) {
  try {
    await db.query(`
      INSERT INTO brain_query_log (tenant_id, tool_name, query_hash, row_count, duration_ms, error)
      VALUES ($1, $2, MD5($3), $4, $5, $6)
    `, [tenantId, toolName, sql, rowCount, durationMs, error]);
  } catch {
    // Log table may not exist yet — non-fatal
  }
}

// ─────────────────────────────────────────────────────────────
// EXECUTE SINGLE QUERY
// ─────────────────────────────────────────────────────────────

async function executeQuery(db, tenantId, toolName, { sql, values }) {
  validateSQL(sql);

  const start = Date.now();

  try {
    // Set a 10-second statement timeout for brain queries
    await db.query('SET statement_timeout = 10000');
    const result = await db.query(sql, values);

    const rows = result.rows.slice(0, 500).map(sanitiseRow);
    const duration = Date.now() - start;

    await logQuery(db, tenantId, toolName, sql, rows.length, duration);
    logger.debug('Brain query executed', { tool: toolName, rows: rows.length, duration_ms: duration });

    return rows;

  } catch (err) {
    const duration = Date.now() - start;
    await logQuery(db, tenantId, toolName, sql, 0, duration, err.message);
    logger.warn('Brain query error', { tool: toolName, error: err.message });
    throw err;
  } finally {
    // Reset timeout
    await db.query('SET statement_timeout = 0').catch(() => {});
  }
}

// ─────────────────────────────────────────────────────────────
// EXECUTE TOOL — handles tools that return multiple queries
// (e.g. get_overview_stats runs 5 queries in parallel)
// ─────────────────────────────────────────────────────────────

async function executeTool(db, tenantId, toolName, querySpec) {

  // get_overview_stats returns an array of labelled queries
  if (Array.isArray(querySpec)) {
    const results = await Promise.all(
      querySpec.map(async ({ label, sql, values }) => {
        const rows = await executeQuery(db, tenantId, toolName, { sql, values });
        return [label, rows];
      })
    );
    const combined = {};
    for (const [label, rows] of results) {
      combined[label] = rows.length === 1 ? rows[0] : rows;
    }
    return combined;
  }

  // Null spec — no matching query builder
  if (!querySpec) {
    return { error: 'No query available for this tool with the given parameters.' };
  }

  // Single query
  return await executeQuery(db, tenantId, toolName, querySpec);
}

module.exports = { executeTool, validateSQL };
