#!/usr/bin/env node
/**
 * AyuIQ — Client Setup & Onboarding Script
 *
 * Usage:
 *   node scripts/setup.js --validate          Check all credentials
 *   node scripts/setup.js --generate-secrets  Generate JWT secrets
 *   node scripts/setup.js --migrate           Apply database migrations
 *   node scripts/setup.js --create-admin      Create first admin user
 *   node scripts/setup.js --test-ai           Test AI connection
 *   node scripts/setup.js --test-whatsapp     Test WhatsApp connection
 *   node scripts/setup.js --test-email        Test email connection
 *   node scripts/setup.js --all               Full setup wizard
 */

require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = process.argv.slice(2);
const ROOT = path.join(__dirname, '..');

// ─────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q) => new Promise(resolve => rl.question(q, resolve));

function print(msg, type = 'info') {
  const icons = { info: 'ℹ', success: '✅', warn: '⚠️ ', error: '❌', header: '━' };
  console.log(`  ${icons[type] || ' '} ${msg}`);
}

function printHeader(title) {
  const line = '━'.repeat(50);
  console.log(`\n${line}`);
  console.log(`  ${title}`);
  console.log(`${line}`);
}

// ─────────────────────────────────────────────────────────────
// VALIDATE CREDENTIALS
// ─────────────────────────────────────────────────────────────

async function validateCredentials() {
  printHeader('AyuIQ — Credential Validation');

  const checks = [
    { key: 'DATABASE_URL',              label: 'Database',          required: true },
    { key: 'JWT_SECRET',                label: 'JWT Secret',         required: true },
    { key: 'JWT_REFRESH_SECRET',        label: 'JWT Refresh Secret', required: true },
    { key: 'HOSPITAL_NAME',             label: 'Hospital Name',      required: false },
    { key: 'OPENAI_API_KEY',            label: 'OpenAI API Key',     required: false },
    { key: 'GEMINI_API_KEY',            label: 'Gemini API Key',     required: false },
    { key: 'WHATSAPP_ACCESS_TOKEN',     label: 'WhatsApp Token',     required: false },
    { key: 'GMAIL_REFRESH_TOKEN',       label: 'Gmail Token',        required: false },
    { key: 'CHECKFRONT_API_KEY',        label: 'Checkfront Key',     required: false },
  ];

  let hasErrors = false;

  for (const check of checks) {
    const val = process.env[check.key];
    const isSet = val && !val.startsWith('REPLACE_WITH_') && val !== 'your_key_here';

    if (check.required && !isSet) {
      print(`${check.label} (${check.key}): NOT SET`, 'error');
      hasErrors = true;
    } else if (isSet) {
      // Partially mask the value
      const masked = val.length > 8 ? val.substring(0, 4) + '****' + val.slice(-4) : '****';
      print(`${check.label}: ${masked}`, 'success');
    } else {
      print(`${check.label}: Not configured (optional)`, 'warn');
    }
  }

  if (!process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY) {
    print('No AI provider configured — agent will use template responses only', 'warn');
  }

  if (hasErrors) {
    print('\nFix the above errors before starting the server.', 'error');
    print('Run: cp .env.example .env — then fill in the required values', 'info');
    process.exit(1);
  } else {
    print('\nAll required credentials are set. Server is ready to start.', 'success');
  }
}

// ─────────────────────────────────────────────────────────────
// GENERATE SECRETS
// ─────────────────────────────────────────────────────────────

async function generateSecrets() {
  printHeader('AyuIQ — Generate JWT Secrets');

  const jwtSecret = crypto.randomBytes(64).toString('hex');
  const refreshSecret = crypto.randomBytes(64).toString('hex');

  console.log('\n  Add these to your .env file:\n');
  console.log(`  JWT_SECRET=${jwtSecret}`);
  console.log(`  JWT_REFRESH_SECRET=${refreshSecret}`);

  // If .env exists, offer to update it
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    const answer = await ask('\n  Auto-update .env file? (y/n): ');
    if (answer.toLowerCase() === 'y') {
      let content = fs.readFileSync(envPath, 'utf-8');
      content = content.replace(/JWT_SECRET=.*/,         `JWT_SECRET=${jwtSecret}`);
      content = content.replace(/JWT_REFRESH_SECRET=.*/, `JWT_REFRESH_SECRET=${refreshSecret}`);
      fs.writeFileSync(envPath, content);
      print('.env file updated with new secrets', 'success');
    }
  }
}

// ─────────────────────────────────────────────────────────────
// RUN DATABASE MIGRATIONS
// ─────────────────────────────────────────────────────────────

async function runMigrations() {
  printHeader('AyuIQ — Database Migration');

  if (!process.env.DATABASE_URL) {
    print('DATABASE_URL not set. Cannot run migrations.', 'error');
    process.exit(1);
  }

  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  try {
    print('Connecting to database...', 'info');
    await pool.query('SELECT 1');
    print('Connected', 'success');

    // Applied-migration ledger.
    //
    // Every migration was previously re-executed on each run with no record
    // of what had already been applied, which meant unguarded statements
    // re-ran indefinitely and a partially-failed run left no trace of how
    // far it had got. A schema_migrations table is declared inside
    // migrations/001, but nothing ever wrote to it.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version     TEXT PRIMARY KEY,
        filename    TEXT NOT NULL,
        checksum    TEXT NOT NULL,
        applied_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        duration_ms INTEGER
      )
    `);

    const applied = new Map(
      (await pool.query('SELECT version, filename, checksum FROM schema_migrations')).rows
        .map(r => [r.version, r])
    );

    const migrationsDir = path.join(ROOT, 'migrations');
    const files = fs.readdirSync(migrationsDir)
      .filter(f => f.endsWith('.sql'))
      .sort();

    let appliedCount = 0;
    let skippedCount = 0;

    for (const file of files) {
      const version = file.split('_')[0];
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf-8');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex').slice(0, 16);

      const prior = applied.get(version);
      if (prior) {
        // A changed checksum means an already-applied migration was edited
        // afterwards. The database will not match the file, so say so
        // rather than pretending everything is in order.
        if (prior.checksum !== checksum) {
          print(
            `Migration ${version} (${file}) has changed since it was applied. `
            + 'The database no longer matches this file. Write a NEW migration '
            + 'instead of editing an applied one.',
            'warn'
          );
        }
        skippedCount++;
        continue;
      }

      print(`Applying migration: ${file}`, 'info');
      const started = Date.now();

      // Each migration runs in its own transaction, so a failure rolls that
      // file back cleanly instead of leaving the schema half-migrated.
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query(
          `INSERT INTO schema_migrations (version, filename, checksum, duration_ms)
           VALUES ($1, $2, $3, $4)`,
          [version, file, checksum, Date.now() - started]
        );
        await client.query('COMMIT');
        print(`Migration ${version} applied (${Date.now() - started}ms)`, 'success');
        appliedCount++;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`Migration ${file} failed and was rolled back: ${err.message}`);
      } finally {
        client.release();
      }
    }

    print(
      `\nMigrations complete: ${appliedCount} applied, ${skippedCount} already up to date.`,
      'success'
    );
  } catch (err) {
    print(`Migration failed: ${err.message}`, 'error');
    console.error(err);
    process.exit(1);
  } finally {
    await pool.end();
  }
}

// ─────────────────────────────────────────────────────────────
// CREATE FIRST ADMIN USER
// ─────────────────────────────────────────────────────────────

async function createAdmin() {
  printHeader('AyuIQ — Create Admin User');

  if (!process.env.DATABASE_URL) {
    print('DATABASE_URL not set.', 'error');
    process.exit(1);
  }

  const bcrypt = require('bcryptjs');
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });

  const name     = await ask('  Admin name: ');
  const email    = await ask('  Admin email: ');
  const password = await ask('  Password (min 8 chars): ');

  if (password.length < 8) {
    print('Password too short.', 'error');
    process.exit(1);
  }

  try {
    const hash = await bcrypt.hash(password, 12);
    const result = await pool.query(
      `INSERT INTO staff_users (name, email, password_hash, role, tenant_id)
       VALUES ($1, $2, $3, 'hospital_admin', 'default')
       ON CONFLICT (email) DO UPDATE SET password_hash = $3, role = 'hospital_admin'
       RETURNING id`,
      [name, email.toLowerCase(), hash]
    );
    print(`Admin user created: ${email} (ID: ${result.rows[0].id})`, 'success');
    print('\nYou can now log in at: ' + (process.env.DASHBOARD_URL || 'http://localhost:5173'), 'info');
  } catch (err) {
    print(`Failed: ${err.message}`, 'error');
  } finally {
    await pool.end();
  }
}

// ─────────────────────────────────────────────────────────────
// TEST AI CONNECTION
// ─────────────────────────────────────────────────────────────

async function testAI() {
  printHeader('AyuIQ — Test AI Connection');

  if (!process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY) {
    print('No AI credentials configured.', 'warn');
    return;
  }

  // Test OpenAI
  if (process.env.OPENAI_API_KEY) {
    print('Testing OpenAI connection...', 'info');
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model: process.env.OPENAI_MODEL || 'gpt-4o', messages: [{ role: 'user', content: 'Say: AyuIQ test OK' }], max_tokens: 10 }),
      });
      const data = await res.json();
      if (data.choices?.[0]) {
        print(`OpenAI: ${data.choices[0].message.content}`, 'success');
      } else {
        print(`OpenAI error: ${data.error?.message}`, 'error');
      }
    } catch (err) { print(`OpenAI connection failed: ${err.message}`, 'error'); }
  }

  // Test Gemini
  if (process.env.GEMINI_API_KEY) {
    print('Testing Gemini connection...', 'info');
    try {
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Say: AyuIQ test OK' }] }], generationConfig: { maxOutputTokens: 10 } }),
      });
      const data = await res.json();
      if (data.candidates?.[0]) {
        print(`Gemini: ${data.candidates[0].content.parts[0].text}`, 'success');
      } else {
        print(`Gemini error: ${data.error?.message}`, 'error');
      }
    } catch (err) { print(`Gemini connection failed: ${err.message}`, 'error'); }
  }
}

// ─────────────────────────────────────────────────────────────
// FULL SETUP WIZARD
// ─────────────────────────────────────────────────────────────

async function fullSetup() {
  printHeader('AyuIQ — Full Client Setup Wizard');
  console.log('  This will guide you through complete initial setup.\n');

  // 1. Check .env
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) {
    print('.env file not found. Creating from template...', 'warn');
    fs.copyFileSync(path.join(ROOT, '.env.example'), envPath);
    print('.env created. Please fill in your credentials and run this wizard again.', 'info');
    print(`  Edit: ${envPath}`, 'info');
    rl.close();
    return;
  }

  // 2. Generate secrets if needed
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'REPLACE_WITH_64_CHAR_RANDOM_HEX') {
    print('JWT secrets not set — generating...', 'warn');
    await generateSecrets();
    print('Re-run this wizard after updating .env with the generated secrets.', 'info');
    rl.close();
    return;
  }

  // 3. Run migrations
  const runMigrationsNow = await ask('  Apply database migrations? (y/n): ');
  if (runMigrationsNow.toLowerCase() === 'y') await runMigrations();

  // 4. Create admin
  const createAdminNow = await ask('  Create admin user? (y/n): ');
  if (createAdminNow.toLowerCase() === 'y') await createAdmin();

  // 5. Test AI
  const testAINow = await ask('  Test AI connection? (y/n): ');
  if (testAINow.toLowerCase() === 'y') await testAI();

  // 6. Validate
  await validateCredentials();

  printHeader('Setup Complete');
  print('Start server: npm start', 'success');
  print(`Dashboard:    ${process.env.DASHBOARD_URL || 'http://localhost:5173'}`, 'info');
  print(`API Health:   ${process.env.APP_URL || 'http://localhost:4817'}/api/v1/health`, 'info');
}

// ─────────────────────────────────────────────────────────────
// ROUTER
// ─────────────────────────────────────────────────────────────

(async () => {
  try {
    if (args.includes('--validate'))         await validateCredentials();
    else if (args.includes('--generate-secrets')) await generateSecrets();
    else if (args.includes('--migrate'))     await runMigrations();
    else if (args.includes('--create-admin')) await createAdmin();
    else if (args.includes('--test-ai'))     await testAI();
    else if (args.includes('--all'))         await fullSetup();
    else {
      console.log('\n  AyuIQ Setup Script\n');
      console.log('  Usage:');
      console.log('    node scripts/setup.js --validate          Check credentials');
      console.log('    node scripts/setup.js --generate-secrets  Generate JWT secrets');
      console.log('    node scripts/setup.js --migrate           Apply DB migrations');
      console.log('    node scripts/setup.js --create-admin      Create first admin user');
      console.log('    node scripts/setup.js --test-ai           Test AI connection');
      console.log('    node scripts/setup.js --all               Full setup wizard\n');
    }
  } catch (err) {
    print(`Unexpected error: ${err.message}`, 'error');
    console.error(err);
    process.exit(1);
  } finally {
    rl.close();
  }
})();
