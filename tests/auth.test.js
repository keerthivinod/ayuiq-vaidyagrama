/**
 * Authentication & authorisation.
 *
 * The regression guarded here is the most severe defect found in the
 * audit: authenticate() previously granted the 'hospital_admin' role to
 * any anonymous caller whenever JWT_SECRET was unset, so one missing
 * deployment secret exposed the entire patient database.
 */

'use strict';

const jwt = require('jsonwebtoken');

const TEST_SECRET = 'a'.repeat(64);
const TEST_REFRESH = 'b'.repeat(64);

function loadAuth({ jwtSecret = TEST_SECRET, refreshSecret = TEST_REFRESH } = {}) {
  jest.resetModules();
  process.env.JWT_SECRET = jwtSecret === null ? '' : jwtSecret;
  process.env.JWT_REFRESH_SECRET = refreshSecret === null ? '' : refreshSecret;
  process.env.NODE_ENV = 'test';
  return require('../middleware/auth');
}

function mockRes() {
  const res = {};
  res.statusCode = null;
  res.body = null;
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (payload) => { res.body = payload; return res; };
  return res;
}

describe('authenticate', () => {
  test('rejects an anonymous request with 503 when JWT_SECRET is missing', () => {
    // Regression: this previously called next() with role 'hospital_admin'.
    const { authenticate } = loadAuth({ jwtSecret: null });
    const req = { headers: {}, path: '/api/v1/cases', ip: '1.2.3.4' };
    const res = mockRes();
    const next = jest.fn();

    authenticate(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body.code).toBe('AUTH_NOT_CONFIGURED');
    expect(req.user).toBeUndefined();
  });

  test('never assigns a privileged role when the secret is missing', () => {
    const { authenticate } = loadAuth({ jwtSecret: null });
    const req = { headers: {}, path: '/api/v1/admin', ip: '1.2.3.4' };
    authenticate(req, mockRes(), jest.fn());

    expect(req.user).toBeUndefined();
  });

  test('rejects a request with no Authorization header', () => {
    const { authenticate } = loadAuth();
    const res = mockRes();
    const next = jest.fn();

    authenticate({ headers: {}, path: '/x', ip: '1.1.1.1' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  test('rejects a token signed with a different secret', () => {
    const { authenticate } = loadAuth();
    const forged = jwt.sign(
      { id: 'attacker', role: 'super_admin' },
      'not-the-real-secret',
      { issuer: 'ayuiq', audience: 'ayuiq-api', expiresIn: '15m' }
    );
    const res = mockRes();
    const next = jest.fn();

    authenticate({ headers: { authorization: `Bearer ${forged}` }, path: '/x', ip: '1.1.1.1' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  test('rejects a refresh token presented as an access token', () => {
    // Audience separation: a refresh token must not authenticate API calls.
    const auth = loadAuth();
    const refresh = auth.generateRefreshToken({ id: 'u1', tenant_id: 'default' });
    const res = mockRes();
    const next = jest.fn();

    auth.authenticate({ headers: { authorization: `Bearer ${refresh}` }, path: '/x', ip: '1.1.1.1' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  test('rejects an expired token with a distinguishable code', () => {
    const { authenticate } = loadAuth();
    const expired = jwt.sign(
      { id: 'u1', role: 'admissions' },
      TEST_SECRET,
      { issuer: 'ayuiq', audience: 'ayuiq-api', expiresIn: -10 }
    );
    const res = mockRes();

    authenticate({ headers: { authorization: `Bearer ${expired}` }, path: '/x', ip: '1.1.1.1' }, res, jest.fn());

    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe('TOKEN_EXPIRED');
  });

  test('accepts a validly signed token and attaches the user', () => {
    const auth = loadAuth();
    const token = auth.generateAccessToken({
      id: 'u1', name: 'Asha', role: 'admissions', tenant_id: 'vaidyagrama',
    });
    const req = { headers: { authorization: `Bearer ${token}` }, path: '/x', ip: '1.1.1.1' };
    const next = jest.fn();

    auth.authenticate(req, mockRes(), next);

    expect(next).toHaveBeenCalled();
    expect(req.user.role).toBe('admissions');
    expect(req.user.tenant_id).toBe('vaidyagrama');
  });
});

describe('authorise', () => {
  test('denies a role that lacks the permission', () => {
    const { authorise } = loadAuth();
    const res = mockRes();
    const next = jest.fn();

    authorise('cases:write')({ user: { id: 'u1', role: 'readonly' }, path: '/x' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });

  test('allows a role that holds the permission', () => {
    const { authorise } = loadAuth();
    const next = jest.fn();

    authorise('cases:write')({ user: { id: 'u1', role: 'admissions' }, path: '/x' }, mockRes(), next);

    expect(next).toHaveBeenCalled();
  });

  test('fails closed on an unknown permission name', () => {
    // A typo in a route must deny access, not grant it.
    const { authorise } = loadAuth();
    const res = mockRes();
    const next = jest.fn();

    authorise('cases:destroy_everything')({ user: { id: 'u1', role: 'super_admin' }, path: '/x' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(500);
  });

  test('rejects when no user is attached', () => {
    const { authorise } = loadAuth();
    const res = mockRes();
    const next = jest.fn();

    authorise('cases:read')({ path: '/x' }, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
  });

  test('readonly cannot reach any write permission', () => {
    const { PERMISSIONS } = loadAuth();
    const writePermissions = Object.keys(PERMISSIONS).filter(p => /:(write|delete|approve|verify)$/.test(p));

    expect(writePermissions.length).toBeGreaterThan(0);
    for (const permission of writePermissions) {
      expect(PERMISSIONS[permission]).not.toContain('readonly');
    }
  });

  test('only super_admin holds cross-tenant permissions', () => {
    const { PERMISSIONS } = loadAuth();
    expect(PERMISSIONS['tenants:read']).toEqual(['super_admin']);
    expect(PERMISSIONS['tenants:write']).toEqual(['super_admin']);
    expect(PERMISSIONS['platform:settings']).toEqual(['super_admin']);
  });

  test('reception cannot read payment records', () => {
    const { PERMISSIONS } = loadAuth();
    expect(PERMISSIONS['payments:read']).not.toContain('reception');
  });
});

describe('tenantScope', () => {
  test('a non-super_admin cannot read another tenant by query parameter', () => {
    const { tenantScope } = loadAuth();
    const req = {
      user: { id: 'u1', role: 'hospital_admin', tenant_id: 'hospital_a' },
      query: { tenant_id: 'hospital_b' },
    };

    tenantScope(req, mockRes(), jest.fn());

    expect(req.tenant_id).toBe('hospital_a');
  });

  test('super_admin may target a specific tenant', () => {
    const { tenantScope } = loadAuth();
    const req = {
      user: { id: 'root', role: 'super_admin', tenant_id: 'platform' },
      query: { tenant_id: 'hospital_b' },
    };

    tenantScope(req, mockRes(), jest.fn());

    expect(req.tenant_id).toBe('hospital_b');
  });
});

describe('hasMinimumRole', () => {
  test('ranks roles correctly and rejects unknown roles', () => {
    const { hasMinimumRole } = loadAuth();

    expect(hasMinimumRole('hospital_admin', 'admissions')).toBe(true);
    expect(hasMinimumRole('readonly', 'admissions')).toBe(false);
    expect(hasMinimumRole('admissions', 'admissions')).toBe(true);
    expect(hasMinimumRole('nonsense', 'readonly')).toBe(false);
    expect(hasMinimumRole('readonly', 'nonsense')).toBe(false);
  });
});
