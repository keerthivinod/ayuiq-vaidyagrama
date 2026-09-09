/**
 * AyuIQ — Authentication Routes
 * POST /api/v1/auth/login
 * POST /api/v1/auth/refresh
 * POST /api/v1/auth/logout
 * GET  /api/v1/auth/me
 * POST /api/v1/auth/change-password
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const { config } = require('../config');
const { logger } = require('../utils/logger');
const {
  authenticate,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
} = require('../middleware/auth');

module.exports = function (db) {

  // ── LOGIN ──────────────────────────────────────────────────
  router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    // Mock mode — allow default admin login for initial setup
    if (!db) {
      const mockEmail = config.auth.mock_admin_email;
      const mockPass  = config.auth.mock_admin_password;
      if (mockEmail && mockPass && email === mockEmail && password === mockPass) {
        const user = { id: 'mock-admin', name: 'Admin', email, role: 'hospital_admin', tenant_id: 'default' };
        const accessToken = generateAccessToken(user);
        const refreshToken = generateRefreshToken(user);
        return res.json({
          access_token: accessToken,
          refresh_token: refreshToken,
          expires_in: config.auth.jwt_expires_in,
          user: { id: user.id, name: user.name, email: user.email, role: user.role },
        });
      }
      return res.status(401).json({ error: 'Invalid credentials.' });
    }

    try {
      const result = await db.query(
        'SELECT id, name, email, password_hash, role, department, tenant_id, is_active FROM staff_users WHERE email = $1',
        [email.toLowerCase().trim()]
      );

      const user = result.rows[0];
      if (!user) {
        // Timing-safe: always hash even on miss to prevent timing attacks
        await bcrypt.compare(password, '$2b$12$invalidhashtopreventtimingattack');
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      if (!user.is_active) {
        return res.status(403).json({ error: 'Your account has been deactivated. Contact your administrator.' });
      }

      const isValid = await bcrypt.compare(password, user.password_hash);
      if (!isValid) {
        // Log failed attempt
        await db.query(
          "INSERT INTO audit_logs (action_type, actor, actor_type, details) VALUES ($1,$2,$3,$4)",
          ['login_failed', email, 'STAFF', JSON.stringify({ ip: req.ip })]
        ).catch(() => {});
        return res.status(401).json({ error: 'Invalid email or password.' });
      }

      const payload = {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        tenant_id: user.tenant_id || 'default',
      };

      const accessToken = generateAccessToken(payload);
      const refreshToken = generateRefreshToken(payload);

      // Log successful login
      await db.query(
        "INSERT INTO audit_logs (action_type, actor, actor_type, details) VALUES ($1,$2,$3,$4)",
        ['login_success', user.id, 'STAFF', JSON.stringify({ ip: req.ip })]
      ).catch(() => {});

      logger.info('Staff login', { user_id: user.id, role: user.role, ip: req.ip });

      res.json({
        access_token: accessToken,
        refresh_token: refreshToken,
        expires_in: config.auth.jwt_expires_in,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          department: user.department,
        },
      });
    } catch (err) {
      logger.error('Login error', { error: err.message });
      res.status(500).json({ error: 'Login failed. Please try again.' });
    }
  });

  // ── REFRESH TOKEN ──────────────────────────────────────────
  router.post('/refresh', async (req, res) => {
    const { refresh_token } = req.body;
    if (!refresh_token) {
      return res.status(400).json({ error: 'refresh_token is required.' });
    }

    try {
      const decoded = verifyRefreshToken(refresh_token);

      // Verify user still exists and is active
      if (db) {
        const result = await db.query(
          'SELECT id, name, email, role, department, tenant_id, is_active FROM staff_users WHERE id = $1',
          [decoded.id]
        );
        if (!result.rows[0] || !result.rows[0].is_active) {
          return res.status(401).json({ error: 'Account not found or deactivated.' });
        }
        const user = result.rows[0];
        const newAccessToken = generateAccessToken({
          id: user.id, name: user.name, email: user.email,
          role: user.role, department: user.department, tenant_id: user.tenant_id,
        });
        return res.json({ access_token: newAccessToken, expires_in: config.auth.jwt_expires_in });
      }

      // Mock mode
      const newAccessToken = generateAccessToken({ id: decoded.id, tenant_id: decoded.tenant_id, role: 'hospital_admin' });
      res.json({ access_token: newAccessToken, expires_in: config.auth.jwt_expires_in });
    } catch (err) {
      return res.status(401).json({ error: 'Invalid or expired refresh token. Please log in again.' });
    }
  });

  // ── ME (current user info) ─────────────────────────────────
  router.get('/me', authenticate, async (req, res) => {
    if (!db) {
      return res.json({ user: req.user });
    }
    try {
      const result = await db.query(
        'SELECT id, name, email, role, department, tenant_id, created_at FROM staff_users WHERE id = $1',
        [req.user.id]
      );
      if (!result.rows[0]) return res.status(404).json({ error: 'User not found.' });
      res.json({ user: result.rows[0] });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── CHANGE PASSWORD ────────────────────────────────────────
  router.post('/change-password', authenticate, async (req, res) => {
    const { current_password, new_password } = req.body;

    if (!current_password || !new_password) {
      return res.status(400).json({ error: 'current_password and new_password are required.' });
    }
    if (new_password.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters.' });
    }
    if (!db) return res.json({ success: true, message: 'Password changed (mock mode).' });

    try {
      const result = await db.query('SELECT password_hash FROM staff_users WHERE id = $1', [req.user.id]);
      if (!result.rows[0]) return res.status(404).json({ error: 'User not found.' });

      const isValid = await bcrypt.compare(current_password, result.rows[0].password_hash);
      if (!isValid) return res.status(401).json({ error: 'Current password is incorrect.' });

      const newHash = await bcrypt.hash(new_password, config.security.bcrypt_rounds);
      await db.query(
        'UPDATE staff_users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [newHash, req.user.id]
      );

      logger.info('Password changed', { user_id: req.user.id });
      res.json({ success: true, message: 'Password updated successfully.' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // ── LOGOUT (client-side token invalidation) ────────────────
  router.post('/logout', authenticate, (req, res) => {
    // JWTs are stateless — true invalidation requires a token blacklist (Redis).
    // For now, instruct client to delete tokens.
    logger.info('Staff logout', { user_id: req.user?.id });
    res.json({ success: true, message: 'Logged out. Please delete your tokens on the client.' });
  });

  return router;
};
