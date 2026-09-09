/**
 * Sentiment classification and AI cost accounting.
 */

'use strict';

const { analyseSentiment } = require('../ai/sentiment');
const { lookupRates, logAICall, COST_PER_1K } = require('../utils/logger');

describe('sentiment keyword matching', () => {
  test('does not match a keyword inside a longer word', async () => {
    // Regression: keyword matching used String.includes(), so the anger
    // keyword 'lied' fired on "replied". A calm patient chasing a reply
    // was classified angry, which escalated their case and skewed the
    // sentiment metrics staff use to prioritise.
    const r = await analyseSentiment('Nobody has replied to me yet, could you please check?');

    expect(r.label).not.toBe('angry');
    expect(r.flags.join(' ')).not.toMatch(/lied/);
  });

  test('does not match "great" inside "greatly"', async () => {
    const r = await analyseSentiment('Thank you greatly for arranging this');
    expect(r.flags.join(' ')).not.toMatch(/great/);
  });

  test('still detects genuine anger', async () => {
    const r = await analyseSentiment('This is unacceptable, I demand refund immediately');

    expect(r.label).toBe('angry');
    expect(r.flags.join(' ')).toMatch(/unacceptable/);
  });

  test('still detects genuine distress', async () => {
    const r = await analyseSentiment('I am in unbearable pain, please help, this is urgent');
    expect(r.label).toBe('distressed');
  });

  test('detects concern as a softer signal', async () => {
    const r = await analyseSentiment('I am a bit worried about the travel arrangements');
    expect(r.label).toBe('concerned');
  });

  test('anger outranks distress when both are present', async () => {
    // Anger routes to a different staff response than distress does.
    const r = await analyseSentiment('This is pathetic and I am desperate for an answer');
    expect(r.label).toBe('angry');
  });

  test('handles empty and null input', async () => {
    expect((await analyseSentiment('')).label).toBe('neutral');
    expect((await analyseSentiment('   ')).label).toBe('neutral');
    expect((await analyseSentiment(null)).label).toBe('neutral');
    expect((await analyseSentiment(undefined)).label).toBe('neutral');
  });

  test('always returns the documented shape', async () => {
    const r = await analyseSentiment('Hello there');

    expect(r).toHaveProperty('label');
    expect(r).toHaveProperty('score');
    expect(Array.isArray(r.flags)).toBe(true);
    expect(r.score).toBeGreaterThanOrEqual(0);
    expect(r.score).toBeLessThanOrEqual(1);
  });
});

describe('AI cost accounting', () => {
  test('resolves a gateway-prefixed model to its vendor rates', () => {
    // Regression: an unknown model silently logged cost_usd 0, so AI spend
    // appeared free and the hospital's running costs would have been
    // under-reported indefinitely.
    expect(lookupRates('anthropic/claude-sonnet-5')).toEqual(COST_PER_1K['claude-sonnet-5']);
    expect(lookupRates('openai/gpt-4o-mini')).toEqual(COST_PER_1K['gpt-4o-mini']);
  });

  test('resolves an unprefixed model id', () => {
    expect(lookupRates('gpt-4o')).toEqual(COST_PER_1K['gpt-4o']);
  });

  test('strips a batch suffix', () => {
    expect(lookupRates('anthropic/claude-sonnet-5:batch')).toEqual(COST_PER_1K['claude-sonnet-5']);
  });

  test('returns null for an unpriced model rather than pretending it is free', () => {
    expect(lookupRates('some/never-seen-model')).toBeNull();
    expect(lookupRates(null)).toBeNull();
    expect(lookupRates('')).toBeNull();
  });

  test('every model tier configured for OpenRouter is priced', () => {
    // If a tier default is changed to a model with no price entry, spend
    // tracking silently degrades. Catch that here rather than in the bill.
    const configuredTierModels = [
      'anthropic/claude-sonnet-5',
      'anthropic/claude-haiku-4.5',
    ];

    for (const model of configuredTierModels) {
      expect(lookupRates(model)).not.toBeNull();
    }
  });

  test('prices are plausible and ordered by capability', () => {
    // A cheap tier that costs more than the expensive tier means the
    // table has been mis-edited.
    expect(COST_PER_1K['claude-haiku-4.5'].input)
      .toBeLessThan(COST_PER_1K['claude-sonnet-5'].input);
    expect(COST_PER_1K['claude-sonnet-5'].input)
      .toBeLessThan(COST_PER_1K['claude-opus-5'].input);

    for (const [model, rate] of Object.entries(COST_PER_1K)) {
      expect(typeof rate.input).toBe('number');
      expect(rate.input).toBeGreaterThanOrEqual(0);
      expect(rate.output).toBeGreaterThanOrEqual(0);
    }
  });

  test('logAICall tolerates missing token counts', () => {
    expect(() => logAICall({ model: 'gpt-4o' })).not.toThrow();
    expect(() => logAICall({})).not.toThrow();
  });
});
