/**
 * AyuIQ Brain — Central Intelligence Agent
 *
 * The main agent loop. Takes a natural language question,
 * calls database tools as needed, and returns a clear answer.
 *
 * Flow:
 *   1. Build messages array (system prompt + conversation history + new question)
 *   2. Call LLM (OpenAI GPT-4o or Claude) with tool definitions
 *   3. If LLM calls a tool → execute it → append result → loop back to step 2
 *   4. If LLM returns a text answer → return it
 *   5. Max 6 tool call iterations to prevent infinite loops
 *
 * Public API:
 *   ask(db, tenantId, question, history)  → { answer, history, tools_used, duration_ms }
 *   getProviderInfo()                     → { provider, model }
 */

const { buildSystemPrompt } = require('./schema_context');
const { TOOL_DEFINITIONS, buildQuery } = require('./tools');
const { executeTool } = require('./executor');
const { logger } = require('../utils/logger');
const { config }  = require('../config');

const MAX_ITERATIONS = 6;

// ─────────────────────────────────────────────────────────────
// PROVIDER — any OpenAI-compatible gateway (OpenRouter, OpenAI)
// ─────────────────────────────────────────────────────────────

// The Brain speaks the OpenAI chat protocol only. OpenRouter serves
// Anthropic, OpenAI and other vendors over that same protocol, so a
// separate Anthropic SDK path is unnecessary — and the previous one was
// dead code: '@anthropic-ai/sdk' is not a declared dependency and the
// model id 'claude-opus-4-6' does not exist.
function getProvider() {
  const { isChatAvailable, resolveModel } = require('../utils/llm_client');
  if (!isChatAvailable()) return null;
  return { name: config.ai.chat_provider, model: resolveModel('brain') };
}

// ─────────────────────────────────────────────────────────────
// FORMAT TOOLS FOR EACH PROVIDER
// ─────────────────────────────────────────────────────────────

function formatToolsForOpenAI() {
  return TOOL_DEFINITIONS.map(t => ({
    type: 'function',
    function: {
      name:        t.name,
      description: t.description,
      parameters:  t.parameters,
    },
  }));
}


// ─────────────────────────────────────────────────────────────
// OPENAI AGENT LOOP
// ─────────────────────────────────────────────────────────────

async function runOpenAILoop(db, tenantId, messages, tenantName) {
  const { getChatClient, resolveModel } = require('../utils/llm_client');
  const client = getChatClient();
  if (!client) throw new Error('No chat LLM provider configured for the Brain');
  const tools  = formatToolsForOpenAI();
  const toolsUsed = [];

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const response = await client.chat.completions.create({
      model:       resolveModel('brain'),
      messages,
      tools,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens:  1500,
    });

    const choice = response.choices[0];
    messages.push({ role: 'assistant', content: choice.message.content, tool_calls: choice.message.tool_calls });

    // Final answer — no tool calls
    if (choice.finish_reason === 'stop' || !choice.message.tool_calls?.length) {
      return { answer: choice.message.content, messages, toolsUsed };
    }

    // Execute all tool calls in parallel
    const toolResults = await Promise.all(
      choice.message.tool_calls.map(async (toolCall) => {
        const toolName = toolCall.function.name;
        const params   = JSON.parse(toolCall.function.arguments || '{}');

        toolsUsed.push(toolName);
        logger.debug('Brain tool call', { tool: toolName, params });

        let result;
        try {
          const querySpec = buildQuery(toolName, tenantId, params);
          result = await executeTool(db, tenantId, toolName, querySpec);
        } catch (err) {
          result = { error: err.message };
        }

        return {
          role:         'tool',
          tool_call_id: toolCall.id,
          content:      JSON.stringify(result),
        };
      })
    );

    messages.push(...toolResults);
  }

  return { answer: 'I reached the maximum number of steps. Please try asking a simpler question.', messages, toolsUsed };
}

// ─────────────────────────────────────────────────────────────
// MOCK RESPONSE (no AI key configured)
// ─────────────────────────────────────────────────────────────

async function runMockResponse(db, tenantId, question) {
  logger.warn('Brain: no AI provider configured — returning mock response');

  // Still try to pull real data for the response
  let dataNote = '';
  try {
    const { buildQuery } = require('./tools');
    const { executeTool } = require('./executor');
    const querySpec = buildQuery('get_overview_stats', tenantId, { period_days: 30 });
    const data = await executeTool(db, tenantId, 'get_overview_stats', querySpec);
    dataNote = `\n\n(Live data retrieved: ${data.cases?.total || 0} total cases, ₹${data.revenue?.total_verified || 0} revenue)`;
  } catch { /* ignore */ }

  return {
    answer: `I can see your question: "${question}". To get a full AI-powered answer, please configure either OPENAI_API_KEY or ANTHROPIC_API_KEY in your .env file.${dataNote}`,
    toolsUsed: [],
  };
}

// ─────────────────────────────────────────────────────────────
// MAIN PUBLIC FUNCTION
// ─────────────────────────────────────────────────────────────

/**
 * Ask the AyuIQ Brain a question.
 *
 * @param {object} db          - PostgreSQL pool
 * @param {string} tenantId    - Tenant ID (all data is scoped to this)
 * @param {string} question    - Natural language question
 * @param {Array}  history     - Prior messages in this conversation [{role, content}]
 * @param {string} tenantName  - Hospital name for personalised answers
 * @returns {{ answer, history, tools_used, duration_ms, provider }}
 */
async function ask(db, tenantId, question, history = [], tenantName = 'the hospital') {
  const start    = Date.now();
  const provider = getProvider();

  if (!db) {
    return {
      answer:       'Brain is running in mock mode (no database connected). Connect a PostgreSQL database to get real answers.',
      history:      [...history, { role: 'user', content: question }],
      tools_used:   [],
      duration_ms:  Date.now() - start,
      provider:     provider?.name || 'none',
    };
  }

  if (!provider) {
    const { answer, toolsUsed } = await runMockResponse(db, tenantId, question);
    return {
      answer,
      history:      [...history, { role: 'user', content: question }],
      tools_used:   toolsUsed,
      duration_ms:  Date.now() - start,
      provider:     'none',
    };
  }

  const systemPrompt = buildSystemPrompt(tenantName);

  // Build message history for this call
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-20),  // keep last 20 turns for context
    { role: 'user', content: question },
  ];

  logger.info('Brain question received', { tenant_id: tenantId, provider: provider.name, question: question.slice(0, 80) });

  let answer, updatedMessages, toolsUsed;

  try {
    ({ answer, messages: updatedMessages, toolsUsed } = await runOpenAILoop(db, tenantId, messages, tenantName));
  } catch (err) {
    logger.error('Brain agent error', { error: err.message, tenant_id: tenantId });
    answer     = `I encountered an error while processing your question: ${err.message}. Please try again.`;
    toolsUsed  = [];
    updatedMessages = messages;
  }

  // Build clean history for the client (exclude system prompt)
  const cleanHistory = [
    ...history,
    { role: 'user',      content: question },
    { role: 'assistant', content: answer   },
  ];

  const duration = Date.now() - start;

  logger.info('Brain answer generated', {
    tenant_id:   tenantId,
    provider:    provider.name,
    tools_used:  toolsUsed,
    duration_ms: duration,
  });

  return {
    answer,
    history:     cleanHistory,
    tools_used:  [...new Set(toolsUsed)],  // deduplicate
    duration_ms: duration,
    provider:    provider.name,
    model:       provider.model,
  };
}

function getProviderInfo() {
  const p = getProvider();
  return p || { name: 'none', model: null };
}

module.exports = { ask, getProviderInfo };
