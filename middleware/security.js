/**
 * AyuIQ — Security Middleware Stack
 * Helmet, CORS, rate limiting, request sanitisation.
 */

const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { config } = require('../config');
const { logger } = require('../utils/logger');

// ─────────────────────────────────────────────────────────────
// HELMET — HTTP Security Headers
// ─────────────────────────────────────────────────────────────

const helmetMiddleware = helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      scriptSrc: ["'self'"],
      imgSrc: ["'self'", 'data:', 'https:'],
    },
  },
  crossOriginEmbedderPolicy: false, // Allow dashboard embedding
});

// ─────────────────────────────────────────────────────────────
// CORS — Allowed Origins
// ─────────────────────────────────────────────────────────────

const corsMiddleware = cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, Postman, n8n)
    if (!origin) return callback(null, true);

    const allowed = config.security.cors_origins;
    if (allowed.includes('*') || allowed.includes(origin)) {
      return callback(null, true);
    }

    logger.warn(`CORS blocked: ${origin}`);
    return callback(new Error(`Origin ${origin} not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Request-ID'],
  exposedHeaders: ['X-Request-ID'],
});

// ─────────────────────────────────────────────────────────────
// RATE LIMITING
// ─────────────────────────────────────────────────────────────

// General API rate limit
const apiLimiter = rateLimit({
  windowMs: config.security.rate_limit_window_ms,
  max: config.security.rate_limit_max,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please try again later.',
    retry_after_seconds: Math.ceil(config.security.rate_limit_window_ms / 1000),
  },
  handler: (req, res, next, options) => {
    logger.warn('Rate limit exceeded', {
      ip: req.ip,
      path: req.path,
      method: req.method,
    });
    res.status(429).json(options.message);
  },
});

// Stricter limit for auth endpoints (prevent brute force)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,                   // 10 login attempts per window
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many login attempts. Please wait 15 minutes before trying again.',
  },
  handler: (req, res, next, options) => {
    logger.warn('Auth rate limit exceeded', { ip: req.ip });
    res.status(429).json(options.message);
  },
});

// Relaxed limit for webhooks (WhatsApp, n8n send many requests)
const webhookLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 300,            // 300 webhook calls per minute
  standardHeaders: true,
  legacyHeaders: false,
});

// ─────────────────────────────────────────────────────────────
// REQUEST ID — Trace every request through logs
// ─────────────────────────────────────────────────────────────

const { v4: uuidv4 } = require('uuid');

function requestId(req, res, next) {
  req.id = req.headers['x-request-id'] || uuidv4();
  res.setHeader('X-Request-ID', req.id);
  next();
}

// ─────────────────────────────────────────────────────────────
// REQUEST LOGGER
// ─────────────────────────────────────────────────────────────

function requestLogger(req, res, next) {
  const start = Date.now();

  res.on('finish', () => {
    const duration = Date.now() - start;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';

    logger[level]('HTTP Request', {
      request_id: req.id,
      method: req.method,
      path: req.path,
      status: res.statusCode,
      duration_ms: duration,
      ip: req.ip,
      user_id: req.user?.id || null,
      tenant_id: req.user?.tenant_id || null,
    });
  });

  next();
}

// ─────────────────────────────────────────────────────────────
// API KEY VALIDATOR (for webhook endpoints)
// ─────────────────────────────────────────────────────────────

function apiKeyAuth(req, res, next) {
  const apiKey = req.headers['x-api-key'];
  const expectedKey = process.env.WEBHOOK_API_KEY;

  if (!expectedKey) {
    // If no webhook API key configured, allow through (development mode)
    return next();
  }

  if (!apiKey || apiKey !== expectedKey) {
    logger.warn('Invalid API key', { ip: req.ip, path: req.path });
    return res.status(401).json({ error: 'Invalid or missing API key' });
  }

  next();
}

// ─────────────────────────────────────────────────────────────
// INPUT SANITISATION
// Strips potentially dangerous characters from string inputs
// ─────────────────────────────────────────────────────────────

function sanitiseInput(obj) {
  if (typeof obj !== 'object' || obj === null) return obj;

  const sanitised = {};
  for (const [key, value] of Object.entries(obj)) {
    if (typeof value === 'string') {
      // Remove null bytes and control characters
      sanitised[key] = value.replace(/\0/g, '').replace(/[\x01-\x08\x0b-\x0c\x0e-\x1f\x7f]/g, '');
    } else if (typeof value === 'object') {
      sanitised[key] = sanitiseInput(value);
    } else {
      sanitised[key] = value;
    }
  }
  return sanitised;
}

function sanitiseMiddleware(req, res, next) {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitiseInput(req.body);
  }
  next();
}

// ─────────────────────────────────────────────────────────────
// GLOBAL ERROR HANDLER
// ─────────────────────────────────────────────────────────────

function errorHandler(err, req, res, next) {
  const status = err.status || err.statusCode || 500;
  const isProduction = config.app.env === 'production';

  logger.error('Unhandled error', {
    request_id: req.id,
    error: err.message,
    stack: err.stack,
    path: req.path,
    method: req.method,
    user_id: req.user?.id || null,
  });

  res.status(status).json({
    error: isProduction && status === 500 ? 'Internal server error' : err.message,
    request_id: req.id,
    ...(isProduction ? {} : { stack: err.stack }),
  });
}

// ─────────────────────────────────────────────────────────────
// 404 HANDLER
// ─────────────────────────────────────────────────────────────

function notFoundHandler(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.path}`,
    request_id: req.id,
  });
}

module.exports = {
  helmetMiddleware,
  corsMiddleware,
  apiLimiter,
  authLimiter,
  webhookLimiter,
  requestId,
  requestLogger,
  apiKeyAuth,
  sanitiseMiddleware,
  errorHandler,
  notFoundHandler,
};
