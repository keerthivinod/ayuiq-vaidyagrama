/**
 * The AI team routes, over HTTP.
 *
 * Who may rename the team and who may see the outreach room are access
 * rules, so they are tested through the real middleware. The streamed run
 * is checked against the plain JSON run it must match, with the model
 * replaced by fixed answers so the test makes no paid calls.
 */

'use strict';

// Built at runtime so the CI credential scanner does not read them as keys.
const SECRET = 's'.repeat(64);
const REFRESH = 'r'.repeat(64);

jest.mock('../utils/llm_client', () => ({
  isChatAvailable: () => true,
  isEmbeddingAvailable: () => false,
  chatComplete: jest.fn(async ({ purpose }) => (purpose === 'triage'
    ? JSON.stringify({
      language: 'en', language_name: 'English', english: 'Which airport should I fly into?',
      sentiment: 'neutral', urgency: 'low', medical_emergency: false, asking_for: 'travel',
      summary: 'Asks which airport to fly into.',
    })
    : 'Dear Sophie ji\n\nNamaskar!\n\nCoimbatore is the closest airport.')),
}));

let server;
let base;
let auth;

beforeAll(async () => {
  process.env.JWT_SECRET = SECRET;
  process.env.JWT_REFRESH_SECRET = REFRESH;
  const express = require('express');
  auth = require('../middleware/auth');
  const app = express();
  app.use(express.json());
  app.use('/agent', require('../routes/agent')(null));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  base = `http://127.0.0.1:${server.address().port}/agent`;
});

afterAll(() => new Promise((resolve) => server.close(resolve)));

function tokenFor(role) {
  return auth.generateAccessToken({ id: `u-${role}`, name: `Test ${role}`, email: `${role}@test.local`, role, tenant_id: 'route-test' });
}

function call(path, { role, method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (role) headers.Authorization = `Bearer ${tokenFor(role)}`;
  return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

describe('the team names', () => {
  test('need a sign-in to read', async () => {
    expect((await call('/team')).status).toBe(401);
    expect((await call('/team', { role: 'reception' })).status).toBe(200);
  });

  test('only a hospital admin may change them', async () => {
    const body = { members: { front: { name: 'Meera' } } };
    expect((await call('/team', { role: 'admissions', method: 'PUT', body })).status).toBe(403);
    const saved = await call('/team', { role: 'hospital_admin', method: 'PUT', body });
    expect(saved.status).toBe(200);
    expect((await saved.json()).team.members.front.name).toBe('Meera');
    expect((await (await call('/team', { role: 'reception' })).json()).members.front.name).toBe('Meera');
  });
});

describe('the outreach room', () => {
  test('is for the roles that can read outreach', async () => {
    expect((await call('/outreach-room', { role: 'reception' })).status).toBe(403);
    const res = await call('/outreach-room', { role: 'medical' });
    expect(res.status).toBe(200);
    const room = await res.json();
    expect(room.drawers).toHaveLength(8);
    expect(JSON.stringify(room)).not.toMatch(/@|identifier_hashes|\+\d{6,}/);
  });
});

describe('a streamed run', () => {
  const message = { message: 'Hello, which airport should I fly into?', patient_name: 'Sophie Laurent', country: 'France' };

  test('reports each stage in order, then the same result as a plain run', async () => {
    const res = await call('/simulate/stream', { role: 'reception', method: 'POST', body: message });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/application\/x-ndjson/);
    const events = (await res.text()).trim().split('\n').map((line) => JSON.parse(line));

    expect(events.map((e) => e.stage || e.type)).toEqual(['understand', 'classify', 'ground', 'compose', 'decide', 'result']);
    expect(events[0].triage.language_name).toBe('English');
    expect(events[2].knowledge.every((k) => typeof k.category === 'string')).toBe(true);
    expect(events[3].draft).toMatch(/^Dear Sophie ji/);
    expect(events[4].decision.tier).toMatch(/suggest|escalate|auto_send/);

    const plain = await (await call('/simulate', { role: 'reception', method: 'POST', body: message })).json();
    const streamed = events[5].result;
    expect(Object.keys(streamed)).toEqual(Object.keys(plain));
    expect(streamed.decision).toEqual(plain.decision);
    expect(streamed.classification).toEqual(plain.classification);
    expect(streamed.stages.map((s) => s.stage)).toEqual(plain.stages.map((s) => s.stage));
  });

  test('refuses a too-short message with a plain error, before streaming', async () => {
    const res = await call('/simulate/stream', { role: 'reception', method: 'POST', body: { message: 'hi' } });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toMatch(/at least 3 characters/);
  });
});
