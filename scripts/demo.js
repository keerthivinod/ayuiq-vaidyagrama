#!/usr/bin/env node
/**
 * AyuIQ — demo launcher.  `npm run demo`
 *
 * Starts the server against the in-memory demo dataset: no PostgreSQL, no
 * Docker, no migrations. Everything a customer sees works, and nothing is
 * written to a database.
 *
 * This is a Node script rather than inline environment variables in the npm
 * script because `FOO=bar node server.js` is not valid on Windows, and the
 * demo has to start the same way on whatever laptop is in the room.
 */

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// ── Demo environment ────────────────────────────────────────

process.env.DEMO_MODE = 'true';
process.env.NODE_ENV = process.env.NODE_ENV === 'production' ? 'development' : (process.env.NODE_ENV || 'development');

// Sign-in for the console. Overridable, so a demo on a shared screen can
// use something the audience is not being shown in a terminal.
process.env.MOCK_ADMIN_EMAIL = process.env.MOCK_ADMIN_EMAIL || 'admin@vaidyagrama.com';
process.env.MOCK_ADMIN_PASSWORD = process.env.MOCK_ADMIN_PASSWORD || 'demo1234';

// Ephemeral signing keys. Tokens issued by a demo run should not remain
// valid in the next one, and no long-lived secret belongs in a demo path.
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('hex');
process.env.JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || crypto.randomBytes(48).toString('hex');

process.env.HOSPITAL_NAME = process.env.HOSPITAL_NAME || 'Vaidyagrama';
process.env.HOSPITAL_TAGLINE = process.env.HOSPITAL_TAGLINE || 'Ayurveda Healing Village';

const port = process.env.PORT || '4817';
const base = `http://localhost:${port}`;

// ── Pre-flight ──────────────────────────────────────────────

const dashboardBuilt = fs.existsSync(path.join(__dirname, '..', 'dashboard', 'dist', 'index.html'));
// .env is loaded later, by config/index.js when server.js is required, so
// the banner reads it here without injecting it: loading it now would let
// .env replace the ephemeral JWT secrets and the demo port set above.
function readDotenv() {
  if (process.env.AYUIQ_SKIP_DOTENV) return {};
  try {
    return require('dotenv').parse(fs.readFileSync(path.resolve(process.cwd(), '.env')));
  } catch {
    return {};
  }
}

const dotenvValues = readDotenv();
const AI_KEY_NAMES = ['OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'AI_API_KEY'];
const aiConfigured = AI_KEY_NAMES.some((name) => process.env[name] || dotenvValues[name]);

const line = '─'.repeat(62);
console.log(`\n${line}`);
console.log('  AyuIQ — DEMO MODE');
console.log(line);
console.log(`  Staff console    ${base}/`);
console.log(`  Patient booking  ${base}/book`);
console.log(`  Sign in          ${process.env.MOCK_ADMIN_EMAIL} / ${process.env.MOCK_ADMIN_PASSWORD}`);
console.log(line);
console.log(`  Data             in-memory, reset on restart`);
console.log(`  Live AI          ${aiConfigured ? 'enabled (real model calls)' : 'NOT configured — set OPENROUTER_API_KEY'}`);
if (!dashboardBuilt) {
  console.log('  ⚠  Console not built — run: npm run build:dashboard');
}
console.log(`${line}\n`);

require('../server.js');
