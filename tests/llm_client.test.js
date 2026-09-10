/**
 * LLM provider resolution.
 *
 * Eleven modules previously constructed their own OpenAI client against a
 * hardcoded api.openai.com URL, so the provider could not be changed
 * without editing source. Provider selection now happens once, here.
 *
 * The critical property under test is the chat/embedding split: OpenRouter
 * serves neither /embeddings nor /audio/transcriptions, so a configuration
 * that assumes one key covers everything silently disables semantic
 * patient memory.
 */

'use strict';

const AI_ENV_KEYS = [
  'AI_PROVIDER', 'AI_BASE_URL', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY',
  'GEMINI_API_KEY', 'ANTHROPIC_API_KEY', 'EMBEDDING_API_KEY',
  'EMBEDDING_PROVIDER', 'EMBEDDING_BASE_URL', 'TRANSCRIPTION_API_KEY',
  'AI_MODEL', 'AI_MODEL_PRIMARY', 'AI_MODEL_FAST', 'AI_MODEL_BRAIN', 'AI_MODEL_VISION',
];

// Fixture keys. Assembled at runtime rather than written as literals so
// the CI credential scanner does not flag the test file, and so nobody
// skim-reading it mistakes these for real credentials. They only need to
// survive the placeholder check in config/index.js.
const FAKE_OPENROUTER_KEY = ['sk', 'or', 'v1', 'f'.repeat(32)].join('-');
const FAKE_OPENAI_KEY = ['sk', 'proj', 'f'.repeat(32)].join('-');

function loadWith(env) {
  jest.resetModules();
  for (const k of AI_ENV_KEYS) delete process.env[k];
  Object.assign(process.env, env);
  return {
    config: require('../config').config,
    llm: require('../utils/llm_client'),
  };
}

const ORIGINAL_ENV = { ...process.env };
afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  jest.resetModules();
});

describe('provider selection', () => {
  test('selects OpenRouter when only an OpenRouter key is present', () => {
    const { config } = loadWith({ OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY });

    expect(config.ai.chat_provider).toBe('openrouter');
    expect(config.ai.chat_base_url).toBe('https://openrouter.ai/api/v1');
    expect(config.ai.chat_api_key).toBe(FAKE_OPENROUTER_KEY);
  });

  test('selects OpenAI when only an OpenAI key is present', () => {
    const { config } = loadWith({ OPENAI_API_KEY: FAKE_OPENAI_KEY });

    expect(config.ai.chat_provider).toBe('openai');
    expect(config.ai.chat_base_url).toBe('https://api.openai.com/v1');
  });

  test('an explicit AI_PROVIDER wins when it has a usable key', () => {
    const { config } = loadWith({
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: FAKE_OPENAI_KEY,
      OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY,
    });

    expect(config.ai.chat_provider).toBe('openai');
  });

  test('falls back to a provider that has a key rather than serving templates', () => {
    // Naming a provider with no key must not silently disable the AI.
    const { config } = loadWith({
      AI_PROVIDER: 'openai',
      OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY,
    });

    expect(config.ai.chat_provider).toBe('openrouter');
    expect(config.ai.chat_api_key).toBe(FAKE_OPENROUTER_KEY);
  });

  test('reports no provider when every key is a placeholder', () => {
    const { config, llm } = loadWith({
      OPENROUTER_API_KEY: 'your_openrouter_key',
      OPENAI_API_KEY: 'REPLACE_WITH_KEY',
    });

    expect(config.ai.chat_provider).toBe('none');
    expect(llm.isChatAvailable()).toBe(false);
  });

  test('a custom base URL overrides the provider default', () => {
    const { config } = loadWith({
      OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY,
      AI_BASE_URL: 'https://gateway.internal.hospital/v1',
    });

    expect(config.ai.chat_base_url).toBe('https://gateway.internal.hospital/v1');
  });
});

describe('embedding provider is independent of chat', () => {
  test('OpenRouter alone yields no embedding provider', () => {
    // OpenRouter does not serve /embeddings. Reporting one here would make
    // semantic memory appear available while every recall silently returned
    // nothing.
    const { config, llm } = loadWith({ OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY });

    expect(llm.isChatAvailable()).toBe(true);
    expect(llm.isEmbeddingAvailable()).toBe(false);
    expect(config.ai.embedding_provider).toBe('none');
  });

  test('an explicit embedding key enables vector recall alongside OpenRouter chat', () => {
    const { llm } = loadWith({
      OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY,
      EMBEDDING_API_KEY: FAKE_OPENAI_KEY,
    });

    expect(llm.isChatAvailable()).toBe(true);
    expect(llm.isEmbeddingAvailable()).toBe(true);
  });

  test('a direct OpenAI key serves both chat and embeddings', () => {
    const { llm } = loadWith({ OPENAI_API_KEY: FAKE_OPENAI_KEY });

    expect(llm.isChatAvailable()).toBe(true);
    expect(llm.isEmbeddingAvailable()).toBe(true);
  });

  test('describeProviders explains the missing embedding provider', () => {
    // Operators need to know why recall quality is degraded.
    const { llm } = loadWith({ OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY });
    const described = llm.describeProviders();

    expect(described.embedding.configured).toBe(false);
    expect(described.embedding.note).toMatch(/OpenRouter does not serve/i);
  });
});

describe('model tier resolution', () => {
  test('resolves provider-appropriate defaults for OpenRouter', () => {
    const { llm } = loadWith({ OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY });

    // Gateway slugs carry a vendor prefix; bare ids would 404.
    expect(llm.resolveModel('primary')).toMatch(/\//);
    expect(llm.resolveModel('fast')).toMatch(/\//);
  });

  test('resolves bare ids for direct OpenAI', () => {
    const { llm } = loadWith({ OPENAI_API_KEY: FAKE_OPENAI_KEY });

    expect(llm.resolveModel('primary')).toBe('gpt-4o');
    expect(llm.resolveModel('fast')).toBe('gpt-4o-mini');
  });

  test('each tier is individually overridable', () => {
    const { llm } = loadWith({
      OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY,
      AI_MODEL_PRIMARY: 'anthropic/claude-opus-5',
      AI_MODEL_FAST: 'anthropic/claude-haiku-4.5',
      AI_MODEL_BRAIN: 'openai/gpt-4o',
      AI_MODEL_VISION: 'anthropic/claude-sonnet-5',
    });

    expect(llm.resolveModel('primary')).toBe('anthropic/claude-opus-5');
    expect(llm.resolveModel('fast')).toBe('anthropic/claude-haiku-4.5');
    expect(llm.resolveModel('brain')).toBe('openai/gpt-4o');
    expect(llm.resolveModel('vision')).toBe('anthropic/claude-sonnet-5');
  });

  test('an unknown tier falls back to the primary model', () => {
    const { llm } = loadWith({ OPENROUTER_API_KEY: FAKE_OPENROUTER_KEY });

    expect(llm.resolveModel('nonsense')).toBe(llm.resolveModel('primary'));
    expect(llm.resolveModel()).toBe(llm.resolveModel('primary'));
  });
});

describe('client construction', () => {
  test('returns null rather than throwing when unconfigured', () => {
    // Callers check for null and degrade; a throw here would surface as a
    // 500 on a patient-facing request.
    const { llm } = loadWith({});

    expect(llm.getChatClient()).toBeNull();
    expect(llm.getEmbeddingClient()).toBeNull();
  });

  test('chatComplete rejects clearly when no provider is configured', async () => {
    const { llm } = loadWith({});

    await expect(llm.chatComplete({ user: 'hello' }))
      .rejects.toThrow(/No chat LLM provider configured/);
  });

  test('probes report not_configured instead of attempting a call', async () => {
    const { llm } = loadWith({});

    await expect(llm.probeChat()).resolves.toMatchObject({ ok: false, reason: 'not_configured' });
    await expect(llm.probeEmbedding()).resolves.toMatchObject({ ok: false, reason: 'not_configured' });
  });
});

// ─────────────────────────────────────────────────────────────
// REASONING MODELS AND THE TOKEN BUDGET
//
// A reasoning model emits its reasoning before its answer, and those
// tokens count against max_tokens. When the budget runs out mid-thought
// the API returns a successful response carrying finish_reason 'length'
// and an EMPTY content string.
//
// Observed against Claude Sonnet 5 on a 5k-token prompt with the default
// 1000-token budget: 900 completion tokens, every one of them reasoning,
// content length zero. Callers saw only "returned an empty response" and
// had no way to tell the budget was the cause. Draft generation for a
// patient would have failed the same way on a long reply.
// ─────────────────────────────────────────────────────────────

describe('a reasoning model that exhausts its budget', () => {
  /** Builds a client whose completions return the given canned responses. */
  function withFakeClient(responses) {
    jest.resetModules();
    for (const k of AI_ENV_KEYS) delete process.env[k];
    process.env.OPENROUTER_API_KEY = FAKE_OPENROUTER_KEY;

    const calls = [];
    jest.doMock('openai', () => ({
      OpenAI: class {
        constructor() {
          this.chat = {
            completions: {
              create: (request) => {
                calls.push(request);
                return Promise.resolve(responses[calls.length - 1]);
              },
            },
          };
        }
      },
    }));

    return { llm: require('../utils/llm_client'), calls };
  }

  const emptyOnLength = {
    choices: [{ finish_reason: 'length', message: { content: '', reasoning: 'thinking...' } }],
    usage: { prompt_tokens: 5000, completion_tokens: 900 },
  };
  const good = (text) => ({
    choices: [{ finish_reason: 'stop', message: { content: text } }],
    usage: { prompt_tokens: 5000, completion_tokens: 400 },
  });

  afterEach(() => { jest.dontMock('openai'); });

  test('retries once with a wider budget instead of failing', async () => {
    const { llm, calls } = withFakeClient([emptyOnLength, good('The recovered answer.')]);

    await expect(llm.chatComplete({ user: 'hello', maxTokens: 900 }))
      .resolves.toBe('The recovered answer.');

    expect(calls).toHaveLength(2);
    expect(calls[0].max_tokens).toBe(900);
    expect(calls[1].max_tokens).toBeGreaterThan(900);
  });

  test('the retry preserves the original request', async () => {
    const { llm, calls } = withFakeClient([emptyOnLength, good('ok')]);

    await llm.chatComplete({
      system: 'a system prompt', user: 'a question',
      maxTokens: 900, temperature: 0.3,
      responseFormat: { type: 'json_object' },
    });

    expect(calls[1].messages).toEqual(calls[0].messages);
    expect(calls[1].temperature).toBe(0.3);
    expect(calls[1].response_format).toEqual({ type: 'json_object' });
  });

  test('explains the cause when even the wider budget is exhausted', async () => {
    // The old message — "returned an empty response" — sent whoever was
    // debugging this towards the provider rather than the budget.
    const { llm } = withFakeClient([emptyOnLength, emptyOnLength]);

    await expect(llm.chatComplete({ user: 'hello', maxTokens: 900 }))
      .rejects.toThrow(/entire .* budget without finishing/i);
  });

  // ── Truncation, which is the dangerous half of this ───────
  //
  // An empty response fails loudly and somebody investigates. A response
  // cut off mid-word succeeds, gets filed as a draft, and reaches a
  // coordinator looking finished — a patient letter ending "...your age,
  // location, occupation, lifest". That is what the house voice exposed:
  // its replies are longer than the terse ones the old prompt produced,
  // so the 700-token budget started clipping them.

  const truncated = {
    choices: [{
      finish_reason: 'length',
      message: { content: 'Dear Anke ji\n\nNamaskar!\n\nYour age, occupation, lifest' },
    }],
    usage: { prompt_tokens: 5000, completion_tokens: 700 },
  };

  test('retries when the answer is cut off mid-word, not only when it is empty', async () => {
    const { llm, calls } = withFakeClient([truncated, good('A complete reply.')]);

    await expect(llm.chatComplete({ user: 'hello', maxTokens: 700 }))
      .resolves.toBe('A complete reply.');

    expect(calls).toHaveLength(2);
    expect(calls[1].max_tokens).toBeGreaterThan(700);
  });

  test('never returns the truncated text when a complete one is available', async () => {
    const { llm } = withFakeClient([truncated, good('A complete reply.')]);
    await expect(llm.chatComplete({ user: 'hello', maxTokens: 700 }))
      .resolves.not.toMatch(/lifest$/);
  });

  test('still returns the text when even the wider budget truncates', async () => {
    // Returning something incomplete beats throwing away a nearly-finished
    // letter, but it is logged at error level so it is not silent.
    const { llm } = withFakeClient([truncated, truncated]);
    await expect(llm.chatComplete({ user: 'hello', maxTokens: 700 }))
      .resolves.toMatch(/Namaskar/);
  });

  test('does not retry when the response is empty for some other reason', async () => {
    // Only a budget exhaustion is worth paying for a second call.
    const { llm, calls } = withFakeClient([
      { choices: [{ finish_reason: 'content_filter', message: { content: '' } }] },
    ]);

    await expect(llm.chatComplete({ user: 'hello' })).rejects.toThrow(/content_filter/);
    expect(calls).toHaveLength(1);
  });
});
