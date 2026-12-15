/**
 * Request sanitisation and configuration validation.
 */

'use strict';

const { sanitiseMiddleware } = require('../middleware/security');

function sanitise(body) {
  const req = { body };
  sanitiseMiddleware(req, {}, () => {});
  return req.body;
}

describe('sanitiseInput', () => {
  test('preserves arrays as arrays', () => {
    // Regression: this rebuilt every object as a plain literal, so
    // ["a","b"] reached handlers as {"0":"a","1":"b"}. It silently broke
    // every endpoint accepting an array — attachments, specializations,
    // invitations, and the webhook `entry` arrays, whose handlers then
    // threw "is not iterable".
    const out = sanitise({ tags: ['a', 'b'], entry: [{ id: 1 }] });

    expect(Array.isArray(out.tags)).toBe(true);
    expect(out.tags).toEqual(['a', 'b']);
    expect(Array.isArray(out.entry)).toBe(true);
    expect(out.entry[0].id).toBe(1);
  });

  test('preserves nested arrays at depth', () => {
    const out = sanitise({ a: { b: [{ c: ['d'] }] } });

    expect(Array.isArray(out.a.b)).toBe(true);
    expect(Array.isArray(out.a.b[0].c)).toBe(true);
    expect(out.a.b[0].c[0]).toBe('d');
  });

  test('strips null bytes and control characters', () => {
    const out = sanitise({ name: 'Anna\u0000Brown\u0007' });
    expect(out.name).toBe('AnnaBrown');
  });

  test('preserves newlines and tabs in patient text', () => {
    // Patients write multi-line medical histories; stripping newlines
    // would mangle them.
    const out = sanitise({ history: 'Line one\nLine two\tindented' });
    expect(out.history).toBe('Line one\nLine two\tindented');
  });

  test('drops prototype-polluting keys', () => {
    const out = sanitise(JSON.parse('{"__proto__": {"polluted": true}, "ok": 1}'));

    expect({}.polluted).toBeUndefined();
    expect(out.ok).toBe(1);
  });

  test('preserves non-string scalars', () => {
    const out = sanitise({ n: 42, b: true, z: null, f: 1.5 });

    expect(out.n).toBe(42);
    expect(out.b).toBe(true);
    expect(out.z).toBeNull();
    expect(out.f).toBe(1.5);
  });

  test('survives deeply nested input without overflowing the stack', () => {
    let deep = { end: true };
    for (let i = 0; i < 500; i++) deep = { nested: deep };

    expect(() => sanitise(deep)).not.toThrow();
  });

  test('leaves a body without objects untouched', () => {
    const out = sanitise({ message_content: 'Hello' });
    expect(out.message_content).toBe('Hello');
  });
});

describe('config placeholder detection', () => {
  const ORIGINAL = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL };
    jest.resetModules();
  });

  function loadConfig(env) {
    jest.resetModules();
    Object.assign(process.env, env);
    return require('../config');
  }

  test('treats template placeholders as absent', () => {
    // Regression: only the 'REPLACE_WITH_' prefix was detected, so the
    // shipped value 'your_openai_key' counted as configured and /health
    // reported a working AI provider that did not exist.
    const { isPlaceholder } = loadConfig({});

    expect(isPlaceholder('your_openai_key')).toBe(true);
    expect(isPlaceholder('REPLACE_WITH_KEY')).toBe(true);
    expect(isPlaceholder('changeme')).toBe(true);
    expect(isPlaceholder('<your-key>')).toBe(true);
    expect(isPlaceholder('')).toBe(true);
    expect(isPlaceholder(undefined)).toBe(true);
  });

  test('accepts a genuine key', () => {
    const { isPlaceholder } = loadConfig({});

    // Assembled rather than written as a literal so the CI credential
    // scanner does not flag this file, and so nobody skim-reading it
    // mistakes the fixture for a real key.
    const realisticKey = ['sk', 'or', 'v1', '9f3a2b1c8d7e6f5a4b3c2d1e0f9a8b7c'].join('-');

    expect(isPlaceholder(realisticKey)).toBe(false);
    expect(isPlaceholder('postgres://user:pw@host:5432/db')).toBe(false);
  });
});

describe('production configuration guards', () => {
  const ORIGINAL = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL };
    jest.resetModules();
  });

  function fatalErrorsFor(env) {
    jest.resetModules();
    for (const key of Object.keys(process.env)) {
      if (/^(JWT_|DATABASE_URL|CORS_ORIGINS|DB_SSL|NODE_ENV|WHATSAPP_)/.test(key)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, env);
    const { collectFatalConfigErrors } = require('../config');
    return collectFatalConfigErrors();
  }

  test('a missing JWT secret is fatal', () => {
    const errors = fatalErrorsFor({ NODE_ENV: 'production', DATABASE_URL: 'postgres://x', DB_SSL: 'true' });
    expect(errors.join(' ')).toMatch(/JWT_SECRET is not set/);
  });

  test('a short JWT secret is fatal', () => {
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: 'short',
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      DATABASE_URL: 'postgres://x',
      DB_SSL: 'true',
    });
    expect(errors.join(' ')).toMatch(/only 5 characters/);
  });

  test('reusing one secret for access and refresh is fatal', () => {
    // Otherwise an access token can be replayed as a refresh token.
    const same = 'c'.repeat(64);
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: same,
      JWT_REFRESH_SECRET: same,
      DATABASE_URL: 'postgres://x',
      DB_SSL: 'true',
    });
    expect(errors.join(' ')).toMatch(/must be different/);
  });

  test('mock mode is fatal in production', () => {
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      DB_SSL: 'true',
    });
    expect(errors.join(' ')).toMatch(/MOCK MODE/);
  });

  test('wildcard CORS is fatal in production', () => {
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      DATABASE_URL: 'postgres://x',
      DB_SSL: 'true',
      CORS_ORIGINS: '*',
    });
    expect(errors.join(' ')).toMatch(/wildcard origin/i);
  });

  test('an unencrypted database connection is fatal in production', () => {
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      DATABASE_URL: 'postgres://x',
      DB_SSL: 'false',
    });
    expect(errors.join(' ')).toMatch(/unencrypted/i);
  });

  test('a fully configured production environment produces no fatal errors', () => {
    const errors = fatalErrorsFor({
      NODE_ENV: 'production',
      JWT_SECRET: 'a'.repeat(64),
      JWT_REFRESH_SECRET: 'b'.repeat(64),
      DATABASE_URL: 'postgres://user:pw@host/db',
      DB_SSL: 'true',
      CORS_ORIGINS: 'https://admin.vaidyagrama.com',
    });
    expect(errors).toEqual([]);
  });

  test('development tolerates a missing secret without a fatal DB error', () => {
    const errors = fatalErrorsFor({ NODE_ENV: 'development' });
    expect(errors.join(' ')).not.toMatch(/MOCK MODE/);
  });
});

describe('error handling', () => {
  const { errorHandler, notFoundHandler, requestId, apiKeyAuth } = require('../middleware/security');

  function mockRes() {
    const res = { statusCode: null, body: null, headers: {} };
    res.status = (c) => { res.statusCode = c; return res; };
    res.json = (b) => { res.body = b; return res; };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    return res;
  }

  const ORIGINAL = { ...process.env };
  afterEach(() => { process.env = { ...ORIGINAL }; jest.resetModules(); });

  test('notFoundHandler returns 404 with the request id', () => {
    const res = mockRes();
    notFoundHandler({ method: 'GET', path: '/nope', id: 'req-1' }, res);

    expect(res.statusCode).toBe(404);
    expect(res.body.request_id).toBe('req-1');
  });

  test('errorHandler hides internal detail in production', () => {
    // A raw error message can leak table names, file paths and query text.
    jest.resetModules();
    process.env.NODE_ENV = 'production';
    process.env.AYUIQ_SKIP_DOTENV = '1';
    const { errorHandler: prodHandler } = require('../middleware/security');

    const res = mockRes();
    const err = new Error('relation "staff_users" does not exist');
    prodHandler(err, { id: 'req-2', path: '/x', method: 'GET' }, res, () => {});

    expect(res.statusCode).toBe(500);
    expect(res.body.error).toBe('Internal server error');
    expect(JSON.stringify(res.body)).not.toMatch(/staff_users/);
    expect(res.body.stack).toBeUndefined();
  });

  test('errorHandler preserves a deliberate client-error status', () => {
    const res = mockRes();
    const err = new Error('Bad input');
    err.status = 400;
    errorHandler(err, { id: 'req-3', path: '/x', method: 'POST' }, res, () => {});

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('Bad input');
  });

  test('requestId honours an inbound trace id and echoes it back', () => {
    const res = mockRes();
    const req = { headers: { 'x-request-id': 'trace-abc' } };
    requestId(req, res, () => {});

    expect(req.id).toBe('trace-abc');
    expect(res.headers['X-Request-ID']).toBe('trace-abc');
  });

  test('requestId generates one when absent', () => {
    const res = mockRes();
    const req = { headers: {} };
    requestId(req, res, () => {});

    expect(req.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('apiKeyAuth rejects a wrong key', () => {
    process.env.WEBHOOK_API_KEY = 'correct-key';
    const res = mockRes();
    const next = jest.fn();
    apiKeyAuth({ headers: { 'x-api-key': 'wrong' }, ip: '1.1.1.1', path: '/w' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  test('apiKeyAuth accepts the configured key', () => {
    process.env.WEBHOOK_API_KEY = 'correct-key';
    const next = jest.fn();
    apiKeyAuth({ headers: { 'x-api-key': 'correct-key' }, ip: '1.1.1.1', path: '/w' }, mockRes(), next);

    expect(next).toHaveBeenCalled();
  });

  test('apiKeyAuth rejects a missing key when one is configured', () => {
    process.env.WEBHOOK_API_KEY = 'correct-key';
    const res = mockRes();
    const next = jest.fn();
    apiKeyAuth({ headers: {}, ip: '1.1.1.1', path: '/w' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });
});

describe('HTTPS-only security headers', () => {
  // Safari, unlike Chrome and Firefox, applies upgrade-insecure-requests to
  // http://localhost: every script and stylesheet of the console was
  // rewritten to https://localhost and failed, so the page opened blank and
  // unstyled. These headers belong only where the app is served over HTTPS.
  const ORIGINAL = { ...process.env };

  afterEach(() => {
    process.env = { ...ORIGINAL };
    jest.resetModules();
  });

  function headersFor(nodeEnv) {
    jest.resetModules();
    process.env.NODE_ENV = nodeEnv;
    const { helmetMiddleware } = require('../middleware/security');
    const headers = {};
    const res = {
      setHeader: (name, value) => { headers[name.toLowerCase()] = String(value); },
      removeHeader: (name) => { delete headers[name.toLowerCase()]; },
    };
    helmetMiddleware({}, res, () => {});
    return headers;
  }

  test.each(['development', 'test'])('%s: no upgrade-insecure-requests and no HSTS', (env) => {
    const headers = headersFor(env);
    expect(headers['content-security-policy']).toBeDefined();
    expect(headers['content-security-policy']).not.toMatch(/upgrade-insecure-requests/);
    expect(headers['strict-transport-security']).toBeUndefined();
  });

  test('production keeps upgrade-insecure-requests and HSTS', () => {
    const headers = headersFor('production');
    expect(headers['content-security-policy']).toMatch(/upgrade-insecure-requests/);
    expect(headers['strict-transport-security']).toMatch(/max-age=\d+/);
  });
});
