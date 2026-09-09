/**
 * AyuIQ — Unified LLM Client
 *
 * Single source of truth for every LLM call in the system.
 * Previously 11 modules each constructed their own OpenAI client against a
 * hardcoded api.openai.com endpoint, which made it impossible to switch
 * providers without editing 11 files.
 *
 * Supported chat providers:
 *   'openrouter' — OpenAI-compatible gateway (https://openrouter.ai/api/v1)
 *   'openai'     — OpenAI direct
 *   'gemini'     — Google (handled separately in ai_engine.js)
 *
 * IMPORTANT — EMBEDDINGS:
 *   OpenRouter does NOT proxy the /embeddings endpoint. Embeddings therefore
 *   need their own provider and key. When no embedding provider is configured
 *   the semantic-memory layer degrades to keyword search (memory/rag.js
 *   already implements that fallback) instead of failing silently.
 *
 * Public API:
 *   getChatClient()        -> OpenAI SDK client (chat) | null
 *   getEmbeddingClient()   -> OpenAI SDK client (embeddings) | null
 *   resolveModel(tier)     -> provider-correct model id
 *   chatComplete(opts)     -> string
 *   isChatAvailable()      -> boolean
 *   isEmbeddingAvailable() -> boolean
 *   describeProviders()    -> { chat, embedding } for health checks
 *   probeChat/probeEmbedding() -> live connectivity check
 */

const { config } = require('../config');
const { logger } = require('./logger');

let _chatClient = null;
let _embeddingClient = null;

// ─────────────────────────────────────────────────────────────
// CHAT CLIENT
// ─────────────────────────────────────────────────────────────

function getChatClient() {
  if (_chatClient) return _chatClient;
  if (!config.ai.chat_api_key) return null;

  const { OpenAI } = require('openai');

  // OpenRouter asks integrators to identify themselves via these headers.
  // Attribution only — they carry no patient data.
  const defaultHeaders = config.ai.chat_provider === 'openrouter'
    ? {
        'HTTP-Referer': config.app.url,
        'X-Title': 'AyuIQ - ' + config.hospital.name,
      }
    : undefined;

  _chatClient = new OpenAI({
    apiKey: config.ai.chat_api_key,
    baseURL: config.ai.chat_base_url,
    defaultHeaders,
    timeout: config.ai.request_timeout_ms,
    maxRetries: 2,
  });

  return _chatClient;
}

// ─────────────────────────────────────────────────────────────
// EMBEDDING CLIENT
// Separate from chat: OpenRouter cannot serve /embeddings.
// ─────────────────────────────────────────────────────────────

function getEmbeddingClient() {
  if (_embeddingClient) return _embeddingClient;
  if (!config.ai.embedding_api_key) return null;

  const { OpenAI } = require('openai');
  _embeddingClient = new OpenAI({
    apiKey: config.ai.embedding_api_key,
    baseURL: config.ai.embedding_base_url,
    timeout: config.ai.request_timeout_ms,
    maxRetries: 2,
  });

  return _embeddingClient;
}

// ─────────────────────────────────────────────────────────────
// MODEL RESOLUTION
//
// Tiers:
//   'primary' — patient-facing draft generation (quality critical)
//   'fast'    — classification, sentiment, language detect (cost critical)
//   'brain'   — the NL-to-SQL analytics agent (tool-use critical)
//   'vision'  — medical report / image extraction
// ─────────────────────────────────────────────────────────────

function resolveModel(tier) {
  const m = config.ai.models;
  switch (tier) {
    case 'fast':   return m.fast;
    case 'brain':  return m.brain;
    case 'vision': return m.vision;
    default:       return m.primary;
  }
}

// ─────────────────────────────────────────────────────────────
// AVAILABILITY
// ─────────────────────────────────────────────────────────────

function isChatAvailable() {
  return !!config.ai.chat_api_key;
}

function isEmbeddingAvailable() {
  return !!config.ai.embedding_api_key;
}

function describeProviders() {
  const embeddingNote = isEmbeddingAvailable()
    ? null
    : 'No embedding provider configured - semantic memory uses keyword fallback. '
      + 'OpenRouter does not serve /embeddings; set EMBEDDING_API_KEY to an OpenAI key to enable vector recall.';

  return {
    chat: {
      provider:   config.ai.chat_provider,
      base_url:   config.ai.chat_base_url,
      configured: isChatAvailable(),
      models:     config.ai.models,
    },
    embedding: {
      provider:   config.ai.embedding_provider,
      base_url:   config.ai.embedding_base_url,
      configured: isEmbeddingAvailable(),
      model:      config.ai.embedding_model,
      note:       embeddingNote,
    },
  };
}

// ─────────────────────────────────────────────────────────────
// CHAT COMPLETION HELPER
// Wraps the provider call with consistent error handling and cost
// logging so individual modules do not re-implement it.
// ─────────────────────────────────────────────────────────────

async function chatComplete(opts) {
  const {
    system,
    user,
    messages,
    tier = 'primary',
    temperature,
    maxTokens,
    responseFormat,
    caseId,
    tenantId,
    purpose,
  } = opts || {};

  const client = getChatClient();
  if (!client) throw new Error('No chat LLM provider configured');

  const model = resolveModel(tier);
  const msgs = messages || [
    ...(system ? [{ role: 'system', content: system }] : []),
    { role: 'user', content: user },
  ];

  const request = {
    model,
    messages: msgs,
    temperature: temperature === undefined ? config.ai.temperature : temperature,
    max_tokens:  maxTokens   === undefined ? config.ai.max_tokens   : maxTokens,
  };
  if (responseFormat) request.response_format = responseFormat;

  const response = await client.chat.completions.create(request);

  const content = response.choices && response.choices[0] && response.choices[0].message
    ? response.choices[0].message.content
    : null;

  if (!content) {
    throw new Error(config.ai.chat_provider + ' returned an empty response');
  }

  try {
    const { logAICall } = require('./logger');
    logAICall({
      model,
      prompt_tokens:     (response.usage && response.usage.prompt_tokens) || 0,
      completion_tokens: (response.usage && response.usage.completion_tokens) || 0,
      case_id:   caseId,
      tenant_id: tenantId,
      purpose,
    });
  } catch (err) {
    logger.debug('AI cost logging skipped', { error: err.message });
  }

  return content;
}

// ─────────────────────────────────────────────────────────────
// CONNECTIVITY PROBES
// Perform a real (tiny) call so we never report "configured" for a
// placeholder, expired, or revoked key.
// ─────────────────────────────────────────────────────────────

async function probeChat() {
  const client = getChatClient();
  if (!client) return { ok: false, reason: 'not_configured' };

  const model = resolveModel('fast');
  try {
    const started = Date.now();
    const r = await client.chat.completions.create({
      model,
      messages: [{ role: 'user', content: 'Reply with the single word: ok' }],
      max_tokens: 5,
      temperature: 0,
    });
    const reply = r.choices && r.choices[0] && r.choices[0].message
      ? String(r.choices[0].message.content || '').trim()
      : '';
    return { ok: true, model, latency_ms: Date.now() - started, reply };
  } catch (err) {
    return { ok: false, model, reason: err.message, status: err.status };
  }
}

async function probeEmbedding() {
  const client = getEmbeddingClient();
  if (!client) return { ok: false, reason: 'not_configured' };

  try {
    const started = Date.now();
    const r = await client.embeddings.create({
      model: config.ai.embedding_model,
      input: 'ok',
    });
    const dims = r.data && r.data[0] && r.data[0].embedding ? r.data[0].embedding.length : null;
    return { ok: true, model: config.ai.embedding_model, dims, latency_ms: Date.now() - started };
  } catch (err) {
    return { ok: false, model: config.ai.embedding_model, reason: err.message, status: err.status };
  }
}

// Test seam — lets tests reset memoised clients after changing config.
function _resetClients() {
  _chatClient = null;
  _embeddingClient = null;
}

module.exports = {
  getChatClient,
  getEmbeddingClient,
  resolveModel,
  isChatAvailable,
  isEmbeddingAvailable,
  describeProviders,
  chatComplete,
  probeChat,
  probeEmbedding,
  _resetClients,
};
