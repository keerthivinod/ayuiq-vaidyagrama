/**
 * AyuIQ — Structured Logger (Winston)
 * JSON logs in production, pretty-printed in development.
 */

const winston = require('winston');

const { combine, timestamp, errors, json, colorize, printf, splat } = winston.format;

const isProd = process.env.NODE_ENV === 'production';
const logLevel = process.env.LOG_LEVEL || 'info';

// ─────────────────────────────────────────────────────────────
// PRODUCTION FORMAT — JSON lines (for Cloud Logging / Datadog)
// ─────────────────────────────────────────────────────────────

const productionFormat = combine(
  timestamp(),
  errors({ stack: true }),
  splat(),
  json()
);

// ─────────────────────────────────────────────────────────────
// DEVELOPMENT FORMAT — human-readable
// ─────────────────────────────────────────────────────────────

const devFormat = combine(
  colorize({ all: true }),
  timestamp({ format: 'HH:mm:ss' }),
  errors({ stack: true }),
  splat(),
  printf(({ level, message, timestamp, stack, ...meta }) => {
    let out = `${timestamp} [${level}] ${message}`;
    if (Object.keys(meta).length > 0) {
      out += `  ${JSON.stringify(meta, null, 0)}`;
    }
    if (stack) out += `\n${stack}`;
    return out;
  })
);

// ─────────────────────────────────────────────────────────────
// LOGGER INSTANCE
// ─────────────────────────────────────────────────────────────

const logger = winston.createLogger({
  level: logLevel,
  format: isProd ? productionFormat : devFormat,
  transports: [
    new winston.transports.Console(),
  ],
  exitOnError: false,
});

// ─────────────────────────────────────────────────────────────
// AI COST TRACKER — logs every LLM call with token counts
// ─────────────────────────────────────────────────────────────

// USD per 1,000 tokens. Keys are matched after stripping any provider
// prefix, so 'anthropic/claude-sonnet-5' and 'claude-sonnet-5' both resolve.
// Update when vendor pricing changes — this feeds the hospital's AI budget.
const COST_PER_1K = {
  // OpenAI
  'gpt-4o':               { input: 0.0025,  output: 0.01 },
  'gpt-4o-mini':          { input: 0.00015, output: 0.0006 },
  'gpt-3.5-turbo':        { input: 0.0005,  output: 0.0015 },
  // Anthropic
  'claude-opus-5':        { input: 0.005,   output: 0.025 },
  'claude-sonnet-5':      { input: 0.003,   output: 0.015 },
  'claude-sonnet-4.6':    { input: 0.003,   output: 0.015 },
  'claude-haiku-4.5':     { input: 0.001,   output: 0.005 },
  'claude-opus-4.5':      { input: 0.005,   output: 0.025 },
  // Google
  'gemini-2.0-flash':     { input: 0.00010, output: 0.00040 },
  'gemini-1.5-pro':       { input: 0.00125, output: 0.00500 },
  // Embeddings / audio
  'text-embedding-3-small': { input: 0.00002, output: 0 },
  'whisper-1':            { input: 0.006,   output: 0 }, // per minute, logged separately
};

// Models we have already warned about, so an unpriced model produces one
// log line rather than one per request.
const unpricedModelsSeen = new Set();

function lookupRates(model) {
  if (!model) return null;
  if (COST_PER_1K[model]) return COST_PER_1K[model];

  // Gateways prefix the vendor: 'anthropic/claude-sonnet-5'.
  const bare = String(model).split('/').pop().replace(/:.*$/, '');
  return COST_PER_1K[bare] || null;
}

function logAICall({ model, prompt_tokens, completion_tokens, case_id, purpose, tenant_id }) {
  const rates = lookupRates(model);

  // Previously an unknown model silently logged cost_usd: 0, which made AI
  // spend look free and would have understated the hospital's running costs
  // indefinitely. Report the gap explicitly instead.
  if (!rates && !unpricedModelsSeen.has(model)) {
    unpricedModelsSeen.add(model);
    logger.warn('AI cost tracking: no price table entry for model — spend will be under-reported', {
      model,
      action: 'Add this model to COST_PER_1K in utils/logger.js',
    });
  }

  const effective = rates || { input: 0, output: 0 };
  const cost_usd = (prompt_tokens / 1000 * effective.input)
                 + (completion_tokens / 1000 * effective.output);

  logger.info('AI Call', {
    event: 'ai_call',
    model,
    prompt_tokens,
    completion_tokens,
    total_tokens: prompt_tokens + completion_tokens,
    cost_usd: parseFloat(cost_usd.toFixed(6)),
    cost_known: !!rates,
    case_id: case_id || null,
    tenant_id: tenant_id || null,
    purpose: purpose || 'draft_generation',
  });
}

// lookupRates and COST_PER_1K are exported for tests so pricing can be
// asserted directly rather than by scraping log output.
module.exports = { logger, logAICall, lookupRates, COST_PER_1K };
