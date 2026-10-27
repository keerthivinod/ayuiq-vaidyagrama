/**
 * AyuIQ — JWT Authentication & Role-Based Access Control
 *
 * ROLES (lowest to highest privilege):
 *   readonly        — View-only access to cases and basic data
 *   reception       — Taxi, arrivals, basic case updates
 *   medical         — Cases, consultations, patient medical data
 *   accounts        — Payments, financial reports
 *   admissions      — Full case management, draft approval, follow-ups
 *   hospital_admin  — Full access to all hospital data + admin panel
 *   super_admin     — AyuIQ platform admin: all tenants, billing, system
 */

const jwt = require('jsonwebtoken');
const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// PERMISSIONS MATRIX
// Each permission maps to an array of roles that can perform it.
// ─────────────────────────────────────────────────────────────

const PERMISSIONS = {
  // Cases
  'cases:read':               ['readonly', 'reception', 'medical', 'accounts', 'admissions', 'hospital_admin', 'super_admin'],
  'cases:write':              ['admissions', 'hospital_admin', 'super_admin'],
  'cases:delete':             ['hospital_admin', 'super_admin'],

  // Messages & Drafts
  'drafts:read':              ['admissions', 'hospital_admin', 'super_admin'],
  'drafts:approve':           ['admissions', 'hospital_admin', 'super_admin'],
  'drafts:reject':            ['admissions', 'hospital_admin', 'super_admin'],

  // Payments
  'payments:read':            ['accounts', 'admissions', 'hospital_admin', 'super_admin'],
  'payments:verify':          ['accounts', 'hospital_admin', 'super_admin'],

  // Operations (Taxi, Consultations, Occupancy, Follow-ups)
  'operations:read':          ['readonly', 'reception', 'medical', 'accounts', 'admissions', 'hospital_admin', 'super_admin'],
  'operations:write':         ['reception', 'medical', 'admissions', 'hospital_admin', 'super_admin'],

  // Outreach & after-care. Doctors read it because after-care replies are
  // theirs to answer; sending, importing and settings stay with admissions.
  'outreach:read':            ['medical', 'admissions', 'hospital_admin', 'super_admin'],
  'outreach:write':           ['admissions', 'hospital_admin', 'super_admin'],
  'outreach:settings':        ['hospital_admin', 'super_admin'],

  // Admin panel
  'admin:read':               ['hospital_admin', 'super_admin'],
  'admin:write':              ['hospital_admin', 'super_admin'],

  // Staff management
  'staff:read':               ['hospital_admin', 'super_admin'],
  'staff:write':              ['hospital_admin', 'super_admin'],

  // Knowledge base
  'knowledge_base:read':      ['admissions', 'medical', 'hospital_admin', 'super_admin'],
  'knowledge_base:write':     ['hospital_admin', 'super_admin'],

  // Analytics & insights
  'insights:read':            ['hospital_admin', 'super_admin'],

  // Audit logs
  'audit:read':               ['hospital_admin', 'super_admin'],

  // Webhooks (n8n, WhatsApp)
  'webhook:inbound':          ['super_admin'], // handled by API key, not JWT

  // Super-admin only
  'tenants:read':             ['super_admin'],
  'tenants:write':            ['super_admin'],
  'platform:settings':        ['super_admin'],
};

// ─────────────────────────────────────────────────────────────
// TOKEN HELPERS
// ─────────────────────────────────────────────────────────────

function generateAccessToken(payload) {
  const secret = config.auth.jwt_secret;
  if (!secret) throw new Error('JWT_SECRET not configured');

  return jwt.sign(payload, secret, {
    expiresIn: config.auth.jwt_expires_in,
    issuer: 'ayuiq',
    audience: 'ayuiq-api',
  });
}

function generateRefreshToken(payload) {
  const secret = config.auth.refresh_secret;
  if (!secret) throw new Error('JWT_REFRESH_SECRET not configured');

  return jwt.sign(
    { id: payload.id, tenant_id: payload.tenant_id, version: payload.version || 1 },
    secret,
    {
      expiresIn: config.auth.refresh_expires_in,
      issuer: 'ayuiq',
      audience: 'ayuiq-refresh',
    }
  );
}

function verifyAccessToken(token) {
  return jwt.verify(token, config.auth.jwt_secret, {
    issuer: 'ayuiq',
    audience: 'ayuiq-api',
  });
}

function verifyRefreshToken(token) {
  return jwt.verify(token, config.auth.refresh_secret, {
    issuer: 'ayuiq',
    audience: 'ayuiq-refresh',
  });
}

// ─────────────────────────────────────────────────────────────
// AUTHENTICATE MIDDLEWARE — validates JWT on every protected route
// ─────────────────────────────────────────────────────────────

function authenticate(req, res, next) {
  // ── FAIL CLOSED ─────────────────────────────────────────────
  // This previously granted every anonymous caller the 'hospital_admin'
  // role whenever JWT_SECRET was absent, which turned one missing
  // deployment secret into full unauthenticated access to patient records.
  //
  // A missing signing secret is now a server fault, never a free pass.
  // config.validateConfigOrExit() blocks production startup outright; this
  // is the second line of defence for any path that reaches here anyway.
  if (!config.auth.jwt_secret) {
    logger.error('AUTH MISCONFIGURED: JWT_SECRET is not set — refusing request', {
      path: req.path,
      ip: req.ip,
    });
    return res.status(503).json({
      error: 'Server authentication is not configured. Access denied.',
      code: 'AUTH_NOT_CONFIGURED',
      request_id: req.id,
    });
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  const token = authHeader.slice(7);

  try {
    const decoded = verifyAccessToken(token);
    req.user = decoded;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Session expired. Please refresh your token.',
        code: 'TOKEN_EXPIRED',
      });
    }
    logger.warn('Invalid JWT token', { ip: req.ip, error: err.message });
    return res.status(401).json({ error: 'Invalid authentication token.' });
  }
}

// ─────────────────────────────────────────────────────────────
// AUTHORISE MIDDLEWARE FACTORY — checks if user has permission
//
// Usage: router.get('/cases', authenticate, authorise('cases:read'), handler)
// ─────────────────────────────────────────────────────────────

function authorise(permission) {
  return (req, res, next) => {
    const user = req.user;

    if (!user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const allowedRoles = PERMISSIONS[permission];
    if (!allowedRoles) {
      logger.error(`Unknown permission checked: ${permission}`);
      return res.status(500).json({ error: 'Permission configuration error.' });
    }

    if (!allowedRoles.includes(user.role)) {
      logger.warn('Authorisation denied', {
        user_id: user.id,
        role: user.role,
        required_permission: permission,
        path: req.path,
      });
      return res.status(403).json({
        error: `Access denied. Your role (${user.role}) does not have permission: ${permission}`,
      });
    }

    next();
  };
}

// ─────────────────────────────────────────────────────────────
// TENANT ISOLATION MIDDLEWARE
// Ensures users only see data belonging to their hospital.
// ─────────────────────────────────────────────────────────────

function tenantScope(req, res, next) {
  if (!req.user) return next();

  // Super admins can query any tenant by passing ?tenant_id=xxx
  if (req.user.role === 'super_admin' && req.query.tenant_id) {
    req.tenant_id = req.query.tenant_id;
  } else {
    req.tenant_id = req.user.tenant_id || 'default';
  }

  next();
}

// ─────────────────────────────────────────────────────────────
// OPTIONAL AUTH — used for public endpoints that behave
// differently when authenticated
// ─────────────────────────────────────────────────────────────

function optionalAuthenticate(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.user = null;
    return next();
  }

  try {
    req.user = verifyAccessToken(authHeader.slice(7));
  } catch {
    req.user = null;
  }
  next();
}

// ─────────────────────────────────────────────────────────────
// ROLE HIERARCHY HELPER
// ─────────────────────────────────────────────────────────────

const ROLE_HIERARCHY = [
  'readonly',
  'reception',
  'accounts',
  'medical',
  'admissions',
  'hospital_admin',
  'super_admin',
];

function hasMinimumRole(userRole, minimumRole) {
  const userLevel = ROLE_HIERARCHY.indexOf(userRole);
  const minLevel = ROLE_HIERARCHY.indexOf(minimumRole);
  if (userLevel === -1 || minLevel === -1) return false;
  return userLevel >= minLevel;
}

module.exports = {
  authenticate,
  authorise,
  tenantScope,
  optionalAuthenticate,
  generateAccessToken,
  generateRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  hasMinimumRole,
  PERMISSIONS,
};
